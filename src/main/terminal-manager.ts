import { spawn, spawnSync, type ChildProcessWithoutNullStreams } from 'node:child_process'
import {
  copyFileSync,
  existsSync,
  linkSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync
} from 'node:fs'
import { createHash, randomBytes } from 'node:crypto'
import { homedir, tmpdir } from 'node:os'
import { basename, delimiter, dirname, join, parse } from 'node:path'
import { StringDecoder } from 'node:string_decoder'
import * as nodePty from 'node-pty'
import type {
  TerminalEventPayload,
  TerminalProcessInfo,
  TerminalProcessKind,
  TerminalShellProfile
} from '../shared/types'
import type { CommandShell } from '../core/types'
import { buildOneShotInvocation } from '../core/util'
import { sanitizeEnv } from '../core/tool-media'
import { sendFeatureEvent } from './feature-ipc'
const MAX_LOG_CHARS = 400 * 1024
const MAX_RAW_CHARS = 600 * 1024
const MAX_READ_CHARS = 40_000
const KILL_GRACE_MS = 2_000
const MAX_PROCESSES = 16
const MAX_EXITED_RECORDS = 40
const AUTO_CLOSED_TASK_TTL_MS = 10 * 60_000
const DEFAULT_COLS = 120
const DEFAULT_ROWS = 30
const ANSI_PATTERN = /\u001b\[[0-?]*[ -/]*[@-~]/g
interface ShellSpec {
  id: string
  label: string
  detail: string
  file: string
  args: string[]
  isDefault: boolean
  disabled?: boolean
}
interface WslStatus {
  installed: boolean
  distros: string[]
}
interface BaseRecord {
  info: TerminalProcessInfo
  logs: string
  rawLogs: string
  onExit?: (code: number | null) => void
  waiters?: Set<() => void>
  hidden?: boolean
  hiddenAt?: number
}
interface ShellRecord extends BaseRecord {
  kind: 'shell'
  pty: nodePty.IPty
  spec: ShellSpec
  cols: number
  rows: number
  hadInput?: boolean
  retried?: boolean
  fallbackTried?: boolean
  stopping?: boolean
}
interface TaskRecord extends BaseRecord {
  kind: 'task'
  child: ChildProcessWithoutNullStreams
}
type ManagedRecord = ShellRecord | TaskRecord
function emit(payload: TerminalEventPayload): void {
  sendFeatureEvent('feature:terminal:event', payload)
}
function infoCopy(info: TerminalProcessInfo): TerminalProcessInfo {
  return { ...info }
}
function wakeWaiters(record: ManagedRecord): void {
  if (!record.waiters || record.waiters.size === 0) return
  for (const wake of [...record.waiters]) wake()
}
function shortTitle(text: string, max = 36): string {
  const clean = text.replace(/\s+/g, ' ').trim()
  return clean.length > max ? `${clean.slice(0, max)}…` : clean
}
function isDirectory(path: string): boolean {
  try {
    return statSync(path).isDirectory()
  } catch {
    return false
  }
}
function safeShellCwd(cwd: string): string {
  if (isDirectory(cwd)) return cwd
  const home = homedir()
  if (isDirectory(home)) return home
  return process.cwd()
}
function stripTerminalMarkup(text: string): string {
  return text
    .replace(ANSI_PATTERN, '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
}
function appendCapped(current: string, text: string, max: number): string {
  const next = current + text
  return next.length > max ? next.slice(-max) : next
}
function commandExists(file: string): boolean {
  if (file.includes('\\') || file.includes('/')) return existsSync(file)
  const hasExtension = /\.[A-Za-z0-9]+$/.test(file)
  const extensions =
    process.platform === 'win32' && !hasExtension
      ? (process.env.PATHEXT ?? '.EXE;.CMD;.BAT;.COM').split(';').filter(Boolean)
      : ['']
  const separator = process.platform === 'win32' ? '\\' : '/'
  for (const dir of (process.env.PATH ?? '').split(delimiter)) {
    if (!dir) continue
    for (const extension of extensions) {
      const joined = `${dir}${dir.endsWith('\\') || dir.endsWith('/') ? '' : separator}${file}${extension}`
      if (existsSync(joined)) return true
    }
  }
  return false
}
function firstExisting(paths: string[]): string | null {
  return paths.find((path) => existsSync(path)) ?? null
}
function probeWsl(): WslStatus {
  const exe = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'wsl.exe')
  if (!existsSync(exe)) return { installed: false, distros: [] }
  try {
    const result = spawnSync(exe, ['-l', '-q'], {
      windowsHide: true,
      timeout: 8_000,
      encoding: 'buffer'
    })
    if (result.error) return { installed: true, distros: [] }
    const raw = Buffer.isBuffer(result.stdout) ? result.stdout : Buffer.from(result.stdout ?? '')
    const text = (raw.includes(0) ? raw.toString('utf16le') : raw.toString('utf8')).replace(/\u0000/g, '')
    const distros = text
      .split(/\r?\n/)
      .map((line) => line.replace(/^\uFEFF/, '').trim())
      .filter((line) => line && !/未安装|no installed|not installed|适用于 Linux|wsl --install|https?:\/\//i.test(line))
    return { installed: true, distros }
  } catch {
    return { installed: true, distros: [] }
  }
}
function windowsSpecs(): ShellSpec[] {
  const pwsh = firstExisting([
    'C:\\Program Files\\PowerShell\\7\\pwsh.exe',
    'C:\\Program Files (x86)\\PowerShell\\7\\pwsh.exe'
  ]) ?? (commandExists('pwsh') ? 'pwsh.exe' : null)
  const gitBash = firstExisting([
    'C:\\Program Files\\Git\\bin\\bash.exe',
    'C:\\Program Files (x86)\\Git\\bin\\bash.exe',
    `${process.env.LOCALAPPDATA ?? ''}\\Programs\\Git\\bin\\bash.exe`
  ])
  const specs: ShellSpec[] = []
  if (gitBash) {
    specs.push({
      id: 'gitbash',
      label: 'Git Bash',
      detail: 'Git 附带的 Bash（推荐）',
      file: gitBash,
      args: ['--login', '-i'],
      isDefault: false
    })
  }
  if (pwsh) {
    specs.push({
      id: 'pwsh',
      label: 'PowerShell 7',
      detail: '新版 PowerShell',
      file: pwsh,
      args: ['-NoLogo'],
      isDefault: false
    })
  }
  const wsl = probeWsl()
  if (wsl.installed) {
    specs.push({
      id: 'wsl',
      label: 'WSL',
      detail: wsl.distros.length
        ? `Windows 子系统 · ${wsl.distros[0]}${wsl.distros.length > 1 ? ` 等 ${wsl.distros.length} 个发行版` : ''}`
        : '未安装 Linux 发行版，先在 PowerShell 运行 wsl --install',
      file: 'wsl.exe',
      args: [],
      isDefault: false,
      disabled: wsl.distros.length === 0
    })
  }
  const preferred =
    specs.find((spec) => spec.id === 'gitbash') ??
    specs.find((spec) => spec.id === 'pwsh') ??
    specs.find((spec) => !spec.disabled)
  if (preferred) preferred.isDefault = true
  return specs
}
function posixSpecs(): ShellSpec[] {
  const fallbackFile = '/bin/bash'
  const login = process.env.SHELL && existsSync(process.env.SHELL) ? process.env.SHELL : fallbackFile
  const specs: ShellSpec[] = [
    {
      id: 'default',
      label: '默认终端',
      detail: basename(login),
      file: login,
      args: ['-l'],
      isDefault: true
    }
  ]
  for (const file of ['/bin/bash', '/bin/zsh', '/usr/bin/fish']) {
    if (file === login || !existsSync(file)) continue
    const name = basename(file)
    specs.push({
      id: name,
      label: name === 'bash' ? 'Bash' : name === 'zsh' ? 'Zsh' : 'Fish',
      detail: file,
      file,
      args: name === 'fish' ? ['-l'] : ['-l'],
      isDefault: false
    })
  }
  return specs
}
const MSYS_SHARED_MEMORY_FAILURE = /(?:msys-2\.0|NtCreateDirectoryObject)[\s\S]*0xC0000022/i
function gitInstallRoot(bashFile: string): string | null {
  const binDir = dirname(bashFile)
  const root = basename(dirname(binDir)).toLowerCase() === 'usr' ? dirname(dirname(binDir)) : dirname(binDir)
  return existsSync(join(root, 'usr', 'bin', 'msys-2.0.dll')) ? root : null
}
function shadowBaseFor(sourceRoot: string): string | null {
  const sourceVolume = parse(sourceRoot).root.toLowerCase()
  const candidates = [
    join(process.env.LOCALAPPDATA ?? '', 'Morrow'),
    process.env.MORROW_DATA_DIR,
    join(tmpdir(), 'Morrow')
  ]
  for (const base of candidates) {
    if (!base) continue
    if (parse(base).root.toLowerCase() === sourceVolume) return base
  }
  return null
}
function mirrorShadowDirectory(
  source: string,
  target: string,
  isRoot: boolean,
  state: { copy: boolean; failures: string[] }
): void {
  mkdirSync(target, { recursive: true })
  for (const entry of readdirSync(source, { withFileTypes: true })) {
    if (isRoot && (entry.name === 'dev' || entry.name === 'proc' || entry.name === 'tmp')) continue
    const from = join(source, entry.name)
    const to = join(target, entry.name)
    if (entry.isDirectory()) {
      mirrorShadowDirectory(from, to, false, state)
    } else if (entry.isFile()) {
      if (!state.copy) {
        try {
          linkSync(from, to)
          continue
        } catch {
          state.copy = true
        }
      }
      try {
        copyFileSync(from, to)
      } catch (err) {
        state.failures.push(`${to}: ${String(err)}`)
      }
    }
  }
}
function prepareShadowGitBash(sourceRoot: string): string | null {
  if (process.platform !== 'win32') return null
  const base = shadowBaseFor(sourceRoot)
  if (!base) return null
  const name = `git-bash-${createHash('sha1').update(sourceRoot.toLowerCase()).digest('hex').slice(0, 10)}`
  const shadowRoot = join(base, 'terminal-runtime', name)
  const shadowBash = join(shadowRoot, 'usr', 'bin', 'bash.exe')
  const realBash = join(sourceRoot, 'usr', 'bin', 'bash.exe')
  const realGit = join(sourceRoot, 'mingw64', 'bin', 'git.exe')
  const markerPath = join(shadowRoot, '.morrow-shadow.json')
  const errorLog = join(base, 'terminal-runtime', `${name}.error.log`)
  try {
    const bashStat = statSync(realBash)
    const gitStat = statSync(realGit)
    if (
      existsSync(shadowBash) &&
      existsSync(join(shadowRoot, 'usr', 'bin', 'msys-2.0.dll')) &&
      existsSync(join(shadowRoot, 'mingw64', 'bin', 'git.exe')) &&
      existsSync(markerPath)
    ) {
      const marker = JSON.parse(readFileSync(markerPath, 'utf8')) as {
        root?: string
        bashMtimeMs?: number
        bashSize?: number
        gitMtimeMs?: number
        gitSize?: number
      }
      if (
        marker.root === sourceRoot &&
        marker.bashMtimeMs === bashStat.mtimeMs &&
        marker.bashSize === bashStat.size &&
        marker.gitMtimeMs === gitStat.mtimeMs &&
        marker.gitSize === gitStat.size
      ) {
        return shadowBash
      }
    }
    rmSync(shadowRoot, { recursive: true, force: true })
    const state = { copy: process.env.MORROW_TERMINAL_SHADOW_COPY === '1', failures: [] as string[] }
    mirrorShadowDirectory(sourceRoot, shadowRoot, true, state)
    if (
      !existsSync(shadowBash) ||
      !existsSync(join(shadowRoot, 'usr', 'bin', 'msys-2.0.dll')) ||
      !existsSync(join(shadowRoot, 'mingw64', 'bin', 'git.exe'))
    ) {
      throw new Error(`shadow runtime incomplete${state.failures.length ? `\n${state.failures.slice(0, 5).join('\n')}` : ''}`)
    }
    writeFileSync(
      markerPath,
      JSON.stringify({
        root: sourceRoot,
        bashMtimeMs: bashStat.mtimeMs,
        bashSize: bashStat.size,
        gitMtimeMs: gitStat.mtimeMs,
        gitSize: gitStat.size,
        createdAt: Date.now()
      }),
      'utf8'
    )
    try {
      rmSync(errorLog, { force: true })
    } catch {
    }
    return shadowBash
  } catch (err) {
    try {
      mkdirSync(join(base, 'terminal-runtime'), { recursive: true })
      writeFileSync(errorLog, `${String(err)}\n${(err as Error)?.stack ?? ''}`, 'utf8')
    } catch {
    }
    try {
      rmSync(shadowRoot, { recursive: true, force: true })
    } catch {
    }
    return null
  }
}
export class TerminalManager {
  private records = new Map<string, ManagedRecord>()
  private counter = 0
  private disposed = false
  private shellCounters = new Map<string, number>()
  private shellCache: ShellSpec[] | null = null
  private gitBashResolved: ShellSpec | null | undefined
  private specs(): ShellSpec[] {
    if (!this.shellCache) {
      try {
        this.shellCache = process.platform === 'win32' ? windowsSpecs() : posixSpecs()
      } catch {
        this.shellCache = []
      }
    }
    return this.shellCache
  }
  profiles(): TerminalShellProfile[] {
    return this.specs().map((spec) => ({
      id: spec.id,
      label: spec.label,
      detail: spec.detail,
      ...(spec.isDefault ? { isDefault: true } : {}),
      ...(spec.disabled ? { disabled: true } : {})
    }))
  }
  wslStatus(): WslStatus {
    return probeWsl()
  }
  refreshProfiles(): void {
    this.shellCache = null
    this.gitBashResolved = undefined
  }
  defaultShellId(): string {
    return (this.specs().find((spec) => spec.isDefault) ?? this.specs()[0]).id
  }
  commandShell(shellId?: string): CommandShell {
    const spec = this.resolveSpec(shellId)
    return { id: spec.id, label: spec.label, file: spec.file }
  }
  private probeShell(spec: ShellSpec): { ok: boolean; logs: string } {
    try {
      const args = ['-c', 'exit 0']
      const result = spawnSync(spec.file, args, {
        timeout: 5_000,
        windowsHide: true,
        env: this.envForShell(),
        encoding: 'utf8'
      })
      return { ok: result.status === 0, logs: `${result.stdout ?? ''}${result.stderr ?? ''}` }
    } catch (err) {
      return { ok: false, logs: String(err) }
    }
  }
  private workingGitBash(spec: ShellSpec): ShellSpec {
    if (this.gitBashResolved !== undefined) return this.gitBashResolved ?? spec
    const probe = this.probeShell(spec)
    if (probe.ok) {
      this.gitBashResolved = spec
      return spec
    }
    if (!MSYS_SHARED_MEMORY_FAILURE.test(probe.logs)) {
      this.gitBashResolved = null
      return spec
    }
    const root = gitInstallRoot(spec.file)
    const shadowFile = root ? prepareShadowGitBash(root) : null
    if (shadowFile) {
      const shadow: ShellSpec = { ...spec, file: shadowFile }
      if (this.probeShell(shadow).ok) {
        this.gitBashResolved = shadow
        const cached = this.shellCache?.find((item) => item.id === 'gitbash')
        if (cached) cached.file = shadowFile
        return shadow
      }
    }
    this.gitBashResolved = null
    return spec
  }
  private resolveSpec(shellId?: string): ShellSpec {
    const specs = this.specs()
    let resolved: ShellSpec
    if (shellId) {
      const requested = specs.find((spec) => spec.id === shellId)
      if (requested && !requested.disabled) resolved = requested
    }
    resolved ??= specs.find((spec) => spec.isDefault) ?? specs[0]
    if (resolved.id === 'gitbash') return this.workingGitBash(resolved)
    return resolved
  }
  list(): TerminalProcessInfo[] {
    return [...this.records.values()]
      .filter((record) => !record.hidden)
      .map((record) => infoCopy(record.info))
      .sort((a, b) => a.createdAt - b.createdAt)
  }
  private runningCount(): number {
    let count = 0
    for (const record of this.records.values()) {
      if (record.info.status === 'running') count += 1
    }
    return count
  }
  private ensureSlot(): void {
    if (this.runningCount() < MAX_PROCESSES) return
    const exited = [...this.records.entries()]
      .filter(([, record]) => record.info.status !== 'running')
      .sort((a, b) => a[1].info.createdAt - b[1].info.createdAt)
    for (const [id] of exited) {
      this.records.delete(id)
      emit({ type: 'removed', id })
    }
    if (this.runningCount() >= MAX_PROCESSES) {
      throw new Error(
        `同时最多运行 ${MAX_PROCESSES} 个终端/后台任务，请先用 terminal(action=stop) 结束一些进程。`
      )
    }
  }
  private autoCloseFinishedTask(record: TaskRecord): void {
    if (record.info.status === 'running' || record.hidden) return
    record.hidden = true
    record.hiddenAt = Date.now()
    emit({ type: 'removed', id: record.info.id, autoClosed: true })
  }
  private trimExited(): void {
    const now = Date.now()
    const exited = [...this.records.entries()]
      .filter(([, record]) => record.info.status !== 'running')
      .sort((a, b) => a[1].info.createdAt - b[1].info.createdAt)
    for (const [id, record] of exited) {
      if (record.hidden && record.hiddenAt && now - record.hiddenAt > AUTO_CLOSED_TASK_TTL_MS) {
        this.records.delete(id)
      }
    }
    const remaining = exited.filter(([id]) => this.records.has(id))
    const excess = remaining.length - MAX_EXITED_RECORDS
    if (excess <= 0) return
    for (const [id] of remaining.slice(0, excess)) {
      this.records.delete(id)
      emit({ type: 'removed', id })
    }
  }
  get(id: string): TerminalProcessInfo | null {
    const record = this.records.get(id)
    return record ? infoCopy(record.info) : null
  }
  private nextId(kind: TerminalProcessKind): string {
    this.counter += 1
    return `${kind}_${Date.now().toString(36)}_${this.counter}_${randomBytes(2).toString('hex')}`
  }
  private envForShell(): Record<string, string> {
    const env: Record<string, string> = {}
    for (const [key, value] of Object.entries(sanitizeEnv(process.env))) {
      if (typeof value === 'string') env[key] = value
    }
    delete env.ELECTRON_RUN_AS_NODE
    const home = homedir()
    env.HOME = env.HOME || home
    env.USERPROFILE = env.USERPROFILE || home
    env.TERM = 'xterm-256color'
    env.COLORTERM = 'truecolor'
    env.MORROW_TERMINAL = '1'
    env.LANG = env.LANG || 'C.UTF-8'
    return env
  }
  private ptyArgs(spec: ShellSpec): string[] {    if (spec.id !== 'pwsh') return spec.args
    const base = process.env.MORROW_DATA_DIR || tmpdir()
    const historyFile = join(base, 'terminal-history', `${spec.id}.txt`)
    try {
      mkdirSync(join(base, 'terminal-history'), { recursive: true })
    } catch {
      return spec.args
    }
    const escaped = historyFile.replace(/'/g, "''")
    const utf8Setup = [
      'try { [Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false) } catch { }',
      'try { [Console]::InputEncoding = [System.Text.UTF8Encoding]::new($false) } catch { }',
      'try { $OutputEncoding = [Console]::OutputEncoding } catch { }'
    ].join('; ')
    return [
      ...spec.args,
      '-NoExit',
      '-Command',
      `${utf8Setup}; try { Set-PSReadLineOption -HistorySavePath '${escaped}' } catch { }`
    ]
  }
  private spawnPty(spec: ShellSpec, cwd: string, cols = DEFAULT_COLS, rows = DEFAULT_ROWS): nodePty.IPty {
    return nodePty.spawn(spec.file, this.ptyArgs(spec), {
      name: 'xterm-256color',
      cols,
      rows,
      cwd,
      env: this.envForShell(),
      ...(process.platform === 'win32' ? { useConpty: true } : {})
    })
  }
  private attachShell(record: ShellRecord): void {
    const { pty, info } = record
    let ended = false
    const isCurrent = (): boolean =>
      !this.disposed && this.records.get(info.id) === record && record.pty === pty
    pty.onData((chunk) => {
      if (!isCurrent()) return
      record.rawLogs = appendCapped(record.rawLogs, chunk, MAX_RAW_CHARS)
      record.logs = appendCapped(record.logs, stripTerminalMarkup(chunk), MAX_LOG_CHARS)
      if (!chunk) return
      wakeWaiters(record)
      emit({ type: 'data', id: info.id, chunk, stream: 'stdout', pty: true })
    })
    pty.onExit(({ exitCode }) => {
      if (ended || !isCurrent()) return
      if (!record.hadInput && !record.stopping && exitCode !== 0 && Date.now() - info.createdAt < 2_500) {
        if (this.recoverShell(record)) return
      }
      ended = true
      info.status = 'exited'
      info.exitCode = exitCode
      wakeWaiters(record)
      emit({ type: 'state', id: info.id, info: infoCopy(info) })
      record.onExit?.(exitCode)
      this.trimExited()
    })
  }
  private compatArgs(spec: ShellSpec): string[] | null {
    if (spec.id === 'gitbash') return ['-i']
    if (spec.id === 'pwsh') return ['-NoLogo', '-NoExit']
    return null
  }
  private recoverShell(record: ShellRecord): boolean {
    if (record.spec.id === 'gitbash' && MSYS_SHARED_MEMORY_FAILURE.test(record.logs)) {
      this.gitBashResolved = undefined
      const source = this.specs().find((spec) => spec.id === 'gitbash')
      if (source) {
        const working = this.workingGitBash(source)
        if (working.file !== record.spec.file && this.relaunchShell(record, working, '独立 Git Bash 运行环境')) {
          return true
        }
      }
    }
    if (!record.retried) {
      record.retried = true
      const compat = this.compatArgs(record.spec)
      if (compat && this.relaunchShell(record, { ...record.spec, args: compat }, '兼容模式（不加载登录脚本）')) {
        return true
      }
    }
    if (!record.fallbackTried) {
      record.fallbackTried = true
      const fallback = this.fallbackSpec(record.spec)
      if (fallback && this.relaunchShell(record, fallback, `${fallback.label} 兼容模式`)) {
        return true
      }
    }
    return false
  }
  private relaunchShell(record: ShellRecord, spec: ShellSpec, note: string): boolean {
    try {
      const next = this.spawnPty(spec, record.info.cwd, record.cols, record.rows)
      const sameShell = spec.id === record.spec.id
      record.pty = next
      record.spec = spec
      record.hadInput = false
      record.stopping = false
      const count = (this.shellCounters.get(spec.id) ?? 0) + 1
      this.shellCounters.set(spec.id, count)
      const { info } = record
      info.shellId = spec.id
      info.shellLabel = spec.label
      info.title = `${spec.label} ${count}`
      info.pid = next.pid
      info.status = 'running'
      info.createdAt = Date.now()
      delete info.exitCode
      const message = `\r\n\x1b[38;5;179m[${sameShell ? 'Shell 启动后立即退出，已用' : '当前环境无法启动原终端，已切换到'}${note}]\x1b[0m\r\n`
      record.rawLogs = appendCapped(record.rawLogs, message, MAX_RAW_CHARS)
      record.logs = appendCapped(record.logs, stripTerminalMarkup(message), MAX_LOG_CHARS)
      emit({ type: 'data', id: info.id, chunk: message, stream: 'stdout', pty: true })
      this.attachShell(record)
      emit({ type: 'state', id: info.id, info: infoCopy(info) })
      return true
    } catch {
      return false
    }
  }
  private fallbackSpec(failed: ShellSpec): ShellSpec | null {
    const order = failed.id === 'gitbash' ? ['pwsh'] : ['gitbash']
    for (const id of order) {
      const spec = this.specs().find((candidate) => candidate.id === id && !candidate.disabled)
      if (spec) return spec
    }
    return null
  }
  private attachChild(record: TaskRecord): void {
    const { child, info } = record
    const stdout = new StringDecoder('utf8')
    const stderr = new StringDecoder('utf8')
    let ended = false
    const isCurrent = (): boolean =>
      !this.disposed && this.records.get(info.id) === record && record.child === child
    const append = (text: string, stream: 'stdout' | 'stderr'): void => {
      if (!isCurrent()) return
      const clean = stripTerminalMarkup(text)
      if (!clean) return
      record.logs = appendCapped(record.logs, clean, MAX_LOG_CHARS)
      record.rawLogs = record.logs
      wakeWaiters(record)
      emit({ type: 'data', id: info.id, chunk: clean, stream, pty: false })
    }
    const markEnded = (code: number | null): void => {
      if (ended || !isCurrent()) return
      ended = true
      info.status = 'exited'
      info.exitCode = code ?? undefined
      wakeWaiters(record)
      emit({ type: 'state', id: info.id, info: infoCopy(info) })
      record.onExit?.(code)
      this.autoCloseFinishedTask(record)
      this.trimExited()
    }
    child.stdout.on('data', (chunk: Buffer) => append(stdout.write(chunk), 'stdout'))
    child.stderr.on('data', (chunk: Buffer) => append(stderr.write(chunk), 'stderr'))
    child.on('error', (err) => {
      append(`\n[进程错误] ${err.message}\n`, 'stderr')
      markEnded(null)
    })
    child.on('exit', (code) => markEnded(code))
  }
  createShell(cwd: string, title?: string, shellId?: string): TerminalProcessInfo {
    this.ensureSlot()
    if (!isDirectory(cwd)) throw new Error('终端工作目录不存在。')
    const workdir = safeShellCwd(cwd)
    const spec = this.resolveSpec(shellId)
    const id = this.nextId('shell')
    const count = (this.shellCounters.get(spec.id) ?? 0) + 1
    this.shellCounters.set(spec.id, count)
    const pty = this.spawnPty(spec, workdir)
    const info: TerminalProcessInfo = {
      id,
      title: title?.trim() || `${spec.label} ${count}`,
      cwd: workdir,
      kind: 'shell',
      shellId: spec.id,
      shellLabel: spec.label,
      status: 'running',
      pid: pty.pid,
      createdAt: Date.now()
    }
    const record: ShellRecord = {
      kind: 'shell',
      info,
      pty,
      spec,
      cols: DEFAULT_COLS,
      rows: DEFAULT_ROWS,
      logs: '',
      rawLogs: ''
    }
    this.records.set(id, record)
    this.attachShell(record)
    emit({ type: 'state', id, info: infoCopy(info) })
    return infoCopy(info)
  }
  startTask(command: string, cwd: string, title?: string, shellId?: string): TerminalProcessInfo {
    this.ensureSlot()
    if (!command.trim()) throw new Error('后台任务命令不能为空。')
    if (!isDirectory(cwd)) throw new Error('后台任务工作目录不存在。')
    const id = this.nextId('task')
    const spec = this.resolveSpec(shellId)
    const { file, args } = buildOneShotInvocation(this.commandShell(shellId), command)
    const child = spawn(file, args, {
      cwd,
      windowsHide: true,
      env: { ...this.envForShell(), MORROW_TASK: '1', MORROW_TERMINAL: '1' }
    })
    if (!child.stdout || !child.stderr || !child.stdin) throw new Error('后台任务没有可用的标准输入输出。')
    const info: TerminalProcessInfo = {
      id,
      title: title?.trim() || shortTitle(command),
      cwd,
      kind: 'task',
      command,
      shellId: spec.id,
      shellLabel: spec.label,
      status: 'running',
      pid: child.pid,
      createdAt: Date.now()
    }
    const record: TaskRecord = {
      kind: 'task',
      info,
      child: child as ChildProcessWithoutNullStreams,
      logs: '',
      rawLogs: ''
    }
    this.records.set(id, record)
    this.attachChild(record)
    emit({ type: 'state', id, info: infoCopy(info) })
    return infoCopy(info)
  }
  read(id: string, tail = MAX_READ_CHARS): { info: TerminalProcessInfo; output: string; rawOutput: string } {
    const record = this.records.get(id)
    if (!record) throw new Error('终端/任务不存在或已关闭。')
    const limit = Math.min(MAX_READ_CHARS, Math.max(1000, Math.round(tail)))
    return {
      info: infoCopy(record.info),
      output: record.logs.length > limit ? record.logs.slice(-limit) : record.logs,
      rawOutput: record.rawLogs.length > limit ? record.rawLogs.slice(-limit) : record.rawLogs
    }
  }
  async readAndWait(
    id: string,
    tail = MAX_READ_CHARS,
    timeoutMs = 0,
    signal?: AbortSignal
  ): Promise<{ info: TerminalProcessInfo; output: string; rawOutput: string; waitedMs: number; changed: boolean }> {
    const startedAt = Date.now()
    const snapshot = (): { info: TerminalProcessInfo; output: string; rawOutput: string } => this.read(id, tail)
    const record = this.records.get(id)
    if (!record) throw new Error('终端/任务不存在或已关闭。')
    const first = snapshot()
    if (timeoutMs <= 0 || first.info.status !== 'running' || signal?.aborted) {
      return { ...first, waitedMs: 0, changed: false }
    }
    const beforeLen = record.logs.length
    const beforeOutput = first.output
    const waitMs = Math.max(0, Math.min(300_000, Math.round(timeoutMs)))
    const changed = await new Promise<boolean>((resolve) => {
      let settled = false
      const finish = (value: boolean): void => {
        if (settled) return
        settled = true
        if (record.waiters) record.waiters.delete(wake)
        clearTimeout(timer)
        signal?.removeEventListener('abort', onAbort)
        resolve(value)
      }
      const wake = (): void => finish(true)
      const onAbort = (): void => finish(false)
      if (!record.waiters) record.waiters = new Set()
      record.waiters.add(wake)
      const timer = setTimeout(() => finish(false), waitMs)
      signal?.addEventListener('abort', onAbort, { once: true })
      const current = this.records.get(id)
      if (!current || current.logs.length !== beforeLen || current.info.status !== 'running') finish(true)
    })
    const after = this.read(id, tail)
    return {
      ...after,
      waitedMs: Date.now() - startedAt,
      changed: changed && (after.output !== beforeOutput || after.info.status !== 'running')
    }
  }
  write(id: string, data: string, raw = false): TerminalProcessInfo {
    const record = this.records.get(id)
    if (!record) throw new Error('终端/任务不存在或已关闭。')
    if (record.info.status !== 'running') throw new Error('进程已经结束，不能再写入。')
    if (record.kind === 'shell') {
      if (!data) return infoCopy(record.info)
      if (!raw || !/^\u001b\[[IO]$/.test(data)) record.hadInput = true
      record.pty.write(raw ? data : data.replace(/\r?\n/g, '\r') + (/\r?\n$/.test(data) ? '' : '\r'))
    } else {
      record.child.stdin.write(data.endsWith('\n') ? data : `${data}\n`)
    }
    return infoCopy(record.info)
  }
  resize(id: string, cols: number, rows: number): TerminalProcessInfo {
    const record = this.records.get(id)
    if (!record) throw new Error('终端/任务不存在或已关闭。')
    if (record.kind !== 'shell' || record.info.status !== 'running') return infoCopy(record.info)
    const nextCols = Math.max(2, Math.min(500, Math.round(cols)))
    const nextRows = Math.max(1, Math.min(300, Math.round(rows)))
    if (nextCols === record.cols && nextRows === record.rows) return infoCopy(record.info)
    record.cols = nextCols
    record.rows = nextRows
    record.pty.resize(nextCols, nextRows)
    return infoCopy(record.info)
  }
  private killPty(record: ShellRecord): void {
    const { pty } = record
    if (!pty.pid) {
      try {
        pty.kill()
      } catch {
      }
      return
    }
    if (process.platform === 'win32') {
      try {
        spawn('taskkill', ['/PID', String(pty.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' })
      } catch {
      }
      try {
        pty.kill()
      } catch {
      }
      return
    }
    try {
      pty.kill('SIGTERM')
    } catch {
    }
    setTimeout(() => {
      try {
        pty.kill('SIGKILL')
      } catch {
      }
    }, KILL_GRACE_MS).unref?.()
  }
  private killTree(child: ChildProcessWithoutNullStreams): void {
    const pid = child.pid
    if (!pid) return
    if (process.platform === 'win32') {
      try {
        spawn('taskkill', ['/PID', String(pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' })
      } catch {
        child.kill()
      }
    } else {
      try {
        child.kill('SIGTERM')
      } catch {
      }
      setTimeout(() => {
        try {
          child.kill('SIGKILL')
        } catch {
        }
      }, KILL_GRACE_MS).unref?.()
    }
  }
  async stopAndRelease(id: string, graceMs = KILL_GRACE_MS + 1_000): Promise<TerminalProcessInfo> {
    const record = this.records.get(id)
    if (!record) throw new Error('终端/任务不存在或已关闭。')
    if (record.info.status !== 'running') {
      const info = infoCopy(record.info)
      this.forget(id)
      return info
    }
    await this.stop(id, graceMs)
    const info = infoCopy(record.info)
    this.forget(id)
    return info
  }
  private forget(id: string): void {
    if (!this.records.delete(id)) return
    emit({ type: 'removed', id })
  }
  stop(id: string, waitMs = 0): Promise<TerminalProcessInfo> {
    const record = this.records.get(id)
    if (!record) return Promise.reject(new Error('终端/任务不存在或已关闭。'))
    if (record.info.status !== 'running') return Promise.resolve(infoCopy(record.info))
    if (record.kind === 'shell') {
      record.stopping = true
      this.killPty(record)
    } else this.killTree(record.child)
    if (waitMs <= 0) return Promise.resolve(infoCopy(record.info))
    return new Promise<TerminalProcessInfo>((resolve) => {
      const done = (): void => resolve(infoCopy(record.info))
      const timer = setTimeout(done, waitMs)
      record.onExit = () => {
        clearTimeout(timer)
        resolve(infoCopy(record.info))
      }
    })
  }
  restart(id: string): TerminalProcessInfo {
    const record = this.records.get(id)
    if (!record) throw new Error('终端/任务不存在或已关闭。')
    const { info } = record
    if (!isDirectory(info.cwd)) throw new Error('原工作目录已不存在，无法重启。')
    if (record.kind === 'shell') {
      record.stopping = true
      this.killPty(record)
      let next: nodePty.IPty
      try {
        next = this.spawnPty(record.spec, info.cwd, record.cols, record.rows)
      } catch (err) {
        info.status = 'exited'
        emit({ type: 'state', id, info: infoCopy(info) })
        throw err
      }
      record.pty = next
      record.stopping = false
      record.rawLogs = appendCapped(record.rawLogs, '\r\n\x1b[38;5;179m── 已重新启动 ──\x1b[0m\r\n', MAX_RAW_CHARS)
      record.logs = appendCapped(record.logs, '\n── 已重新启动 ──\n', MAX_LOG_CHARS)
      record.onExit = undefined
      record.retried = false
      record.hadInput = false
      info.status = 'running'
      info.pid = next.pid
      info.createdAt = Date.now()
      delete info.exitCode
      this.attachShell(record)
      emit({ type: 'state', id, info: infoCopy(info) })
      return infoCopy(info)
    }
    if (record.info.status === 'running') this.killTree(record.child)
    let child: ChildProcessWithoutNullStreams
    try {
      const { file, args } = buildOneShotInvocation(this.commandShell(info.shellId), info.command ?? '')
      child = spawn(file, args, {
        cwd: info.cwd,
        windowsHide: true,
        env: { ...this.envForShell(), MORROW_TASK: '1' }
      }) as ChildProcessWithoutNullStreams
    } catch (err) {
      info.status = 'exited'
      emit({ type: 'state', id, info: infoCopy(info) })
      throw err
    }
    record.child = child
    record.hidden = false
    delete record.hiddenAt
    record.logs = appendCapped(record.logs, '\n--- 重新启动 ---\n', MAX_LOG_CHARS)
    record.rawLogs = record.logs
    record.onExit = undefined
    info.status = 'running'
    info.pid = child.pid
    info.createdAt = Date.now()
    delete info.exitCode
    this.attachChild(record)
    emit({ type: 'state', id, info: infoCopy(info) })
    return infoCopy(info)
  }
  remove(id: string): void {
    const record = this.records.get(id)
    if (!record) return
    if (record.info.status === 'running') {
      if (record.kind === 'shell') {
        record.stopping = true
        this.killPty(record)
      } else this.killTree(record.child)
    }
    this.records.delete(id)
    emit({ type: 'removed', id })
  }
  async runOnce(
    command: string,
    cwd: string,
    timeoutMs = 120_000,
    shellId?: string
  ): Promise<{ output: string; exitCode: number | null; timedOut: boolean }> {
    if (!command.trim()) throw new Error('命令不能为空。')
    if (!isDirectory(cwd)) throw new Error('工作目录不存在。')
    const { file, args } = buildOneShotInvocation(this.commandShell(shellId), command)
    return new Promise((resolve) => {
      const child = spawn(file, args, { cwd, windowsHide: true, env: { ...this.envForShell(), MORROW_TERMINAL: '1' } })
      const stdout = new StringDecoder('utf8')
      const stderr = new StringDecoder('utf8')
      let output = ''
      let timedOut = false
      let settled = false
      let timer: NodeJS.Timeout | null = null
      let fallback: NodeJS.Timeout | null = null
      const append = (text: string): void => {
        output = appendCapped(output, stripTerminalMarkup(text), MAX_LOG_CHARS)
      }
      const finish = (code: number | null): void => {
        if (settled) return
        settled = true
        if (timer) clearTimeout(timer)
        if (fallback) clearTimeout(fallback)
        resolve({ output, exitCode: code, timedOut })
      }
      timer = setTimeout(() => {
        timedOut = true
        this.killTree(child)
        fallback = setTimeout(() => finish(null), KILL_GRACE_MS + 500)
        fallback.unref?.()
      }, Math.max(1000, Math.min(300_000, timeoutMs)))
      child.stdin?.end()
      child.stdout?.on('data', (chunk: Buffer) => append(stdout.write(chunk)))
      child.stderr?.on('data', (chunk: Buffer) => append(stderr.write(chunk)))
      child.on('error', (err) => {
        append(`\n[进程错误] ${err.message}\n`)
        finish(null)
      })
      child.on('exit', (code) => finish(code))
    })
  }
  dispose(): void {
    this.disposed = true
    for (const record of this.records.values()) {
      if (record.info.status !== 'running') continue
      if (record.kind === 'shell') this.killPty(record)
      else this.killTree(record.child)
    }
    this.records.clear()
  }
}
let instance: TerminalManager | null = null
export function getTerminalManager(): TerminalManager {
  if (!instance) instance = new TerminalManager()
  return instance
}
