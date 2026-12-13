import { createHash, randomUUID } from 'node:crypto'
import { mkdirSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import type { CommandShell } from './types'
export function newId(prefix: string): string {
  const uuid = randomUUID().replace(/-/g, '')
  return `${prefix}_${uuid.slice(0, 16)}`
}
export function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  if (ms <= 0) return Promise.resolve()
  return new Promise<void>((resolve, reject) => {
    if (signal?.aborted) {
      reject(abortError())
      return
    }
    const timer = setTimeout(() => {
      cleanup()
      resolve()
    }, ms)
    const onAbort = (): void => {
      cleanup()
      reject(abortError())
    }
    const cleanup = (): void => {
      clearTimeout(timer)
      signal?.removeEventListener('abort', onAbort)
    }
    signal?.addEventListener('abort', onAbort, { once: true })
  })
}
export function abortError(message = '操作已中断'): Error {
  const err = new Error(message)
  err.name = 'AbortError'
  return err
}
export function isAbortError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false
  const name = (err as { name?: unknown }).name
  return name === 'AbortError' || name === 'AbortException'
}
export function abortable<T>(promise: Promise<T>, signal?: AbortSignal): Promise<T> {  if (!signal) return promise
  if (signal.aborted) {
    void promise.catch(() => undefined)
    return Promise.reject(abortError())
  }
  return new Promise<T>((resolve, reject) => {
    const onAbort = (): void => {
      cleanup()
      reject(abortError())
    }
    const cleanup = (): void => signal.removeEventListener('abort', onAbort)
    signal.addEventListener('abort', onAbort, { once: true })
    promise.then(
      (value) => {
        cleanup()
        resolve(value)
      },
      (err: unknown) => {
        cleanup()
        reject(err)
      }
    )
  })
}
export function sha256(data: string | Uint8Array): string {
  return createHash('sha256').update(data).digest('hex')
}
async function nextWithAbort<T>(iterator: AsyncIterator<T>, signal: AbortSignal): Promise<IteratorResult<T>> {
  if (signal.aborted) return Promise.reject(abortError())
  return new Promise<IteratorResult<T>>((resolve, reject) => {
    let settled = false
    const onAbort = (): void => {
      if (settled) return
      settled = true
      reject(abortError())
    }
    const cleanup = (): void => signal.removeEventListener('abort', onAbort)
    signal.addEventListener('abort', onAbort, { once: true })
    iterator.next().then(
      (result) => {
        if (settled) {
          if (!result.done) void iterator.return?.(undefined)?.catch?.(() => undefined)
          return
        }
        settled = true
        cleanup()
        resolve(result)
      },
      (err: unknown) => {
        if (settled) return
        settled = true
        cleanup()
        reject(err)
      }
    )
  })
}
export async function* iterateWithAbort<T>(iterable: AsyncIterable<T>, signal: AbortSignal): AsyncGenerator<T> {
  const iterator = iterable[Symbol.asyncIterator]()
  try {
    for (;;) {
      const result = await nextWithAbort(iterator, signal)
      if (result.done) return
      yield result.value
    }
  } finally {
    try {
      await iterator.return?.(undefined)
    } catch {
    }
  }
}
export function safeJsonParse<T = unknown>(text: string): T | null {
  if (!text) return null
  try {
    return JSON.parse(text) as T
  } catch {
    return null
  }
}
interface JsonLiteralRepair {
  text: string
  escapes: number
  controls: number
}
const JSON_ESCAPABLE = '"\\/bfnrt'
function repairJsonStringLiterals(text: string): JsonLiteralRepair {
  let out = ''
  let escapes = 0
  let controls = 0
  let inString = false
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i]
    if (!inString) {
      out += ch
      if (ch === '"') inString = true
      continue
    }
    if (ch === '\\') {
      const next = text[i + 1]
      if (next === 'u') {
        const hex = text.slice(i + 2, i + 6)
        if (/^[0-9a-fA-F]{4}$/.test(hex)) {
          out += `\\u${hex}`
          i += 5
          continue
        }
      } else if (next && JSON_ESCAPABLE.includes(next)) {
        out += `\\${next}`
        i += 1
        continue
      }
      out += '\\\\'
      escapes += 1
      continue
    }
    if (ch === '"') {
      inString = false
      out += ch
      continue
    }
    if (ch.charCodeAt(0) < 0x20) {
      const code = ch.charCodeAt(0)
      out +=
        code === 0x0a ? '\\n' : code === 0x0d ? '\\r' : code === 0x09 ? '\\t' : `\\u${code.toString(16).padStart(4, '0')}`
      controls += 1
      continue
    }
    out += ch
  }
  return { text: out, escapes, controls }
}
function sliceBalancedObject(text: string, start: number): string | null {
  let depth = 0
  let inString = false
  for (let i = start; i < text.length; i += 1) {
    const ch = text[i]
    if (inString) {
      if (ch === '\\') i += 1
      else if (ch === '"') inString = false
      continue
    }
    if (ch === '"') inString = true
    else if (ch === '{') depth += 1
    else if (ch === '}') {
      depth -= 1
      if (depth === 0) return text.slice(start, i + 1)
    }
  }
  return null
}
export interface ToolArgsIssue {
  error: string
  sample?: string
}
export interface ToolArgsParseResult {
  input: Record<string, unknown> | null
  issue?: ToolArgsIssue
}
function parseObjectStrict(text: string): Record<string, unknown> | null {
  const parsed = safeJsonParse<unknown>(text)
  return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : null
}
function jsonErrorOf(text: string): string {
  try {
    JSON.parse(text)
    return ''
  } catch (err) {
    return errorMessage(err)
  }
}
function sampleAround(text: string, at: number): string | undefined {
  const flat = text.replace(/\s+/g, ' ')
  if (!flat) return undefined
  if (at < 0) return flat.length > 160 ? `${flat.slice(0, 160)}…` : flat
  const from = Math.max(0, at - 60)
  const to = Math.min(flat.length, at + 60)
  return `${from > 0 ? '…' : ''}${flat.slice(from, to)}${to < flat.length ? '…' : ''}`
}
const TRUNCATED_ERROR = /Unexpected end|Unterminated|end of JSON input/i
const BAD_ESCAPE_ERROR = /Bad escaped character/i
const BAD_CONTROL_ERROR = /Bad control character/i
const TRAILING_ERROR = /Unexpected non-whitespace character/i
const STRUCTURE_ERROR = /Expected ','|Expected property name|Expected ':'|Expected double-quoted|Unexpected token/i
function diagnoseToolArgs(text: string, message: string): ToolArgsIssue {
  const atMatch = /position (\d+)/.exec(message)
  const sample = sampleAround(text, atMatch ? Number(atMatch[1]) : -1)
  const build = (error: string): ToolArgsIssue => (sample ? { error, sample } : { error })
  if (TRUNCATED_ERROR.test(message)) {
    return build('参数 JSON 在结尾被截断（缺少结尾的引号、括号或花括号），模型输出在这里中断了')
  }
  if (BAD_CONTROL_ERROR.test(message)) {
    return build('参数 JSON 的字符串里有真实换行或制表符，必须写成转义序列，不能直接换行')
  }
  if (BAD_ESCAPE_ERROR.test(message)) {
    return build('参数 JSON 里有不合法的反斜杠转义（Windows 路径只写了一个反斜杠，或命令里的 \\|、\\K 这类正则转义），每个反斜杠都要写成两个')
  }
  if (TRAILING_ERROR.test(message)) {
    return build('同一次输出里带了多段 JSON 或 JSON 之外的文字，只能输出一个参数对象')
  }
  if (STRUCTURE_ERROR.test(message)) {
    return build('参数 JSON 结构不完整（引号、逗号或括号没有配对）')
  }
  return build(`参数不是合法的 JSON 对象（${message || '无法解析'}）`)
}
export function parseToolArgsDetailed(raw: string): ToolArgsParseResult {
  if (!raw || !raw.trim()) return { input: {} }
  const trimmed = raw.trim()
  const candidates: string[] = []
  const push = (value: string | null | undefined): void => {
    const text = value?.trim()
    if (text && !candidates.includes(text)) candidates.push(text)
  }
  push(trimmed)
  const fence = /```(?:json)?\s*([\s\S]*?)```/.exec(trimmed)
  push(fence?.[1])
  const start = trimmed.indexOf('{')
  const shape = start >= 0 ? sliceBalancedObject(trimmed, start) : null
  push(shape)
  if (start >= 0) {
    const end = trimmed.lastIndexOf('}')
    if (end > start) push(trimmed.slice(start, end + 1))
    push(trimmed.slice(start))
  }
  const attempts: string[] = []
  for (const candidate of candidates) {
    const literal = repairJsonStringLiterals(candidate)
    const noComma = candidate.replace(/,\s*([}\]])/g, '$1')
    attempts.push(candidate, noComma, literal.text, literal.text.replace(/,\s*([}\]])/g, '$1'))
  }
  for (const attempt of attempts) {
    const parsed = parseObjectStrict(attempt)
    if (parsed) return { input: parsed }
  }
  return { input: null, issue: diagnoseToolArgs(shape ?? trimmed, jsonErrorOf(shape ?? trimmed)) }
}
export function truncateText(text: string, maxChars: number, note = '输出已截断'): string {
  if (text.length <= maxChars) return text
  return `${text.slice(0, maxChars)}\n…（${note}，共 ${text.length} 字符，仅显示前 ${maxChars} 字符）`
}
export function formatDuration(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) return '未知'
  if (ms < 1000) return `${Math.round(ms)} 毫秒`
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)} 秒`
  const minutes = Math.floor(ms / 60_000)
  const seconds = Math.round((ms % 60_000) / 1000)
  return `${minutes} 分 ${seconds} 秒`
}
export { formatBytes } from '../shared/types'
export function errorMessage(err: unknown): string {
  if (err instanceof Error) return err.message
  if (typeof err === 'string') return err
  try {
    return JSON.stringify(err)
  } catch {
    return String(err)
  }
}
export function clampInt(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min
  return Math.min(max, Math.max(min, Math.trunc(value)))
}
const PS_PREFIX =
  '[Console]::OutputEncoding=[System.Text.UTF8Encoding]::new($false); ' +
  '$OutputEncoding=[Console]::OutputEncoding; $ProgressPreference="SilentlyContinue"; '
export function fallbackCommandShell(): CommandShell {
  return process.platform === 'win32'
    ? { id: 'powershell', label: 'Windows PowerShell', file: 'powershell.exe' }
    : { id: 'default', label: '默认终端', file: '/bin/sh' }
}
export function buildOneShotInvocation(
  shell: CommandShell | null | undefined,
  command: string
): { file: string; args: string[] } {
  const target = shell?.file ? shell : fallbackCommandShell()
  switch (shell?.id) {
    case 'pwsh':
    case 'powershell':
      return {
        file: target.file,
        args: [
          '-NoLogo',
          '-NoProfile',
          '-NonInteractive',
          '-ExecutionPolicy',
          'Bypass',
          '-Command',
          PS_PREFIX + command
        ]
      }
    case 'cmd':
      return { file: target.file, args: ['/d', '/s', '/c', `chcp 65001>nul & ${command}`] }
    case 'gitbash':
      return { file: target.file, args: ['-lc', command] }
    case 'wsl':
      return { file: target.file, args: ['-e', 'sh', '-lc', command] }
    default:
      return process.platform === 'win32'
        ? {
            file: target.file,
            args: [
              '-NoLogo',
              '-NoProfile',
              '-NonInteractive',
              '-ExecutionPolicy',
              'Bypass',
              '-Command',
              PS_PREFIX + command
            ]
          }
        : { file: target.file, args: ['-lc', command] }
  }
}
export function commandFailureHint(stderr: string, stdout: string, shellLabel: string): string {
  const text = `${stderr}\n${stdout}`
  if (/A positional parameter cannot be found|找不到接受实际参数|无法找到接受实际参数/i.test(text)) {
    return 'PowerShell 把参数拆错了：路径含空格时要用引号包住，或去掉多余的引号/续行符。把命令拆短，或改用 read_file/grep/list_dir 等内置工具。'
  }
  if (/ParserError|UnexpectedToken|unexpected token|unexpected EOF|Missing closing|字符串缺少终止符|意外的标记/i.test(text)) {
    return '命令里有语法或引号错误。先用一条最小命令验证，再逐步拼接；复杂脚本请用 write_file 写成 .ps1/.js 后执行，避免多层引号。'
  }
  if (/Cannot find module|MODULE_NOT_FOUND|模块.*未找到/i.test(text)) {
    return '脚本或依赖路径不对。先用 list_dir 确认脚本存在、cwd 正确；Node 脚本用工作区内相对路径（如 node scripts/x.js），缺依赖先安装。'
  }
  if (/is not recognized as the name of a cmdlet|CommandNotFoundException|不是内部或外部命令|command not found/i.test(text)) {
    return `当前终端（${shellLabel}）找不到这个命令。检查命令名与语法是否属于该终端；也可以用内置工具完成同样的事，避免依赖外部程序。`
  }
  if (/running scripts is disabled|禁止运行脚本|ExecutionPolicy/i.test(text)) {
    return 'PowerShell 执行策略阻止了脚本。改用 -Command 直接执行，或直接调用解释器（node/python）。'
  }
  if (/Access is denied|Permission denied|拒绝访问|EBUSY|being used by another process|另一个程序正在使用/i.test(text)) {
    return '文件被占用或权限不足。先关闭占用该文件的程序再重试，并确认路径在工作区内。'
  }
  return '检查命令语法、文件路径是否正确；如果是脚本报错，先读一下错误信息再修改，避免原样重试。'
}
export function shellSyntaxHint(
  shell: { id: string; label?: string; file?: string } | null | undefined
): string {
  switch (shell?.id) {
    case 'cmd':
      return '当前是命令提示符（cmd）：用 dir/type/copy 等 cmd 语法，不要用 PowerShell cmdlet。'
    case 'gitbash':
      return '当前是 Git Bash：用 POSIX/bash 语法（ls/cat/grep/&&），不要用 PowerShell cmdlet。'
    case 'wsl':
      return '当前是 WSL：命令在 Linux 中执行，用 POSIX 语法。'
    default:
      return '当前是 PowerShell：用 PowerShell 语法（Get-ChildItem 等），不要用 bash/cmd 专有语法。'
  }
}
export const BROWSER_PARTITION = 'persist:morrow-browser'
export const BROWSER_ALLOWED_PROTOCOLS = ['http:', 'https:'] as const
export const BROWSER_WEB_PREFERENCES = {
  partition: BROWSER_PARTITION,
  sandbox: true,
  contextIsolation: true,
  nodeIntegration: false,
  nodeIntegrationInWorker: false,
  nodeIntegrationInSubFrames: false,
  webviewTag: false,
  webSecurity: true,
  allowRunningInsecureContent: false,
  experimentalFeatures: false,
  safeDialogs: true,
  spellcheck: false,
  backgroundThrottling: false
} as const
export const BROWSER_LIMITS = {
  openTimeoutMs: 20_000,
  actionTimeoutMs: 10_000,
  minTimeoutMs: 500,
  maxTimeoutMs: 30_000,
  maxActionsPerRun: 40,
  maxReadChars: 20_000,
  maxTypeChars: 4_000,
  maxTargetChars: 500,
  maxUrlChars: 2_048,
  clickableSelector: 'a,button,input[type="submit"],input[type="button"],[role="button"],[role="link"]',
  loadPollMs: 200
} as const
const PAGE_KEY_MAP: Record<string, string> = {
  ENTER: 'Enter',
  RETURN: 'Enter',
  ESC: 'Escape',
  ESCAPE: 'Escape',
  TAB: 'Tab',
  SPACE: 'Space',
  BACKSPACE: 'Backspace',
  DELETE: 'Delete',
  HOME: 'Home',
  END: 'End',
  PAGEUP: 'PageUp',
  PAGEDOWN: 'PageDown',
  UP: 'ArrowUp',
  DOWN: 'ArrowDown',
  LEFT: 'ArrowLeft',
  RIGHT: 'ArrowRight',
  F1: 'F1', F2: 'F2', F3: 'F3', F4: 'F4', F5: 'F5', F6: 'F6',
  F7: 'F7', F8: 'F8', F9: 'F9', F10: 'F10', F11: 'F11', F12: 'F12'
}
export function parseBrowserKeys(raw: string): { keys: string[]; modifiers: Array<'control' | 'shift'> } | string {
  const value = String(raw ?? '').trim().toUpperCase()
  if (!value) return '按键不能为空。'
  const parts = value.split('+').map((part) => part.trim()).filter(Boolean)
  if (parts.length === 0 || parts.length > 3) return '按键格式不合法（示例：Enter、CTRL+A、SHIFT+TAB）。'
  const modifiers: Array<'control' | 'shift'> = []
  const keys: string[] = []
  for (const part of parts) {
    if (part === 'CTRL' || part === 'CONTROL') {
      modifiers.push('control')
      continue
    }
    if (part === 'SHIFT') {
      modifiers.push('shift')
      continue
    }
    if (part === 'ALT' || part === 'META' || part === 'WIN' || part === 'CMD') {
      return `不允许 ${part} 组合键：页面自动化只支持 Ctrl/Shift。`
    }
    if (keys.length > 0) return '一次只能按一个普通键（修饰键除外）。'
    const mapped = PAGE_KEY_MAP[part]
    if (mapped) {
      keys.push(mapped)
      continue
    }
    if (/^[A-Z0-9]$/.test(part)) {
      keys.push(part)
      continue
    }
    if (/^(ARROWUP|ARROWDOWN|ARROWLEFT|ARROWRIGHT)$/.test(part)) {
      keys.push(part.replace('ARROW', 'Arrow'))
      continue
    }
    return `不允许的按键「${part}」。支持 Enter/Esc/Tab/Space/Backspace/Delete/方向键/Home/End/PageUp/PageDown/F1–F12/字母/数字。`
  }
  if (keys.length === 0) return '需要包含一个普通键（例如 CTRL+A）。'
  return { keys, modifiers }
}
export interface BrowserBounds {
  x: number
  y: number
  width: number
  height: number
}
export interface BrowserTabInfo {
  id: string
  url: string
  title: string
  loading: boolean
  canGoBack: boolean
  canGoForward: boolean
  error: { code: string; message: string } | null
}
export interface BrowserActivityEntry {
  id: string
  tool: string
  title: string
  status: 'running' | 'done' | 'error'
  startedAt: number
  finishedAt?: number
  detail?: string
}
export interface BrowserActivityState {
  active: boolean
  startedAt: number | null
  actions: number
  entries: BrowserActivityEntry[]
}
export interface BrowserSnapshotElement {
  ref: string
  role: string
  name: string
  kind: 'interactive' | 'heading'
  tag: string
  x: number
  y: number
  width: number
  height: number
  value?: string
  placeholder?: string
  disabled?: boolean
  checked?: boolean
}
export interface BrowserSnapshotResult {
  url: string
  title: string
  text: string
  elements: BrowserSnapshotElement[]
  activeElement?: string
  scroll: { x: number; y: number; width: number; height: number }
  truncated: boolean
}
export interface BrowserConsoleEntry {
  level: 'debug' | 'info' | 'warning' | 'error' | 'unknown'
  text: string
  source?: string
  line?: number
  at: number
}
export interface BrowserNetworkEntry {
  method: string
  url: string
  status?: number
  resourceType?: string
  fromCache?: boolean
  error?: string
  at: number
}
export interface BrowserWaitResult {
  ok: boolean
  waitedMs: number
  url: string
  title: string
  matched?: string
}
export interface BrowserState {
  open: boolean
  visible: boolean
  url: string
  title: string
  loading: boolean
  canGoBack: boolean
  canGoForward: boolean
  error: { code: string; message: string } | null
  automationActive: boolean
  activity?: BrowserActivityState
  tabs: BrowserTabInfo[]
  activeTabId: string | null
}
export interface BrowserDownloadRequest {
  id: string
  filename: string
  url: string
  suggestedPath: string
  totalBytes: number
  createdAt: number
}
export interface BrowserScreenshotResult {
  pngBase64: string
  width: number
  height: number
  url: string
  title: string
}
export interface BrowserReadResult {
  url: string
  title: string
  text: string
  truncated: boolean
}
export interface BrowserActionResult {
  url: string
  title: string
  target?: string
  x?: number
  y?: number
  navigating?: boolean
}
export interface BrowserCallContext {
  runId: string
  timeoutMs?: number
}
export interface BrowserBridge {
  open(url: string, ctx: BrowserCallContext): Promise<BrowserState>
  click(target: string, ctx: BrowserCallContext): Promise<BrowserActionResult>
  type(target: string, text: string, ctx: BrowserCallContext & { submit?: boolean }): Promise<BrowserActionResult>
  read(ctx: BrowserCallContext & { maxChars?: number }): Promise<BrowserReadResult>
  screenshot(ctx: BrowserCallContext): Promise<BrowserScreenshotResult>
  back(ctx: BrowserCallContext): Promise<BrowserState>
  forward(ctx: BrowserCallContext): Promise<BrowserState>
  reload(ctx: BrowserCallContext): Promise<BrowserState>
  scroll(ctx: BrowserCallContext, deltaY: number): Promise<BrowserActionResult>
  snapshot(ctx: BrowserCallContext & { maxElements?: number }): Promise<BrowserSnapshotResult>
  press(keys: string, ctx: BrowserCallContext): Promise<BrowserActionResult>
  waitFor(
    input: { kind: 'selector' | 'text' | 'load' | 'idle'; value?: string; timeoutMs?: number },
    ctx: BrowserCallContext
  ): Promise<BrowserWaitResult>
  console(ctx: BrowserCallContext & { limit?: number; level?: 'error' | 'warning' | 'all' }): Promise<BrowserConsoleEntry[]>
  network(ctx: BrowserCallContext & { limit?: number; failedOnly?: boolean; contains?: string }): Promise<BrowserNetworkEntry[]>
  tabs(ctx: BrowserCallContext): Promise<BrowserState>
  newTab(url: string, ctx: BrowserCallContext): Promise<BrowserState>
  activateTab(id: string, ctx: BrowserCallContext): Promise<BrowserState>
  closeTab(id: string, ctx: BrowserCallContext): Promise<BrowserState>
  activity?(input: {
    tool: string
    title: string
    phase: 'start' | 'end'
    runId: string
    ok?: boolean
    detail?: string
  }): void
  closeAutomation(): Promise<void>
}
let bridge: BrowserBridge | null = null
export function setBrowserBridge(next: BrowserBridge | null): void {
  bridge = next
}
export function getBrowserBridge(): BrowserBridge | null {
  return bridge
}
export class BrowserUnavailableError extends Error {
  constructor() {
    super('浏览器自动化不可用：主进程尚未初始化浏览器服务。')
    this.name = 'BrowserUnavailableError'
  }
}
export interface BrowserUrlCheck {
  allowed: boolean
  url?: string
  reason?: string
}
export function checkBrowserUrl(raw: string): BrowserUrlCheck {
  const trimmed = typeof raw === 'string' ? raw.trim() : ''
  if (!trimmed) return { allowed: false, reason: '网址不能为空。' }
  if (trimmed.length > BROWSER_LIMITS.maxUrlChars) {
    return { allowed: false, reason: `网址过长（上限 ${BROWSER_LIMITS.maxUrlChars} 字符）。` }
  }
  if (/[\u0000-\u001f\u007f]/.test(trimmed)) {
    return { allowed: false, reason: '网址包含不可见控制字符，已拒绝。' }
  }
  let parsed: URL
  try {
    parsed = new URL(trimmed)
  } catch {
    return { allowed: false, reason: '网址格式无效。请输入完整地址，例如 https://example.com。' }
  }
  const protocol = parsed.protocol.toLowerCase()
  if (!(BROWSER_ALLOWED_PROTOCOLS as readonly string[]).includes(protocol)) {
    return {
      allowed: false,
      reason: `只允许 http / https 网址（当前为 ${protocol}）。浏览器不允许打开本地文件、javascript: 或 data: 页面。`
    }
  }
  if (!parsed.hostname) return { allowed: false, reason: '网址缺少主机名。' }
  if (parsed.username || parsed.password) {
    return { allowed: false, reason: '网址包含账号密码，出于安全考虑已拒绝。' }
  }
  return { allowed: true, url: parsed.toString() }
}
export function normalizeBrowserAddress(raw: string): BrowserUrlCheck {
  const trimmed = typeof raw === 'string' ? raw.trim() : ''
  if (!trimmed) return { allowed: false, reason: '网址不能为空。' }
  if (/^(?:https?|file|javascript|data|blob|about|chrome|ftp|mailto|tel|vbscript):/i.test(trimmed) || trimmed.includes('://')) {
    return checkBrowserUrl(trimmed)
  }
  const local = /^(localhost|127\.0\.0\.1|\[::1\])(?::\d+)?(?:[/?#]|$)/i.test(trimmed)
  return checkBrowserUrl(`${local ? 'http://' : 'https://'}${trimmed}`)
}
export function isBrowserNavigationAllowed(rawUrl: string): boolean {
  if (/[\u0000-\u001f\u007f]/.test(rawUrl)) return false
  try {
    const parsed = new URL(rawUrl)
    const protocol = parsed.protocol.toLowerCase()
    if (!(BROWSER_ALLOWED_PROTOCOLS as readonly string[]).includes(protocol)) return false
    if (!parsed.hostname) return false
    if (parsed.username || parsed.password) return false
    return true
  } catch {
    return false
  }
}
export function isPrivateOrLoopbackHost(hostname: string): boolean {
  const host = hostname.trim().toLowerCase().replace(/^\[|\]$/g, '')
  if (!host) return true
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local')) return true
  if (host === '0.0.0.0' || host === '::' || host === '::1') return true
  const ipv4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host)
  if (ipv4) {
    const [a, b] = [Number(ipv4[1]), Number(ipv4[2])]
    if (a === 10 || a === 127) return true
    if (a === 169 && b === 254) return true
    if (a === 172 && b >= 16 && b <= 31) return true
    if (a === 192 && b === 168) return true
    if (a === 100 && b >= 64 && b <= 127) return true
    return false
  }
  if (/^(?:fc|fd|fe8|fe9|fea|feb)/i.test(host)) return true
  return false
}
export function sanitizeBrowserBounds(raw: unknown): BrowserBounds | null {
  if (!raw || typeof raw !== 'object') return null
  const source = raw as Record<string, unknown>
  const values = ['x', 'y', 'width', 'height'].map((key) => Number(source[key]))
  if (values.some((value) => !Number.isFinite(value))) return null
  const [x, y, width, height] = values.map((value) => Math.round(value))
  if (width <= 0 || height <= 0) return null
  if (width > 10_000 || height > 10_000) return null
  return { x, y, width, height }
}
export function validateBrowserTarget(raw: unknown): { ok: true; target: string } | { ok: false; reason: string } {
  const target = typeof raw === 'string' ? raw.trim() : ''
  if (!target) return { ok: false, reason: 'target 不能为空：请提供 CSS selector 或元素可见文本。' }
  if (target.length > BROWSER_LIMITS.maxTargetChars) {
    return { ok: false, reason: `target 过长（上限 ${BROWSER_LIMITS.maxTargetChars} 字符）。` }
  }
  if (/[\u0000-\u001f\u007f]/.test(target)) return { ok: false, reason: 'target 包含控制字符，已拒绝。' }
  return { ok: true, target }
}
export function writeFileAtomic(
  path: string,
  content: string | Buffer,
  options: { mode?: number; attempts?: number } = {}
): void {
  const { mode = 0o600, attempts = 4 } = options
  const dir = dirname(path)
  mkdirSync(dir, { recursive: true })
  const tmp = `${path}.${process.pid}.tmp`
  const cleanup = (): void => {
    try {
      rmSync(tmp, { force: true })
    } catch {
    }
  }
  try {
    writeFileSync(tmp, content, { mode })
  } catch (err) {
    cleanup()
    throw err
  }
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    try {
      renameSync(tmp, path)
      return
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code
      if (code !== 'EPERM' && code !== 'EBUSY' && code !== 'EACCES') {
        cleanup()
        throw err
      }
      if (attempt === attempts - 1) {
        try {
          writeFileSync(path, content, { mode })
          cleanup()
          return
        } catch (writeErr) {
          cleanup()
          throw writeErr
        }
      }
      sleepSync(20 * (attempt + 1))
    }
  }
}
function sleepSync(ms: number): void {
  const shared = new SharedArrayBuffer(4)
  const view = new Int32Array(shared)
  Atomics.wait(view, 0, 0, ms)
}
