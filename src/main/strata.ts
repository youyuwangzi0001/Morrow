import { spawn } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Provider, ProviderStreamRequest } from '../core/types'
import type { MediaEngineManifest } from '../shared/studio'
import type { ProviderConfig } from '../shared/types'
import { log } from './logger'

/**
 * 本机 Strata（Qwen4）推理引擎的生命周期。
 *
 * 关键约束：应用启动、打开设置、切换模型都不能拉起引擎；只有真正向
 * `strata` provider 发出一次 chat 请求时，才在 provider 流开始前启动。
 * 多个并发请求共享同一个启动 Promise，避免重复拉进程。
 */
const DEFAULT_STRATA_HOME = 'C:\\AI\\MorrowMedia\\Strata'

function trimTrailingSeparators(value: string): string {
  return value.replace(/[\\/]+$/, '')
}

export const STRATA_HOME = trimTrailingSeparators(
  process.env.MORROW_STRATA_HOME?.trim() || DEFAULT_STRATA_HOME
)

export const STRATA_START_SCRIPT = join(STRATA_HOME, 'start-qwen4.ps1')
export const STRATA_STOP_SCRIPT = join(STRATA_HOME, 'stop-qwen4.ps1')
export const STRATA_HEALTH_URL = 'http://127.0.0.1:8080/health'
export const STRATA_BASE_URL = 'http://127.0.0.1:8080/v1'

/** 冷启动实测约 2 分钟；显存紧张时更久，给 6 分钟。 */
const START_TIMEOUT_MS = 6 * 60_000
const HEALTH_POLL_MS = 1_000
const HEALTH_AFTER_EXIT_MS = 30_000

let startPromise: Promise<void> | null = null

export async function isStrataRunning(): Promise<boolean> {
  try {
    const response = await fetch(STRATA_HEALTH_URL, { signal: AbortSignal.timeout(2_000) })
    return response.ok
  } catch {
    return false
  }
}

async function waitForHealth(timeoutMs: number): Promise<boolean> {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (await isStrataRunning()) return true
    await new Promise((resolve) => setTimeout(resolve, HEALTH_POLL_MS))
  }
  return isStrataRunning()
}

function errorLogTail(): string {
  try {
    const path = join(STRATA_HOME, 'logs', 'server.err.log')
    if (!existsSync(path)) return ''
    return readFileSync(path, 'utf8').slice(-4_000).trim()
  } catch {
    return ''
  }
}

function abortedError(): Error {
  const error = new Error('请求已取消。')
  error.name = 'AbortError'
  return error
}

function runPowerShellScript(scriptPath: string, label: string, timeoutMs: number): Promise<void> {
  if (!existsSync(scriptPath)) {
    throw new Error(`找不到 Strata ${label}脚本：${scriptPath}`)
  }
  return new Promise<void>((resolvePromise, reject) => {
    const child = spawn(
      'powershell.exe',
      ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', scriptPath],
      { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] }
    )
    let stdout = ''
    let stderr = ''
    let timedOut = false
    const append = (target: 'out' | 'err', chunk: Buffer): void => {
      const text = chunk.toString('utf8')
      if (target === 'out') stdout += text
      else stderr += text
      if (stdout.length + stderr.length > 32_000) {
        stdout = stdout.slice(-16_000)
        stderr = stderr.slice(-16_000)
      }
    }
    child.stdout?.on('data', (chunk: Buffer) => append('out', chunk))
    child.stderr?.on('data', (chunk: Buffer) => append('err', chunk))
    const timer = setTimeout(() => {
      timedOut = true
      child.kill()
    }, timeoutMs)
    child.on('error', (error) => {
      clearTimeout(timer)
      reject(new Error(`无法执行 Strata ${label}脚本：${error.message}`))
    })
    child.on('exit', (code) => {
      clearTimeout(timer)
      if (code === 0) {
        resolvePromise()
        return
      }
      const detail = [stderr, stdout].map((item) => item.trim()).filter(Boolean).join('\n')
      const tail = errorLogTail()
      reject(
        new Error(
          [
            timedOut
              ? `Strata ${label}超时（${Math.round(timeoutMs / 1000)} 秒）。`
              : `Strata ${label}失败（退出码 ${code ?? 'unknown'}）。`,
            detail ? detail.slice(-2_000) : '',
            tail ? `服务日志：\n${tail}` : ''
          ]
            .filter(Boolean)
            .join('\n')
        )
      )
    })
  })
}

async function startStrataProcess(): Promise<void> {
  if (await isStrataRunning()) return
  log.info('strata engine starting', { script: STRATA_START_SCRIPT })
  let scriptError: Error | null = null
  try {
    await runPowerShellScript(STRATA_START_SCRIPT, '启动', START_TIMEOUT_MS)
  } catch (error) {
    // 启动脚本在引擎已经可用后仍可能因为 pid 文件被占用等收尾问题返回非 0。
    // 以健康检查为准；只有引擎确实不可用才把脚本错误抛给用户。
    scriptError = error instanceof Error ? error : new Error(String(error))
  }
  if (!(await waitForHealth(HEALTH_AFTER_EXIT_MS))) {
    if (scriptError) throw scriptError
    const tail = errorLogTail()
    throw new Error(
      `Strata 启动脚本已结束，但健康检查仍未通过（${STRATA_HEALTH_URL}）。` +
        (tail ? `\n服务日志：\n${tail}` : '')
    )
  }
  if (scriptError) {
    log.warn('strata start script reported an error, but engine is healthy', {
      error: scriptError.message.slice(0, 1_000)
    })
  }
  log.info('strata engine ready', { health: STRATA_HEALTH_URL })
}

/** 幂等启动：已运行直接返回；并发请求共享同一次启动。 */
export async function startStrataEngine(): Promise<void> {
  if (await isStrataRunning()) return
  if (!startPromise) {
    startPromise = startStrataProcess().finally(() => {
      startPromise = null
    })
  }
  return startPromise
}

/** 只由设置页的手动“停止”或明确的生命周期操作调用，不在应用退出时自动杀进程。 */
export async function stopStrataEngine(): Promise<void> {
  if (!(await isStrataRunning())) return
  log.info('strata engine stopping', { script: STRATA_STOP_SCRIPT })
  await runPowerShellScript(STRATA_STOP_SCRIPT, '停止', 60_000)
  const deadline = Date.now() + 20_000
  while (Date.now() < deadline) {
    if (!(await isStrataRunning())) return
    await new Promise((resolve) => setTimeout(resolve, 500))
  }
  throw new Error('Strata 停止脚本已执行，但健康检查仍然通过；请查看日志确认是否还有残留进程。')
}

/**
 * 只包装 `strata` provider。返回的 provider 在第一次 `stream()` 被消费时
 * 才启动引擎；普通云端 provider 原样返回，不受影响。
 */
export function withLazyStrataStart(provider: Provider, config: ProviderConfig): Provider {
  if (config.id !== 'strata') return provider
  return {
    stream(request: ProviderStreamRequest) {
      return (async function* () {
        if (request.signal.aborted) throw abortedError()
        if (!(await isStrataRunning())) {
          yield {
            type: 'notice' as const,
            level: 'info' as const,
            message: '本地 Qwen4 引擎未运行，正在启动 Strata…首次加载约 1–3 分钟。'
          }
        }
        await startStrataEngine()
        if (request.signal.aborted) throw abortedError()
        yield* provider.stream(request)
      })()
    }
  }
}

/** 给本地页的引擎卡片使用；与懒启动共享同一个脚本和路径。 */
export const STRATA_ENGINE_MANIFEST: MediaEngineManifest = {
  id: 'strata',
  label: 'Strata（Qwen4）',
  kind: 'openai-compat',
  description: '本机 Qwen4 推理引擎；只在向本地模型发送消息时启动，不随应用开机自启。',
  capabilities: ['chat', 'vision'],
  source: 'builtin',
  detect: {
    paths: [join(STRATA_HOME, 'rustingstrata.exe')],
    healthUrl: STRATA_HEALTH_URL
  },
  service: {
    start: {
      command: 'powershell.exe',
      args: ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', STRATA_START_SCRIPT],
      timeoutMs: START_TIMEOUT_MS
    },
    stop: {
      command: 'powershell.exe',
      args: ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', STRATA_STOP_SCRIPT],
      timeoutMs: 60_000
    },
    healthUrl: STRATA_HEALTH_URL,
    port: 8080
  },
  modelDir: join(STRATA_HOME, 'models')
}
