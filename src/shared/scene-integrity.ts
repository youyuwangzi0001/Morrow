export function actualClipSeconds(frames?: number, fps?: number): number | undefined {
  if (!frames || !Number.isFinite(frames) || frames <= 0) return undefined
  if (!fps || !Number.isFinite(fps) || fps <= 0) return undefined
  return frames / fps
}
export interface FrameContract {
  plannedSec: number
  actualSec?: number
  usedSec: number
  requestedFrames?: number
  frames?: number
  fps?: number
  shortfallSec: number
  truncated: boolean
  surplusSec: number
}
export function resolveFrameContract(input: {
  plannedSec: number
  frames?: number
  fps?: number
  requestedFrames?: number
}): FrameContract {
  const plannedSec = Math.max(0, Number.isFinite(input.plannedSec) ? input.plannedSec : 0)
  const actualSec = actualClipSeconds(input.frames, input.fps)
  const base: FrameContract = {
    plannedSec,
    usedSec: plannedSec,
    shortfallSec: 0,
    truncated: false,
    surplusSec: 0,
    ...(actualSec !== undefined ? { actualSec } : {}),
    ...(input.requestedFrames ? { requestedFrames: input.requestedFrames } : {}),
    ...(input.frames ? { frames: input.frames } : {}),
    ...(input.fps ? { fps: input.fps } : {})
  }
  if (actualSec === undefined) return base
  const usedSec = Math.min(actualSec, plannedSec)
  const shortfallSec = Math.max(0, plannedSec - actualSec)
  return {
    ...base,
    usedSec,
    shortfallSec: Math.round(shortfallSec * 1000) / 1000,
    truncated: shortfallSec > 0.02,
    surplusSec: Math.round(Math.max(0, actualSec - plannedSec) * 1000) / 1000
  }
}
export function safeClipSeconds(seconds: number): number {
  if (!Number.isFinite(seconds)) return 0.1
  return Math.max(0.1, Math.round(seconds * 1000) / 1000)
}
export interface AttributionExpectation {
  shotNumber: number
  kind: 'image' | 'video'
  width?: number
  height?: number
  seconds?: number
}
export interface AttributionActual {
  kind: 'image' | 'video'
  width?: number
  height?: number
  durationSec?: number
  frames?: number
  fps?: number
}
export interface AttributionIssue {
  field: 'kind' | 'width' | 'height' | 'duration'
  expected: string
  actual: string
  detail: string
}
export interface AttributionResult {
  trusted: boolean
  issues: AttributionIssue[]
  message: string
}
const SIZE_TOLERANCE = 32
const DURATION_TOLERANCE_RATIO = 0.45
const DURATION_TOLERANCE_MIN = 0.8
export function checkAttribution(expectation: AttributionExpectation, actual: AttributionActual): AttributionResult {
  const issues: AttributionIssue[] = []
  if (actual.kind !== expectation.kind) {
    issues.push({
      field: 'kind',
      expected: expectation.kind,
      actual: actual.kind,
      detail: `取回的是${actual.kind === 'video' ? '视频' : '图片'}，这一镜要的是${expectation.kind === 'video' ? '视频' : '图片'}`
    })
  }
  const checkSize = (field: 'width' | 'height'): void => {
    const expected = expectation[field]
    const got = actual[field]
    if (!expected || !got) return
    if (Math.abs(expected - got) <= SIZE_TOLERANCE) return
    issues.push({
      field,
      expected: String(expected),
      actual: String(got),
      detail: `${field === 'width' ? '宽' : '高'} ${got}px，请求是 ${expected}px（差 ${Math.abs(expected - got)}px，超过 ${SIZE_TOLERANCE}px 容差）`
    })
  }
  checkSize('width')
  checkSize('height')
  if (expectation.kind === 'video' && expectation.seconds && actual.durationSec && actual.durationSec > 0) {
    const tolerance = Math.max(DURATION_TOLERANCE_MIN, expectation.seconds * DURATION_TOLERANCE_RATIO)
    if (Math.abs(expectation.seconds - actual.durationSec) > tolerance) {
      issues.push({
        field: 'duration',
        expected: `${expectation.seconds}s`,
        actual: `${actual.durationSec.toFixed(2)}s`,
        detail: `时长 ${actual.durationSec.toFixed(2)}s，请求 ${expectation.seconds}s（差 ${Math.abs(expectation.seconds - actual.durationSec).toFixed(2)}s，超过 ${tolerance.toFixed(2)}s 容差）`
      })
    }
  }
  if (!issues.length) return { trusted: true, issues: [], message: '' }
  return {
    trusted: false,
    issues,
    message:
      `第 ${expectation.shotNumber} 镜取回的内容与请求不符，归属存疑：${issues.map((issue) => issue.detail).join('；')}。` +
      '已暂停挂载，请核对后手动确认，避免把别的镜头结果装到这一镜上。'
  }
}
export function pickMatchingTarget<T extends AttributionExpectation>(
  candidates: T[],
  actual: AttributionActual
): { pick: T | null; reason: 'single' | 'unique' | 'ambiguous' | 'none' } {
  if (candidates.length === 0) return { pick: null, reason: 'none' }
  if (candidates.length === 1) {
    return { pick: candidates[0], reason: 'single' }
  }
  const matched = candidates.filter((candidate) => checkAttribution(candidate, actual).trusted)
  if (matched.length === 1) return { pick: matched[0], reason: 'unique' }
  if (matched.length === 0) return { pick: null, reason: 'none' }
  return { pick: null, reason: 'ambiguous' }
}
