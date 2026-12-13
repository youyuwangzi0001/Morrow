import type { StudioKind } from './studio'
export type StudioPreferenceSource = 'review' | 'annotation' | 'assistant' | 'manual'
export type StudioPreferenceStage = 'all' | 'writing' | 'storyboard' | 'image' | 'voice' | 'music' | 'edit'
export interface StudioPreference {
  id: string
  text: string
  key: string
  kind: StudioKind | 'both'
  stage: StudioPreferenceStage
  source: StudioPreferenceSource
  hits: number
  createdAt: number
  updatedAt: number
  lastProjectId?: string
  enabled?: boolean
}
export interface StudioPreferenceCandidate {
  text: string
  kind?: StudioKind
  stage?: StudioPreferenceStage
  source?: StudioPreferenceSource
  projectId?: string
}
export const PREFERENCE_MAX_CHARS = 160
const PREFERENCE_MIN_CHARS = 4
const VAGUE_ONLY = /^(?:感觉|看着|整体|总觉得|有点|不太|好像|感觉上)?\s*(?:不对|不行|不好|怪|别扭|差|一般|凑合)\s*[。！.!]*$/
const FILLER = /^(?:请|麻烦|帮我|记得|最好)+/u
export function preferenceKey(text: string): string {
  return text
    .toLowerCase()
    .replace(/[\s\u3000]+/g, '')
    .replace(/[，。；、！？,.!?;:"'“”‘’（）()【】\[\]—\-…]/g, '')
    .slice(0, PREFERENCE_MAX_CHARS)
}
export function preferenceSimilarity(a: string, b: string): number {
  if (!a || !b) return 0
  if (a === b) return 1
  const grams = (text: string): Set<string> => {
    const out = new Set<string>()
    for (let index = 0; index + 1 < text.length; index += 1) out.add(text.slice(index, index + 2))
    return out
  }
  const left = grams(a)
  const right = grams(b)
  if (left.size === 0 || right.size === 0) return 0
  const [small, large] = left.size <= right.size ? [left, right] : [right, left]
  let shared = 0
  for (const gram of small) if (large.has(gram)) shared += 1
  const containment = shared / small.size
  const lengthRatio = small.size / large.size
  return containment * Math.max(0.5, lengthRatio)
}
export const PREFERENCE_MERGE_THRESHOLD = 0.5
export function findSimilarPreference(
  preferences: readonly StudioPreference[],
  key: string
): StudioPreference | undefined {
  let best: StudioPreference | undefined
  let bestScore = 0
  for (const item of preferences) {
    const score = item.key === key ? 1 : preferenceSimilarity(item.key, key)
    if (score > bestScore) {
      bestScore = score
      best = item
    }
  }
  return bestScore >= PREFERENCE_MERGE_THRESHOLD ? best : undefined
}
export function isDurablePreference(text: string): boolean {
  const trimmed = text.trim()
  if (trimmed.length < PREFERENCE_MIN_CHARS) return false
  if (VAGUE_ONLY.test(trimmed)) return false
  return true
}
export function normalizePreferenceText(text: string): string {
  const compact = text.replace(/[\s\u3000]+/g, ' ').trim()
  let stripped = compact
  for (;;) {
    const next = stripped.replace(FILLER, '').trim()
    if (next === stripped || next.length < PREFERENCE_MIN_CHARS) break
    stripped = next
  }
  const body = stripped.length >= PREFERENCE_MIN_CHARS ? stripped : compact
  return body.length > PREFERENCE_MAX_CHARS ? `${body.slice(0, PREFERENCE_MAX_CHARS - 1)}…` : body
}
export function toPreference(
  candidate: StudioPreferenceCandidate,
  now = Date.now()
): Omit<StudioPreference, 'id'> | null {
  const text = normalizePreferenceText(candidate.text)
  if (!isDurablePreference(text)) return null
  return {
    text,
    key: preferenceKey(text),
    kind: candidate.kind ?? 'both',
    stage: candidate.stage ?? 'all',
    source: candidate.source ?? 'review',
    hits: 1,
    createdAt: now,
    updatedAt: now,
    ...(candidate.projectId ? { lastProjectId: candidate.projectId } : {})
  }
}
export function mergePreferences(
  existing: readonly StudioPreference[],
  candidates: readonly StudioPreferenceCandidate[],
  now = Date.now(),
  idFor: (key: string) => string = (key) => `pref_${key.slice(0, 16)}`
): { preferences: StudioPreference[]; changed: boolean; added: number; reinforced: number } {
  const next = existing.map((item) => ({ ...item }))
  let added = 0
  let reinforced = 0
  for (const candidate of candidates) {
    const fresh = toPreference(candidate, now)
    if (!fresh) continue
    const hit = findSimilarPreference(next, fresh.key)
    if (hit) {
      hit.hits += 1
      hit.updatedAt = now
      if (fresh.lastProjectId) hit.lastProjectId = fresh.lastProjectId
      if (fresh.text.length > hit.text.length) {
        hit.text = fresh.text
        hit.key = fresh.key
      }
      if (hit.stage === 'all' && fresh.stage !== 'all') hit.stage = fresh.stage
      reinforced += 1
      continue
    }
    const created: StudioPreference = { id: idFor(fresh.key), ...fresh }
    next.push(created)
    added += 1
  }
  return { preferences: next, changed: added + reinforced > 0, added, reinforced }
}
export function activePreferences(
  preferences: readonly StudioPreference[],
  kind: StudioKind,
  stage: StudioPreferenceStage
): StudioPreference[] {
  return preferences
    .filter((item) => item.enabled !== false)
    .filter((item) => item.kind === 'both' || item.kind === kind)
    .filter((item) => item.stage === 'all' || item.stage === stage)
    .sort((a, b) => (b.hits - a.hits) || (b.updatedAt - a.updatedAt))
}
export const PREFERENCE_PROMPT_LIMIT = 8
export function preferencesPromptSection(
  preferences: readonly StudioPreference[],
  kind: StudioKind,
  stage: StudioPreferenceStage,
  limit = PREFERENCE_PROMPT_LIMIT
): string {
  const picked = activePreferences(preferences, kind, stage).slice(0, Math.max(0, limit))
  if (picked.length === 0) return ''
  return ['【长期偏好（历次审核沉淀，必须遵守）】', ...picked.map((item) => `- ${item.text}`)].join('\n')
}
export function removePreference(preferences: readonly StudioPreference[], id: string): StudioPreference[] {
  return preferences.filter((item) => item.id !== id)
}
export function setPreferenceEnabled(
  preferences: readonly StudioPreference[],
  id: string,
  enabled: boolean
): StudioPreference[] {
  return preferences.map((item) => (item.id === id ? { ...item, enabled } : item))
}
const DURABLE_CHECK_KINDS = new Set<string>([
  'continuity',
  'voice',
  'subtitle',
  'visual',
  'audio',
  'quality'
])
export function checkToPreferenceCandidates(
  checks: readonly { kind: string; level: string; title: string; detail: string }[],
  kind: StudioKind,
  projectId?: string
): StudioPreferenceCandidate[] {
  const out: StudioPreferenceCandidate[] = []
  for (const check of checks) {
    if (check.level !== 'error' && check.level !== 'warn') continue
    if (!DURABLE_CHECK_KINDS.has(check.kind)) continue
    const text = check.title.trim()
    if (!text) continue
    out.push({ text, kind, source: 'review', ...(projectId ? { projectId } : {}) })
  }
  return out
}
