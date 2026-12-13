import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { dataPath } from './workspace'
import { log } from './logger'
const FOCUS_INTENT_TTL_MS = 5 * 60_000
interface FocusIntent {
  sessionId: string
  at: number
}
function intentFile(): string {
  return join(dataPath(), 'runtime', 'pending-focus.json')
}
export function rememberFocusIntent(sessionId: string): void {
  try {
    const file = intentFile()
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, JSON.stringify({ sessionId, at: Date.now() } satisfies FocusIntent), 'utf8')
  } catch (err) {
    log.warn('focus intent write failed', { error: String(err) })
  }
}
export function clearFocusIntent(): void {
  try {
    rmSync(intentFile(), { force: true })
  } catch {
  }
}
export function consumeFocusIntent(): string | null {
  let file: string
  try {
    file = intentFile()
  } catch {
    return null
  }
  if (!existsSync(file)) return null
  try {
    const parsed = JSON.parse(readFileSync(file, 'utf8')) as Partial<FocusIntent>
    if (typeof parsed.sessionId !== 'string' || typeof parsed.at !== 'number') return null
    if (Date.now() - parsed.at > FOCUS_INTENT_TTL_MS) return null
    return parsed.sessionId
  } catch {
    return null
  } finally {
    clearFocusIntent()
  }
}
export function peekFocusIntent(): string | null {
  try {
    const file = intentFile()
    if (!existsSync(file)) return null
    const parsed = JSON.parse(readFileSync(file, 'utf8')) as Partial<FocusIntent>
    if (typeof parsed.sessionId !== 'string' || typeof parsed.at !== 'number') return null
    if (Date.now() - parsed.at > FOCUS_INTENT_TTL_MS) return null
    return parsed.sessionId
  } catch {
    return null
  }
}
