export const PSNR_DUPLICATE_THRESHOLD = 30
export interface ShotFrameSample {
  position: 'start' | 'middle' | 'end'
  atSeconds: number
  md5: string | null
  pixels?: Uint8Array
  width?: number
  height?: number
}
export interface ShotSampleSet {
  number: number
  assetId: string
  startSeconds: number
  durationSeconds: number
  samples: ShotFrameSample[]
}
export interface SeamIssue {
  kind: 'still' | 'duplicate-frame' | 'seam-repeat' | 'sample-missing'
  level: 'error' | 'warn'
  message: string
  shots: number[]
  atSeconds: number
  psnr?: number
}
export function computePsnr(a: Uint8Array, b: Uint8Array): number {
  if (a.length === 0 || a.length !== b.length) return Number.NaN
  let sum = 0
  for (let index = 0; index < a.length; index += 1) {
    const diff = a[index] - b[index]
    sum += diff * diff
  }
  const mse = sum / a.length
  if (mse === 0) return Number.POSITIVE_INFINITY
  return 10 * Math.log10((255 * 255) / mse)
}
export function normalizePsnr(value: number): number {
  if (!Number.isFinite(value)) return Number.isNaN(value) ? Number.NaN : 99
  return Math.min(99, value)
}
export function formatAt(seconds: number): string {
  const safe = Math.max(0, seconds)
  const whole = Math.floor(safe)
  const ms = Math.round((safe - whole) * 1000)
  const minutes = Math.floor(whole / 60)
  const rest = whole % 60
  return `${String(minutes).padStart(2, '0')}:${String(rest).padStart(2, '0')}.${String(ms).padStart(3, '0')}`
}
export function auditShotStillness(shot: ShotSampleSet): SeamIssue[] {
  const issues: SeamIssue[] = []
  const start = shot.samples.find((sample) => sample.position === 'start')
  const end = shot.samples.find((sample) => sample.position === 'end')
  const middle = shot.samples.find((sample) => sample.position === 'middle')
  if (!start || !end) {
    issues.push({
      kind: 'sample-missing',
      level: 'warn',
      message: `镜 ${shot.number}（${formatAt(shot.startSeconds)}）缺少首帧或末帧，无法判定静帧`,
      shots: [shot.number],
      atSeconds: shot.startSeconds
    })
    return issues
  }
  if (start.md5 && end.md5 && start.md5 === end.md5) {
    issues.push({
      kind: 'still',
      level: 'error',
      message: `镜 ${shot.number}（${formatAt(shot.startSeconds)}）首帧与末帧完全相同，整镜没有画面变化（静帧）`,
      shots: [shot.number],
      atSeconds: start.atSeconds,
      psnr: 99
    })
    return issues
  }
  if (!start.pixels || !end.pixels) {
    if (middle?.md5 && start.md5 && middle.md5 === start.md5) {
      issues.push({
        kind: 'sample-missing',
        level: 'warn',
        message: `镜 ${shot.number}（${formatAt(shot.startSeconds)}）首帧与中帧 MD5 相同，疑似静止但缺少像素数据无法确认`,
        shots: [shot.number],
        atSeconds: middle.atSeconds
      })
    }
    return issues
  }
  const psnr = normalizePsnr(computePsnr(start.pixels, end.pixels))
  if (Number.isFinite(psnr) && psnr > PSNR_DUPLICATE_THRESHOLD) {
    issues.push({
      kind: 'still',
      level: 'error',
      message: `镜 ${shot.number}（${formatAt(shot.startSeconds)}）首末帧 PSNR ${psnr.toFixed(1)}dB > ${PSNR_DUPLICATE_THRESHOLD}dB，整镜近似静止（像剧照）`,
      shots: [shot.number],
      atSeconds: start.atSeconds,
      psnr
    })
  }
  return issues
}
export function auditSeams(shots: ShotSampleSet[]): SeamIssue[] {
  const issues: SeamIssue[] = []
  for (let index = 0; index < shots.length - 1; index += 1) {
    const current = shots[index]
    const next = shots[index + 1]
    const currentEnd = current.samples.find((sample) => sample.position === 'end')
    const nextStart = next.samples.find((sample) => sample.position === 'start')
    if (!currentEnd || !nextStart) continue
    const seamAt = nextStart.atSeconds
    if (currentEnd.md5 && nextStart.md5 && currentEnd.md5 === nextStart.md5) {
      issues.push({
        kind: 'seam-repeat',
        level: 'error',
        message: `镜 ${current.number} 末帧与镜 ${next.number} 首帧完全相同（接缝 ${formatAt(seamAt)}），两镜画面重复`,
        shots: [current.number, next.number],
        atSeconds: seamAt,
        psnr: 99
      })
      continue
    }
    if (!currentEnd.pixels || !nextStart.pixels) continue
    const psnr = normalizePsnr(computePsnr(currentEnd.pixels, nextStart.pixels))
    if (Number.isFinite(psnr) && psnr > PSNR_DUPLICATE_THRESHOLD) {
      issues.push({
        kind: 'seam-repeat',
        level: 'error',
        message: `镜 ${current.number} 末帧与镜 ${next.number} 首帧 PSNR ${psnr.toFixed(1)}dB > ${PSNR_DUPLICATE_THRESHOLD}dB（接缝 ${formatAt(seamAt)}），接缝近似重复`,
        shots: [current.number, next.number],
        atSeconds: seamAt,
        psnr
      })
    }
  }
  return issues
}
export function auditIntraShotDuplicates(shot: ShotSampleSet): SeamIssue[] {
  const issues: SeamIssue[] = []
  const seen = new Map<string, ShotFrameSample>()
  for (const sample of shot.samples) {
    if (!sample.md5) continue
    const first = seen.get(sample.md5)
    if (first && first.position !== sample.position) {
      issues.push({
        kind: 'duplicate-frame',
        level: 'warn',
        message: `镜 ${shot.number} 的 ${first.position} 帧与 ${sample.position} 帧逐像素相同（${formatAt(sample.atSeconds)}），该处可能是重复帧`,
        shots: [shot.number],
        atSeconds: sample.atSeconds
      })
      continue
    }
    seen.set(sample.md5, sample)
  }
  return issues
}
export function auditSeamsAndStills(shots: ShotSampleSet[]): SeamIssue[] {
  const issues: SeamIssue[] = []
  for (const shot of shots) {
    issues.push(...auditShotStillness(shot))
    issues.push(...auditIntraShotDuplicates(shot))
  }
  issues.push(...auditSeams(shots))
  return issues.sort((a, b) => a.atSeconds - b.atSeconds)
}
export function summarizeSeamAudit(shots: ShotSampleSet[], issues: SeamIssue[]): string {
  const stills = issues.filter((issue) => issue.kind === 'still')
  const seams = issues.filter((issue) => issue.kind === 'seam-repeat')
  const duplicates = issues.filter((issue) => issue.kind === 'duplicate-frame')
  const missing = issues.filter((issue) => issue.kind === 'sample-missing')
  if (!issues.length) {
    return `${shots.length} 镜接缝审计通过：静帧 0 / 接缝重复 0 / 重复帧 0`
  }
  const parts = [
    `静帧 ${stills.length}`,
    `接缝重复 ${seams.length}`,
    `重复帧 ${duplicates.length}`
  ]
  if (missing.length) parts.push(`采样不全 ${missing.length}`)
  const first = issues[0]
  return `${shots.length} 镜接缝审计：${parts.join(' / ')}；首个问题在 ${formatAt(first.atSeconds)}（${first.shots.map((n) => `镜 ${n}`).join('、')}）`
}
export const HARDSUB_DETECT = {
  bottomRatio: 0.38,
  analysisWidth: 480,
  edgeDelta: 32,
  edgeRatio: 0.012,
  brightRatio: 0.34,
  minSegments: 2,
  maxRunRatio: 0.60,
  minBandHeight: 6,
  maxBandHeight: 12,
  brightLevel: 200,
  darkLevel: 60,
  minDarkRatio: 0.10,
  frameSamples: 3,
  voteRatio: 0.5
} as const
export interface HardsubFrameResult {
  frame: number
  hit: boolean
  coverage: number
  edgeRatio: number
  bandHeight: number
}
export interface HardsubDetection {
  detected: boolean
  hits: number
  samples: number
  frames: HardsubFrameResult[]
  reason: string
}
export interface GrayImage {
  width: number
  height: number
  data: Uint8Array
}
export function analyzeGrayFrame(image: GrayImage, options: Partial<typeof HARDSUB_DETECT> = {}): {
  hit: boolean
  coverage: number
  edgeRatio: number
  bandHeight: number
} {
  const config = { ...HARDSUB_DETECT, ...options }
  const { width, height, data } = image
  const empty = { hit: false, coverage: 0, edgeRatio: 0, bandHeight: 0 }
  if (!Number.isFinite(width) || !Number.isFinite(height) || width < 16 || height < 8) return empty
  if (data.length < width * height) return empty
  let sum = 0
  let peak = 0
  for (let index = 0; index < width * height; index++) {
    const value = data[index]
    sum += value
    if (value > peak) peak = value
  }
  const mean = sum / (width * height)
  const brightLevel = Math.min(
    config.brightLevel,
    Math.max(mean + 12, Math.round(mean + (peak - mean) * 0.55))
  )
  const rows: Array<{ text: boolean; bright: number; edge: number; dark: number }> = []
  for (let y = 0; y < height; y++) {
    const offset = y * width
    let bright = 0
    let dark = 0
    let edges = 0
    let segments = 0
    let longestRun = 0
    let run = 0
    for (let x = 1; x < width; x++) {
      if (Math.abs(data[offset + x] - data[offset + x - 1]) >= config.edgeDelta) edges += 1
    }
    for (let x = 0; x < width; x++) {
      const value = data[offset + x]
      if (value >= brightLevel) {
        bright += 1
        run += 1
      } else {
        if (value <= config.darkLevel) dark += 1
        if (run > 0) {
          segments += 1
          if (run > longestRun) longestRun = run
        }
        run = 0
      }
    }
    if (run > 0) {
      segments += 1
      if (run > longestRun) longestRun = run
    }
    const brightRatio = bright / width
    const darkRatio = dark / width
    const edgeRatio = edges / width
    const isText =
      brightRatio >= config.brightRatio &&
      darkRatio >= config.minDarkRatio &&
      edgeRatio >= config.edgeRatio &&
      segments >= config.minSegments &&
      longestRun / width <= config.maxRunRatio
    rows.push({ text: isText, bright: brightRatio, edge: edgeRatio, dark: darkRatio })
  }
  let best = { coverage: 0, edgeRatio: 0, bandHeight: 0 }
  let start = -1
  const flush = (end: number): void => {
    if (start < 0) return
    const bandHeight = end - start + 1
    start = -1
    if (bandHeight < config.minBandHeight || bandHeight > config.maxBandHeight) return
    let brightSum = 0
    let edgeMax = 0
    for (let y = end - bandHeight + 1; y <= end; y++) {
      brightSum += rows[y].bright
      if (rows[y].edge > edgeMax) edgeMax = rows[y].edge
    }
    const coverage = brightSum / bandHeight
    if (coverage > best.coverage) best = { coverage, edgeRatio: edgeMax, bandHeight }
  }
  for (let y = 0; y < rows.length; y++) {
    if (rows[y].text) {
      if (start < 0) start = y
    } else {
      flush(y - 1)
    }
  }
  flush(rows.length - 1)
  return { hit: best.coverage >= config.brightRatio, ...best }
}
export function voteHardsub(frames: HardsubFrameResult[], options: Partial<typeof HARDSUB_DETECT> = {}): HardsubDetection {
  const config = { ...HARDSUB_DETECT, ...options }
  const samples = frames.length
  const hits = frames.filter((frame) => frame.hit).length
  if (!samples) {
    return { detected: false, hits: 0, samples: 0, frames, reason: '没有可用采样帧' }
  }
  const detected = hits / samples > config.voteRatio
  const peak = Math.max(...frames.map((frame) => frame.coverage))
  const reason = detected
    ? `${hits}/${samples} 帧在画面下部检出高对比文字行带（最高覆盖率 ${peak.toFixed(2)}），判定为内嵌字幕`
    : `${hits}/${samples} 帧命中，未达判定线（需超过半数帧），最高覆盖率 ${peak.toFixed(2)}`
  return { detected, hits, samples, frames, reason }
}
function decodeAscii(buffer: Uint8Array, start: number, end: number): string {
  let text = ''
  for (let index = start; index < end; index += 1) text += String.fromCharCode(buffer[index])
  return text
}
export function parsePgm(buffer: Uint8Array): GrayImage | null {
  if (buffer.length < 16 || buffer[0] !== 0x50 || buffer[1] !== 0x35) return null
  let pos = 2
  const tokens: string[] = []
  while (tokens.length < 3) {
    while (pos < buffer.length && [0x20, 0x0a, 0x0d, 0x09].includes(buffer[pos])) pos += 1
    if (pos >= buffer.length) return null
    if (buffer[pos] === 0x23) {
      while (pos < buffer.length && buffer[pos] !== 0x0a) pos += 1
      continue
    }
    const start = pos
    while (pos < buffer.length && ![0x20, 0x0a, 0x0d, 0x09].includes(buffer[pos])) pos += 1
    if (start === pos) return null
    tokens.push(decodeAscii(buffer, start, pos))
  }
  pos += 1
  const [rawWidth, rawHeight, rawMax] = tokens
  const width = Number(rawWidth)
  const height = Number(rawHeight)
  const maxValue = Number(rawMax)
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) return null
  if (!Number.isFinite(maxValue) || maxValue <= 0 || maxValue > 255) return null
  const expected = width * height
  if (buffer.length - pos < expected) return null
  return { width, height, data: buffer.subarray(pos, pos + expected) }
}
