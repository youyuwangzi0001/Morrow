export const SHOT_SIZE_ORDER = ['EWS', 'WS', 'MS', 'MCU', 'CU', 'ECU'] as const
export type ShotSize = (typeof SHOT_SIZE_ORDER)[number]
export const SHOT_SIZE_LABELS: Record<ShotSize, string> = {
  EWS: '大远景',
  WS: '全景',
  MS: '中景',
  MCU: '中近景',
  CU: '特写',
  ECU: '大特写'
}
export function shotSizeLabel(size: ShotSize): string {
  return SHOT_SIZE_LABELS[size]
}
export function directorShotSize(raw: string): ShotSize | null {
  const text = raw.trim()
  if (!text) return null
  if (text.includes('大远景')) return 'EWS'
  if (text.includes('大特写')) return 'ECU'
  if (text.includes('中近景')) return 'MCU'
  if (text.includes('特写')) return 'CU'
  if (text.includes('远景') || text.includes('全景')) return 'WS'
  if (text.includes('中景')) return 'MS'
  return null
}
export const SHOT_SIZE_CHAIN: ShotSize[] = ['WS', 'CU', 'MS', 'MCU']
export interface DirectedShot {
  number: number
  shotSize: ShotSize
  cameraMove: string
  action: string
  reaction: boolean
}
export interface DirectedSegment {
  index: number
  beat: 'bun' | 'fan' | 'bao' | 'shuang'
  shots: DirectedShot[]
}
export interface DirectorIssue {
  level: 'error' | 'warn'
  code: string
  message: string
}
export function shotSizeDistance(a: ShotSize, b: ShotSize): number {
  return Math.abs(SHOT_SIZE_ORDER.indexOf(a) - SHOT_SIZE_ORDER.indexOf(b))
}
export function buildShotSizeChain(count: number, options: { reactionIndices?: number[] } = {}): ShotSize[] {
  const total = Math.max(1, Math.min(6, count))
  const reactions = new Set((options.reactionIndices ?? []).map((index) => index))
  const chain: ShotSize[] = []
  for (let index = 0; index < total; index += 1) {
    let candidate = SHOT_SIZE_CHAIN[index % SHOT_SIZE_CHAIN.length]
    if (reactions.has(index) && (candidate === 'WS' || candidate === 'EWS')) candidate = 'MCU'
    if (index > 0 && candidate === chain[index - 1]) {
      const nextIndex = Math.min(SHOT_SIZE_ORDER.length - 1, SHOT_SIZE_ORDER.indexOf(candidate) + 1)
      candidate = SHOT_SIZE_ORDER[nextIndex]
    }
    chain.push(candidate)
  }
  return chain
}
export function auditShotSizeChain(shots: DirectedShot[]): DirectorIssue[] {
  const issues: DirectorIssue[] = []
  for (let index = 1; index < shots.length; index += 1) {
    const previous = shots[index - 1]
    const current = shots[index]
    if (previous.shotSize === current.shotSize) {
      issues.push({
        level: 'warn',
        code: 'adjacent-same-size',
        message: `第 ${previous.number} 镜与第 ${current.number} 镜都是${SHOT_SIZE_LABELS[current.shotSize]}（${current.shotSize}），相邻景别相同会像 PPT`
      })
      continue
    }
    if (shotSizeDistance(previous.shotSize, current.shotSize) === 0) {
      issues.push({
        level: 'warn',
        code: 'no-size-difference',
        message: `第 ${previous.number} 镜与第 ${current.number} 镜景别差 0 级，不满足三十度原则`
      })
    }
  }
  return issues
}
export interface StoryboardTable {
  segments: DirectedSegment[]
}
export function auditStoryboard(table: StoryboardTable): DirectorIssue[] {
  const issues: DirectorIssue[] = []
  const firstShot = table.segments[0]?.shots[0]
  if (!firstShot) {
    issues.push({ level: 'error', code: 'empty-table', message: '分镜表是空的，无法审核' })
    return issues
  }
  if (firstShot.shotSize === 'EWS' || firstShot.shotSize === 'WS') {
    issues.push({
      level: 'error',
      code: 'weak-opening',
      message: `首镜是${SHOT_SIZE_LABELS[firstShot.shotSize]}（${firstShot.shotSize}），属于静开场/空镜开场。前 5 秒定生死，首镜必须是强冲突或大动势，换近一点的景别或加主体动作。`
    })
  }
  for (const segment of table.segments) {
    const chainIssues = auditShotSizeChain(segment.shots)
    issues.push(...chainIssues.map((issue) => ({ ...issue, message: `段 ${segment.index}：${issue.message}` })))
    if (!segment.shots.some((shot) => shot.reaction)) {
      issues.push({
        level: 'warn',
        code: 'no-reaction-shot',
        message: `段 ${segment.index} 没有反应镜。动作-反应单元必须成对出现：只有动作，观众不知道该有什么感受。建议把尾镜改成反应镜。`
      })
    }
  }
  const all = table.segments.flatMap((segment) => segment.shots)
  if (all.length >= 4) {
    const showy = all.filter((shot) => isShowyMove(shot.cameraMove)).length
    const ratio = showy / all.length
    if (ratio < 0.25) {
      issues.push({
        level: 'warn',
        code: 'few-showy-shots',
        message: `出彩镜只有 ${showy}/${all.length}（${Math.round(ratio * 100)}%），低于 25%。全是常规运镜会显得平，需要几镜更有想法的运动。`
      })
    } else if (ratio > 0.35) {
      issues.push({
        level: 'warn',
        code: 'too-many-showy-shots',
        message: `出彩镜 ${showy}/${all.length}（${Math.round(ratio * 100)}%），超过 35%。出彩镜需要标准镜反衬，全是花活反而没有重点。`
      })
    }
  }
  return issues
}
const SHOWY_MOVES = /whip|crash zoom|dolly zoom|orbit|handheld|rack focus|crane|sweeping|arc shot|vertigo/i
export function isShowyMove(cameraMove: string): boolean {
  return SHOWY_MOVES.test(cameraMove)
}
export function markReactionShots(
  segment: { index: number; beat: DirectedSegment['beat']; shots: Array<Omit<DirectedShot, 'reaction' | 'number'> & { dialogue?: string }> },
  focus: string
): DirectedSegment {
  const shots: DirectedShot[] = segment.shots.map((shot, index) => ({
    number: index + 1,
    shotSize: shot.shotSize,
    cameraMove: shot.cameraMove,
    action: shot.action,
    reaction: false
  }))
  let marked = false
  for (let index = 0; index < segment.shots.length; index += 1) {
    const hasDialogue = Boolean(segment.shots[index].dialogue?.trim())
    const next = index + 1
    if (hasDialogue && next < shots.length && !segment.shots[next].dialogue?.trim() && !shots[next].reaction) {
      shots[next].reaction = true
      marked = true
    }
  }
  if (!marked && shots.length) {
    shots[shots.length - 1].reaction = true
  }
  void focus
  return { index: segment.index, beat: segment.beat, shots }
}
export function cameraMovesForBeat(beat: DirectedSegment['beat']): { standard: string[]; showy: string[] } {
  switch (beat) {
    case 'bao':
      return {
        standard: ['slow push in', 'steady lateral track', 'quick pan'],
        showy: ['whip pan', 'crash zoom', 'handheld with impact shake']
      }
    case 'fan':
      return {
        standard: ['slow pull back', 'steady hold with slight drift'],
        showy: ['dolly zoom', 'rack focus']
      }
    case 'shuang':
      return {
        standard: ['slow push in', 'steady crane down'],
        showy: ['slow orbit']
      }
    default:
      return {
        standard: ['slow push in', 'gentle lateral track', 'steady hold with slight drift'],
        showy: ['slow orbit', 'rack focus']
      }
  }
}
export type Beat = 'bun' | 'fan' | 'bao' | 'shuang'
export const BEAT_PACING: Record<Beat, number> = {
  bun: 1.25,
  fan: 0.85,
  bao: 0.7,
  shuang: 0.95
}
export const MAX_LINE_CHARS = 20
export const BASELINE_AVG_CHARS = 8.7
export const LINES_PER_SEGMENT = 3
export const MIN_SHOT_SECONDS = 2.5
export const MAX_SHOT_SECONDS = 12
export interface DialogueLine {
  speaker: string
  text: string
  beat?: Beat
}
export function splitDialogueSentences(text: string): string[] {
  const source = text.trim()
  if (!source) return []
  const sentences: string[] = []
  let buffer = ''
  let depth = 0
  const openQuote = /[「『“"（(]/
  const closeQuote = /[」』”"）)]/
  const isStop = (char: string): boolean => /[。！？；;!?]/.test(char)
  for (let index = 0; index < source.length; index += 1) {
    const char = source[index]
    buffer += char
    if (openQuote.test(char)) depth += 1
    else if (closeQuote.test(char)) depth = Math.max(0, depth - 1)
    if (depth > 0 || !isStop(char)) continue
    while (index + 1 < source.length && isStop(source[index + 1])) {
      index += 1
      buffer += source[index]
    }
    const trimmed = buffer.trim()
    if (trimmed) sentences.push(trimmed)
    buffer = ''
  }
  const tail = buffer.trim()
  if (tail) sentences.push(tail)
  return sentences
}
export function countDialogueSentences(lines: DialogueLine[]): number {
  return lines.reduce((total, line) => total + splitDialogueSentences(line.text).length, 0)
}
export function averageLineChars(lines: DialogueLine[]): number {
  const sentences = lines.flatMap((line) => splitDialogueSentences(line.text))
  if (!sentences.length) return 0
  const total = sentences.reduce((sum, sentence) => sum + sentence.replace(/[^\u4e00-\u9fffA-Za-z0-9]/g, '').length, 0)
  return Math.round((total / sentences.length) * 100) / 100
}
export interface SegmentPlan {
  index: number
  lines: number
  beat: Beat
  durationSec: number
  shotDurations: number[]
}
export interface DurationPlan {
  segments: SegmentPlan[]
  totalSec: number
  varied: boolean
  averageChars: number
  overlongLines: number
  reason: string
}
export function normalizeBeats(beats: Beat[], segmentCount: number): Beat[] {
  const pattern: Beat[] = ['bun', 'bun', 'fan', 'bao', 'shuang', 'bun', 'fan', 'bao', 'shuang']
  const result: Beat[] = []
  for (let index = 0; index < segmentCount; index += 1) {
    const given = beats[index]
    result.push(given ?? pattern[index % pattern.length])
  }
  return result
}
function roundShot(seconds: number): number {
  const clamped = Math.max(MIN_SHOT_SECONDS, Math.min(MAX_SHOT_SECONDS, seconds))
  return Math.round(clamped * 4) / 4
}
export function planDurations(lines: DialogueLine[], options: { beats?: Beat[]; shotSeconds?: number } = {}): DurationPlan {
  const sentences = countDialogueSentences(lines)
  const averageChars = averageLineChars(lines)
  const overlongLines = countOverlongLines(lines)
  const segmentCount = Math.max(1, Math.ceil(sentences / LINES_PER_SEGMENT))
  const beats = normalizeBeats(options.beats ?? [], segmentCount)
  const baseShot = options.shotSeconds ?? 2.5
  const segments: SegmentPlan[] = []
  let remaining = sentences
  for (let index = 0; index < segmentCount; index += 1) {
    const beat = beats[index]
    const slice = Math.min(LINES_PER_SEGMENT, Math.max(remaining, 0))
    const assignedLines = index === segmentCount - 1 ? Math.max(remaining, 1) : slice
    remaining -= assignedLines
    const pacing = BEAT_PACING[beat]
    const shotCount = assignedLines >= LINES_PER_SEGMENT ? 4 : assignedLines >= 2 ? 3 : 2
    const weights = (beat === 'bao' ? [1.15, 0.95, 0.8, 0.65] : beat === 'bun' ? [0.8, 0.95, 1.05, 1.2] : [1.1, 0.9, 1.0, 0.85]).slice(0, shotCount)
    const weightSum = weights.reduce((sum, value) => sum + value, 0)
    const lineFactor = 0.7 + (assignedLines / LINES_PER_SEGMENT) * 0.3
    const drift = 1 + index * 0.06
    const segmentTotal = baseShot * shotCount * pacing * lineFactor * drift
    const shotDurations = weights.map((weight) => roundShot((segmentTotal * weight) / weightSum))
    if (shotDurations.length >= 2 && new Set(shotDurations.map((value) => value.toFixed(1))).size === 1) {
      for (let index = 1; index < shotDurations.length; index += 1) {
        shotDurations[index] = roundShot(shotDurations[index] + 0.5 * index)
      }
    }
    const total = Math.round(shotDurations.reduce((sum, value) => sum + value, 0) * 10) / 10
    segments.push({
      index: index + 1,
      lines: assignedLines,
      beat,
      durationSec: total,
      shotDurations
    })
  }
  const durations = segments.map((segment) => segment.durationSec)
  const unique = new Set(durations.map((value) => value.toFixed(1)))
  const varied = unique.size > 1 || segments.length === 1
  return {
    segments,
    totalSec: Math.round(durations.reduce((sum, value) => sum + value, 0) * 10) / 10,
    varied,
    averageChars,
    overlongLines,
    reason: buildReason(sentences, segmentCount, varied, durations)
  }
}
function buildReason(sentences: number, segmentCount: number, varied: boolean, durations: number[]): string {
  const range = durations.length ? `段长 ${Math.min(...durations).toFixed(1)}–${Math.max(...durations).toFixed(1)}s` : ''
  const spread = varied ? '非等长' : '等长（只有 1 段时视为正常）'
  return `${sentences} 句台词 → ${segmentCount} 段（${LINES_PER_SEGMENT} 句/段），${spread}${range ? '，' + range : ''}`
}
export interface DurationIssue {
  level: 'error' | 'warn'
  code: string
  message: string
}
export function auditDurationPlan(plan: DurationPlan): DurationIssue[] {
  const issues: DurationIssue[] = []
  if (plan.segments.length >= 3 && !plan.varied) {
    issues.push({
      level: 'error',
      code: 'uniform-duration',
      message: `全片 ${plan.segments.length} 段时长都是 ${plan.segments[0]?.durationSec.toFixed(1)}s，属于「全等长＝催眠效应」，必须按情绪节拍重新分配`
    })
  }
  const adjacentSame: string[] = []
  for (let index = 1; index < plan.segments.length; index += 1) {
    const previous = plan.segments[index - 1]
    const current = plan.segments[index]
    if (Math.abs(previous.durationSec - current.durationSec) < 0.05) {
      adjacentSame.push(`段 ${previous.index} 与段 ${current.index} 都是 ${current.durationSec.toFixed(1)}s`)
    }
  }
  if (adjacentSame.length && adjacentSame.length < plan.segments.length) {
    issues.push({
      level: 'warn',
      code: 'adjacent-same-duration',
      message: `相邻段时长相同：${adjacentSame.slice(0, 3).join('；')}。换一个节拍或调一句台词就能拉开`
    })
  }
  if (plan.overlongLines > 0) {
    issues.push({
      level: 'warn',
      code: 'overlong-line',
      message: `${plan.overlongLines} 句台词超过 ${MAX_LINE_CHARS} 字，配音塞不进 2.5 秒的镜头，建议拆句或缩短`
    })
  }
  if (plan.averageChars > 0 && (plan.averageChars < 7 || plan.averageChars > 11)) {
    issues.push({
      level: 'warn',
      code: 'average-chars',
      message: `台词均长 ${plan.averageChars} 字，超出行业基线区间 7–11（中位 ${BASELINE_AVG_CHARS}）`
    })
  }
  return issues
}
export function durationPlanFromShots(
  shots: Array<{ sceneId?: string; durationSec: number; dialogue?: string }>
): DurationPlan {
  const usable = shots
    .map((shot) => ({ ...shot, durationSec: Math.round((shot.durationSec || 0) * 10) / 10 }))
    .filter((shot) => shot.durationSec > 0)
  const byScene = new Map<string, number[]>()
  for (const shot of usable) {
    const key = shot.sceneId || 'scene-0'
    const list = byScene.get(key)
    if (list) list.push(shot.durationSec)
    else byScene.set(key, [shot.durationSec])
  }
  const segments: SegmentPlan[] = []
  for (const durations of byScene.values()) {
    const total = Math.round(durations.reduce((sum, value) => sum + value, 0) * 10) / 10
    segments.push({
      index: segments.length + 1,
      lines: 0,
      beat: 'bun',
      durationSec: total,
      shotDurations: durations
    })
  }
  const totals = segments.map((segment) => segment.durationSec)
  const dialogues = usable.map((shot) => (shot.dialogue ?? '').trim()).filter(Boolean)
  const lines: DialogueLine[] = dialogues.map((text) => ({ speaker: '', text }))
  return {
    segments,
    totalSec: Math.round(totals.reduce((sum, value) => sum + value, 0) * 10) / 10,
    varied: new Set(totals.map((value) => value.toFixed(1))).size > 1 || segments.length <= 1,
    averageChars: averageLineChars(lines),
    overlongLines: countOverlongLines(lines),
    reason: `按成片 ${usable.length} 镜实际时长分 ${segments.length} 段`
  }
}
function countOverlongLines(lines: DialogueLine[]): number {
  return lines.reduce(
    (total, line) =>
      total +
      splitDialogueSentences(line.text).filter(
        (sentence) => sentence.replace(/[^\u4e00-\u9fffA-Za-z0-9]/g, '').length > MAX_LINE_CHARS
      ).length,
    0
  )
}
