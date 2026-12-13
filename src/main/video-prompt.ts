import { loadPromptKit } from './prompt-kit'
export interface PromptShot {
  shotSize: string
  cameraMove: string
  action: string
  dialogue?: string
  speaker?: string
  tone?: string
}
export interface PromptSegment {
  index: number
  total: number
  title: string
  spatialLock: Array<{ name: string; side: 'LEFT' | 'RIGHT'; facing: 'LEFT' | 'RIGHT' }>
  centreProp?: string
  entryState: string
  shots: PromptShot[]
  exitState: string
  soundscape: string
}
export const AUDIO_LINES = loadPromptKit().v4.audioLines as {
  soundscapeSuffix: string
  music: string
  noSubtitles: string
}
export const PROMPT_LINES = loadPromptKit().v4.lines
export const SHOT_CUT_SECONDS = [0, 2.5, 5, 7.5] as const
export function formatTimecode(seconds: number): string {
  const whole = Math.floor(seconds)
  const ms = Math.round((seconds - whole) * 1000)
  const minutes = Math.floor(whole / 60)
  const secs = whole % 60
  return `${String(minutes).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${String(ms).padStart(3, '0')}`
}
function facingFor(side: 'LEFT' | 'RIGHT'): 'LEFT' | 'RIGHT' {
  return side === 'LEFT' ? 'RIGHT' : 'LEFT'
}
function fill(template: string, values: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (match, key: string) =>
    key in values ? String(values[key]) : match
  )
}
export function buildV4Prompt(segment: PromptSegment): string {
  const L = PROMPT_LINES
  const lines: string[] = []
  lines.push(fill(L.segmentHeader, { index: segment.index, total: segment.total, title: segment.title }))
  lines.push(L.spatialLock)
  for (const actor of segment.spatialLock) {
    const facing = actor.facing ?? facingFor(actor.side)
    lines.push(fill(L.actorLock, { name: actor.name, side: actor.side, facing }))
  }
  if (segment.centreProp) lines.push(fill(L.centreProp, { prop: segment.centreProp }))
  lines.push(L.eyeLine)
  lines.push(L.entryState)
  lines.push(segment.entryState)
  const shots = segment.shots.slice(0, 4)
  shots.forEach((shot, index) => {
    const head =
      index === 0
        ? L.shotHead
        : fill(L.cut, {
            timecode: formatTimecode(SHOT_CUT_SECONDS[index] ?? index * 2.5),
            shotSize: shot.shotSize,
            cameraMove: shot.cameraMove
          })
    if (index === 0) {
      lines.push(`${head} ${fill(L.shotBodyFirst, { shotSize: shot.shotSize, cameraMove: shot.cameraMove, action: shot.action })}`)
    } else {
      lines.push(`${head} ${shot.action}`)
    }
    if (shot.dialogue?.trim()) {
      const speaker = shot.speaker ?? L.defaultSpeaker
      const tone = shot.tone ? `, ${shot.tone}` : ''
      lines.push(fill(L.dialogue, { speaker, tone, text: shot.dialogue.trim() }))
    }
  })
  lines.push(L.exitState)
  lines.push(segment.exitState)
  lines.push(fill(L.soundscape, { soundscape: segment.soundscape, suffix: AUDIO_LINES.soundscapeSuffix }))
  lines.push(AUDIO_LINES.music)
  lines.push(AUDIO_LINES.noSubtitles)
  return lines.join('\n')
}
export interface PromptCheck {
  id: string
  level: 'error' | 'warn'
  ok: boolean
  detail: string
}
export function scanChineseBoundary(prompt: string): Array<{ index: number; text: string; context: string }> {
  const violations: Array<{ index: number; text: string; context: string }> = []
  const masked = prompt.replace(/<d>\[Chinese\][\s\S]*?<\/d>/g, (match) => ' '.repeat(match.length))
  const chinese = /[\u4e00-\u9fff]+/g
  let match: RegExpExecArray | null
  while ((match = chinese.exec(masked)) !== null) {
    const index = match.index
    violations.push({
      index,
      text: match[0],
      context: prompt.slice(Math.max(0, index - 30), Math.min(prompt.length, index + match[0].length + 30)).replace(/\n/g, '⏎')
    })
  }
  return violations
}
const FORBIDDEN_PATTERNS: Array<{ id: string; pattern: RegExp; detail: string; level: 'error' | 'warn' }> = [
  {
    id: 'no-style-lock',
    pattern: /STYLE\s*LOCK|CHARACTER\s*LOCK|REFERENCE\s*MATERIALS/i,
    detail: '提示词里出现 STYLE LOCK / CHARACTER LOCK / REFERENCE MATERIALS：与资产图打架，会导致风格平均化',
    level: 'error'
  },
  {
    id: 'no-picture-tag',
    pattern: /@图片\d+|<Picture\s*\d+>/i,
    detail: '提示词里出现 @图片N 或 <Picture N>：模型不解析这类引用，只会当成文字',
    level: 'error'
  },
  {
    id: 'no-camera-locked',
    pattern: /Camera:\s*locked|No\s+pan,?\s*no\s+orbit|static\s+camera\s+throughout/i,
    detail: '提示词里写 Camera: locked / No pan, no orbit：模型会照做，画面全死。要用带速度词的运镜表达「不要静止」',
    level: 'error'
  }
]
export function validateV4Prompt(prompt: string): PromptCheck[] {
  const checks: PromptCheck[] = []
  const push = (id: string, level: 'error' | 'warn', ok: boolean, detail: string): void => {
    checks.push({ id, level, ok, detail: ok ? '' : detail })
  }
  const order = ['# Segment', '[SPATIAL LOCK]', '[ENTRY STATE]', '[Shot 1]', '[EXIT STATE]', 'overall_soundscape:']
  const positions = order.map((token) => prompt.indexOf(token))
  push('E01-segment-title', 'error', positions[0] >= 0, '缺少英文段标题（# Segment N/M - Title）')
  push('E02-spatial-lock', 'error', positions[1] >= 0, '缺少 [SPATIAL LOCK] 段')
  push('E03-entry-state', 'error', positions[2] >= 0, '缺少 [ENTRY STATE] 段（必须是上一段 EXIT 的逐字原文）')
  push('E04-first-shot', 'error', positions[3] >= 0, '缺少 [Shot 1]')
  push('E05-exit-state', 'error', positions[4] >= 0, '缺少 [EXIT STATE] 段')
  push('E06-audio-soundscape', 'error', positions[5] >= 0, '缺少 overall_soundscape 音频行')
  const ordered = positions.every((value, index) => index === 0 || value > positions[index - 1])
  push('E07-structure-order', 'error', positions.every((value) => value >= 0) && ordered, '段落顺序不符合 v4 骨架：标题 → SPATIAL LOCK → ENTRY STATE → Shot → EXIT STATE → 音频')
  const cutCount = (prompt.match(/At \d{2}:\d{2}\.\d{3}, the camera cuts to a /g) ?? []).length
  push('E08-four-shots', 'error', cutCount === 3, `应有 3 个切镜时间码（4 镜 / 10 秒），实际 ${cutCount} 个`)
  const timecodes = [...prompt.matchAll(/At (\d{2}:\d{2}\.\d{3})/g)].map((match) => match[1])
  const expected = SHOT_CUT_SECONDS.slice(1).map((seconds) => formatTimecode(seconds))
  const timecodesOk = timecodes.length === 3 && timecodes.every((value, index) => value === expected[index])
  push('E09-timecode-exact', 'error', timecodesOk, `时间码必须是 ${expected.join(' / ')}，实际 ${timecodes.join(' / ') || '无'}`)
  push('E10-audio-three-lines', 'error', prompt.includes(AUDIO_LINES.music) && prompt.includes(AUDIO_LINES.noSubtitles) && prompt.includes(AUDIO_LINES.soundscapeSuffix), '音频三行不完整：需要 overall_soundscape、non_diegetic_music: N/A、No subtitles 三行齐全')
  const violations = scanChineseBoundary(prompt)
  push(
    'E11-chinese-boundary',
    'error',
    violations.length === 0,
    `有 ${violations.length} 处中文在 <d>[Chinese]</d> 之外（会被模型当台词念出来）：${violations.slice(0, 3).map((item) => `「${item.text}」`).join('、')}`
  )
  for (const rule of FORBIDDEN_PATTERNS) {
    push(rule.id, rule.level, !rule.pattern.test(prompt), rule.detail)
  }
  const speedWord = /slow|fast|rapid|gentle|steady|quick|deliberate|glacial|sudden|smooth/i
  push('W12-camera-speed-word', 'warn', speedWord.test(prompt), '运镜缺少速度词（slow / fast / rapid 等）：没有速度词的运镜容易变成静帧')
  push('W13-spatial-lock-complete', 'warn', /Eye-line never swaps/i.test(prompt) && /ALWAYS on the (LEFT|RIGHT)/i.test(prompt), 'SPATIAL LOCK 缺少「站位/视线不互换」的固定句')
  const exitAt = prompt.indexOf('[EXIT STATE]')
  const afterExit = exitAt >= 0 ? prompt.slice(exitAt + '[EXIT STATE]'.length, prompt.indexOf('overall_soundscape:', exitAt)).trim() : ''
  push('W14-exit-state-filled', 'warn', afterExit.length > 0, '[EXIT STATE] 是空的：下一段的 ENTRY STATE 需要逐字复用它')
  return checks
}
export function promptHasErrors(checks: PromptCheck[]): boolean {
  return checks.some((check) => !check.ok && check.level === 'error')
}
const KIT = loadPromptKit()
const SHOT_SIZE_MAP: Array<{ pattern: RegExp; en: string }> = [
  /大特写|extremely close/i,
  /特写|close[- ]?up|CU/i,
  /中近景|medium close/i,
  /中景|medium shot|MS/i,
  /中全景|medium wide/i,
  /全景|wide shot|WS/i,
  /远景|大远景|extreme wide|long shot/i,
  /过肩|over[- ]?the[- ]?shoulder|OTS/i
].map((pattern, index) => ({ pattern, en: KIT.adapter.shotSizes[index] }))
const CAMERA_MOVE_MAP: Array<{ pattern: RegExp; en: string }> = [
  /推近|推|push[- ]?in/i,
  /拉开|拉远|拉|pull[- ]?back|pull[- ]?out/i,
  /摇镜|横摇|摇|pan/i,
  /升降|crane|升降台/i,
  /跟拍|跟随|track|tracking/i,
  /手持|晃动|handheld|shake/i,
  /环绕|orbit/i,
  /固定|静止|static|locked/i
].map((pattern, index) => ({ pattern, en: KIT.adapter.cameraMoves[index] }))
const ACTION_CUES: Array<{ pattern: RegExp; en: string }> = [
  /反着|反向|倒着|逆转|倒流/,
  /水珠|雨|滴水|流水/,
  /灯|光|反光|泛出/,
  /拆开|拆|解开|分开/,
  /张开|撑开|展开|打开/,
  /收拢|收起|合上|收/,
  /站|立|靠在/,
  /转身|回头|看向|望向/,
  /走向|走近|靠近|上前/,
  /停|悬|静止|定格/,
  /滴落|落下|坠/,
  /颤动|抖|震/
].map((pattern, index) => ({ pattern, en: KIT.adapter.cues[index] }))
const FALLBACKS = KIT.adapter.fallbacks as {
  shotSize: string
  cameraMove: string
  action: string
  entryState: string
  exitState: string
  soundscape: string
  speaker: string
  tone: string
}
export function mapShotSize(chinese: string): string {
  const text = chinese.trim()
  if (!text) return FALLBACKS.shotSize
  for (const entry of SHOT_SIZE_MAP) {
    if (entry.pattern.test(text)) return entry.en
  }
  return FALLBACKS.shotSize
}
export function mapCameraMove(chinese: string): string {
  const text = chinese.trim()
  if (!text) return FALLBACKS.cameraMove
  for (const entry of CAMERA_MOVE_MAP) {
    if (entry.pattern.test(text)) return entry.en
  }
  return FALLBACKS.cameraMove
}
export function hasChinese(text: string): boolean {
  return /[\u4e00-\u9fff]/.test(text)
}
export function mapAction(chinese: string, fallback: string): string {
  const text = chinese.trim()
  if (!text) return fallback
  if (!hasChinese(text)) return text
  const latin = text.replace(/[\u4e00-\u9fff，。、；：！？「」『』（）]/g, ' ').replace(/\s+/g, ' ').trim()
  const detail = describeActionContent(text)
  const base = detail || fallback
  return latin ? `${base} ${latin}` : base
}
function describeActionContent(text: string): string {
  const cues: string[] = []
  for (const entry of ACTION_CUES) {
    if (entry.pattern.test(text)) cues.push(entry.en)
  }
  if (!cues.length) return ''
  return cues.slice(0, 2).map((cue) => `${cue.charAt(0).toUpperCase()}${cue.slice(1)}.`).join(' ')
}
export interface ShotLike {
  number: number
  action: string
  camera: string
  shotSize: string
  dialogue: string
  speaker: string
  continuity: string
}
export interface SegmentContext {
  index: number
  total: number
  title: string
  spatialLock?: Array<{ name: string; side: 'LEFT' | 'RIGHT' }>
  entryState?: string
  exitState?: string
  soundscape?: string
  centreProp?: string
}
function speakerName(chinese: string, index: number): string {
  const text = chinese.trim()
  if (!text) return `${FALLBACKS.speaker} ${index + 1}`
  if (!hasChinese(text)) return text
  return `${FALLBACKS.speaker} ${index + 1}`
}
export function toPromptShot(shot: ShotLike, index: number): PromptShot {
  return {
    shotSize: mapShotSize(shot.shotSize),
    cameraMove: mapCameraMove(shot.camera),
    action: mapAction(shot.action, FALLBACKS.action),
    ...(shot.dialogue.trim() ? { dialogue: shot.dialogue.trim() } : {}),
    ...(shot.dialogue.trim() ? { speaker: speakerName(shot.speaker, index) } : {}),
    ...(shot.dialogue.trim() ? { tone: FALLBACKS.tone } : {})
  }
}
export function buildSegmentFromShots(shots: ShotLike[], context: SegmentContext): PromptSegment {
  const spatialLock = (context.spatialLock ?? [{ name: 'The Protagonist', side: 'LEFT' as const }]).map((actor) => ({
    name: actor.name,
    side: actor.side,
    facing: (actor.side === 'LEFT' ? 'RIGHT' : 'LEFT') as 'LEFT' | 'RIGHT'
  }))
  return {
    index: context.index,
    total: context.total,
    title: context.title,
    spatialLock,
    ...(context.centreProp ? { centreProp: context.centreProp } : {}),
    entryState: context.entryState ?? (shots[0]?.continuity.trim() || FALLBACKS.entryState),
    shots: shots.slice(0, 4).map((shot, index) => toPromptShot(shot, index)),
    exitState: context.exitState ?? FALLBACKS.exitState,
    soundscape: context.soundscape ?? FALLBACKS.soundscape
  }
}
export function shotsNeededForV4(count: number): number {
  return Math.max(0, 4 - count)
}
