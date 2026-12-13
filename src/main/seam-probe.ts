import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { GrayImage } from '../shared/seam-audit'
import type { ShotFrameSample, ShotSampleSet } from '../shared/seam-audit'
export interface SeamProbeDeps {
  ffmpeg: string
  probeDuration: (file: string) => number | null
  parseGray: (buffer: Uint8Array) => GrayImage | null
  probeVideoStreamDuration?: (file: string) => number | null
}
const SAMPLE_WIDTH = 320
export function extractGrayFrame(
  deps: SeamProbeDeps,
  file: string,
  atSeconds: number,
  workDir: string
): { md5: string; width: number; height: number; pixels: Uint8Array } | null {
  const output = join(workDir, `frame-${Math.round(atSeconds * 1000)}-${process.pid}.pgm`)
  const result = spawnSync(
    deps.ffmpeg,
    [
      '-y', '-hide_banner', '-loglevel', 'error',
      '-ss', Math.max(0, atSeconds).toFixed(3),
      '-i', file,
      '-frames:v', '1', '-vf', `scale=${SAMPLE_WIDTH}:-2,format=gray`,
      // -update 1：image2 写单帧图片时必须显式声明，否则新版 ffmpeg 会报
      // 「filename does not contain an image sequence pattern」并拒绝写文件
      '-f', 'image2', '-update', '1', '-c:v', 'pgm', output
    ],
    { windowsHide: true, timeout: 30_000 }
  )
  if (result.status !== 0 || !existsSync(output)) {
    try { rmSync(output, { force: true }) } catch { }
    return null
  }
  try {
    const buffer = readFileSync(output)
    const parsed = deps.parseGray(buffer)
    if (!parsed) return null
    return {
      md5: createHash('md5').update(buffer).digest('hex'),
      width: parsed.width,
      height: parsed.height,
      pixels: new Uint8Array(parsed.data)
    }
  } finally {
    try { rmSync(output, { force: true }) } catch { }
  }
}
export function probeSeamFrames(
  deps: SeamProbeDeps,
  file: string,
  startSeconds: number,
  durationSeconds: number,
  workDir?: string
): ShotSampleSet | null {
  if (!existsSync(file)) return null
  const streamDuration = deps.probeVideoStreamDuration?.(file) ?? null
  const duration = streamDuration && streamDuration > 0 ? streamDuration : deps.probeDuration(file)
  if (!duration || duration <= 0) return null
  const requested = durationSeconds > 0 ? durationSeconds : duration
  const usable = Math.min(requested, duration)
  const tempDir = workDir ?? join(tmpdir(), `morrow-seam-${process.pid}-${Date.now().toString(36)}`)
  const created = !existsSync(tempDir)
  if (created) mkdirSync(tempDir, { recursive: true })
  const offsets: Array<{ position: 'start' | 'middle' | 'end'; at: number }> = [
    { position: 'start', at: 0.04 },
    { position: 'middle', at: usable / 2 },
    { position: 'end', at: Math.max(0.05, usable - 0.06) }
  ]
  const samples: ShotFrameSample[] = offsets.map(({ position, at }) => {
    const frame = extractGrayFrame(deps, file, at, tempDir)
    return {
      position,
      atSeconds: Math.round((startSeconds + at) * 1000) / 1000,
      md5: frame?.md5 ?? null,
      ...(frame ? { pixels: frame.pixels, width: frame.width, height: frame.height } : {})
    }
  })
  if (created) {
    try { rmSync(tempDir, { recursive: true, force: true }) } catch { }
  }
  return {
    number: 0,
    assetId: file,
    startSeconds,
    durationSeconds: usable,
    samples
  }
}
