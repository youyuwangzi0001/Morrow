import { ipcMain, type IpcMainInvokeEvent } from 'electron'
import type { Result } from '../shared/types'
export type FeatureHandler = (
  payload: unknown,
  event: IpcMainInvokeEvent
) => unknown | Promise<unknown>
const handlers = new Map<string, FeatureHandler>()
const READ_ACTIONS: Record<string, ReadonlySet<string>> = {
  files: new Set(['archive-list', 'document-preview', 'docx-html', 'inspect', 'list', 'pptx-preview', 'preview', 'read', 'reveal', 'stat', 'startdrag']),
  git: new Set(['branches', 'diff', 'log', 'show', 'status']),
  terminal: new Set(['list', 'profiles', 'read', 'resize']),
  history: new Set(['diff', 'list']),
  media: new Set(['catalog', 'open-model-dir', 'pick', 'pick-files', 'pick-manifest', 'resolve-model-files', 'status']),
  permissions: new Set(['list-log', 'list-rules']),
  schedules: new Set(['list']),
  studio: new Set([
    'data-dir-info',
    'open-data-dir',
    'open-path',
    'open-project-dir',
    'pick-import',
    'pick-package',
    'reveal',
    // @core 创作台混合通道：读类动作放行，写类动作（保存、生成、导出、删除…）在只读档拒绝
    'action:get',
    'action:list',
    'action:list-jobs',
    'action:list-trash',
    'action:list-versions',
    'action:status',
    'action:export-preflight',
    'action:text-routes',
    'action:asset-proxy',
    'action:asset-waveform',
    'action:cover',
    'action:noop'
  ]),
  subscriptions: new Set(['status', 'login-url', 'pick-codex-auth']),
  browser: new Set([
    'back',
    'close',
    'debug-info',
    'forward',
    'get-state',
    'navigate',
    'open',
    'open-preview',
    'reload',
    'reveal-download',
    'set-bounds',
    'set-visible',
    'stop',
    'tab-activate',
    'tab-close',
    'tab-new'
  ])
}
export class ReadOnlyModeError extends Error {
  readonly code = 'READ_ONLY'
  readonly hint = '把权限切换为「询问」或「完全访问」后再试。'
  constructor(message = '当前是只读模式，不能执行这个操作。') {
    super(message)
    this.name = 'ReadOnlyModeError'
  }
}
let readOnlyProbe: () => boolean = () => false
export function setReadOnlyProbe(probe: () => boolean): void {
  readOnlyProbe = probe
}
function payloadActionType(payload: unknown): string {
  if (!payload || typeof payload !== 'object') return ''
  const type = (payload as { type?: unknown }).type
  return typeof type === 'string' ? type.toLowerCase() : ''
}
export function isWriteChannel(channel: string, payload?: unknown): boolean {
  const match = /^feature:([a-z0-9-]+):([a-z0-9-]+)$/i.exec(channel)
  if (!match) return false
  const family = match[1].toLowerCase()
  const readActions = READ_ACTIONS[family]
  if (!readActions) return false
  const action = match[2].toLowerCase()
  if (action === 'action') return !readActions.has(`action:${payloadActionType(payload)}`)
  return !readActions.has(action)
}
function guardChannel(channel: string, payload: unknown): void {
  if (!isWriteChannel(channel, payload)) return
  let readOnly = true
  try {
    readOnly = readOnlyProbe()
  } catch {
    readOnly = true
  }
  if (readOnly) throw new ReadOnlyModeError()
}
function domainErrorCode(err: unknown): { code: string; hint?: string } | null {
  if (!err || typeof err !== 'object') return null
  const raw = (err as { code?: unknown }).code
  if (typeof raw !== 'string' || !/^[A-Z][A-Z0-9_]*$/.test(raw)) return null
  const hint = (err as { hint?: unknown }).hint
  return typeof hint === 'string' && hint ? { code: raw, hint } : { code: raw }
}
function featureError(err: unknown): Result<never> {
  const message = err instanceof Error ? err.message : String(err)
  const domain = domainErrorCode(err)
  if (domain) return { ok: false, error: { code: domain.code, message, ...(domain.hint ? { hint: domain.hint } : {}) } }
  return { ok: false, error: { code: 'FEATURE_ERROR', message } }
}
export function registerFeatureHandler(channel: string, handler: FeatureHandler): void {
  if (!channel.startsWith('feature:')) {
    throw new Error(`feature channel 必须以 feature: 开头：${channel}`)
  }
  if (handlers.has(channel)) throw new Error(`feature channel 重复注册：${channel}`)
  handlers.set(channel, handler)
}
export function installFeatureIpc(): void {
  for (const [channel, handler] of handlers) {
    ipcMain.handle(channel, async (event, payload): Promise<Result<unknown>> => {
      try {
        guardChannel(channel, payload)
        return { ok: true, data: await handler(payload, event) }
      } catch (err) {
        return featureError(err)
      }
    })
  }
}
export async function invokeFeatureForTest<T = unknown>(
  channel: string,
  payload?: unknown
): Promise<Result<T>> {
  const handler = handlers.get(channel)
  if (!handler) return { ok: false, error: { code: 'FEATURE_CHANNEL', message: `未注册的 feature channel：${channel}` } }
  try {
    guardChannel(channel, payload)
    return { ok: true, data: (await handler(payload, {} as IpcMainInvokeEvent)) as T }
  } catch (err) {
    return featureError(err)
  }
}
export function sendFeatureEvent(channel: string, payload: unknown): void {
  if (!channel.startsWith('feature:')) return
  try {
    const { BrowserWindow } = require('electron') as typeof import('electron')
    for (const win of BrowserWindow.getAllWindows()) {
      if (!win.isDestroyed()) win.webContents.send(channel, payload)
    }
  } catch {
  }
}
