import type { ModelInfo, ProviderConfig, ReasoningEffort, HookConfig, HookEvent, MediaEngineSettings, ProviderCategory, ProviderKind, Settings, WebSearchProvider, WebSearchSettings } from '../shared/types'
import { isHookEvent, MAX_ENABLED_HOOKS_PER_EVENT, MAX_HOOKS, ANSWER_STYLE_MAX_CUSTOM, isAnswerStyleId, normalizeAnswerStyle, normalizeAnswerStyleCustom } from '../shared/types'
import { normalizeShortcutMap, validateShortcutMap } from '../shared/shortcuts'
import { cloudMediaPreset, normalizeCloudMediaProviders, normalizeMediaDefaults } from '../shared/media-cloud'
import type { CloudMediaCapability, CloudMediaProvider } from '../shared/media-cloud'
import { isLocalServiceUrl, isReasoningEffort, knownModelSpec, normalizeProviderRetry, reasoningEffortsForModel, DEFAULT_MODEL, RETIRED_MODEL_IDS, builtinProviders, defaultSettings, findModel, normalizeReasoningStyle } from '../shared/contracts'
import { resolveAnthropicMessagesUrl, resolveChatCompletionsUrl } from '../core/providers'
import { safeStorage } from 'electron'
import { existsSync, readFileSync } from 'node:fs'
import { writeFileAtomic } from '../core/util'
import { dataPath, ensureDataDirs } from './workspace'
import { log } from './logger'
export interface SyncModelsOutcome {
  added: number
  updated: number
  total: number
  message: string
  models: ModelInfo[]
  truncated?: boolean
  skipped?: number
}
const MAX_SYNC_MODELS = 200
const MAX_SYNC_RESPONSE_BYTES = 5 * 1024 * 1024
const MAX_MODEL_ID_CHARS = 160
function positiveNumber(value: unknown): number | null {
  const number = typeof value === 'number' ? value : typeof value === 'string' && value.trim() ? Number(value) : Number.NaN
  return Number.isFinite(number) && number > 0 ? number : null
}
function explain(status: number): string {
  if (status === 401 || status === 403) return 'API Key 无效或没有权限。'
  if (status === 404) return '该服务商没有提供 /models 接口，或 Base URL 不对。'
  if (status === 429) return '请求太频繁，稍后再试。'
  return `服务商返回 HTTP ${status}。`
}
function isLocalProvider(config: ProviderConfig): boolean {
  return config.category === 'local' || isLocalServiceUrl(config.baseUrl, { allowPrivate: true })
}
export function fallbackModelWindow(input: {
  id: string
  local: boolean
  isAnthropic: boolean
  existing?: Pick<ModelInfo, 'contextWindow' | 'maxOutput' | 'contextEdited' | 'maxOutputEdited' | 'supportsVision'>
  declaredVision?: boolean
}): { contextWindow: number; maxOutput: number; supportsVision?: boolean } {
  const spec = input.local ? undefined : knownModelSpec(input.id)
  const existing = input.existing
  const contextWindow =
    existing?.contextEdited && existing.contextWindow
      ? existing.contextWindow
      : (spec?.contextWindow ?? existing?.contextWindow ?? (input.isAnthropic ? 200_000 : 131_072))
  const maxOutput =
    existing?.maxOutputEdited && existing.maxOutput
      ? existing.maxOutput
      : (spec?.maxOutput ?? existing?.maxOutput ?? (input.isAnthropic ? 16_384 : 8_192))
  const supportsVision =
    input.declaredVision !== undefined
      ? input.declaredVision
      : (existing?.supportsVision ?? spec?.supportsVision)
  return { contextWindow, maxOutput, ...(supportsVision !== undefined ? { supportsVision } : {}) }
}
export async function syncProviderModels(
  config: ProviderConfig,
  apiKey: string | null
): Promise<SyncModelsOutcome> {
  if (config.kind === 'demo') throw new Error('演示引擎不需要同步模型。')
  const local = isLocalProvider(config)
  if (!apiKey && !local) throw new Error('请先保存 API Key（本机或局域网服务可留空），再同步模型列表。')
  const isAnthropic = config.kind === 'anthropic'
  const url = isAnthropic
    ? resolveAnthropicMessagesUrl(config.baseUrl).replace(/\/messages$/, '/models')
    : resolveChatCompletionsUrl(config.baseUrl).replace(/\/chat\/completions$/, '/models')
  const authHeaders: Record<string, string> = apiKey
    ? isAnthropic
      ? { 'x-api-key': apiKey, 'anthropic-version': '2023-06-01' }
      : { Authorization: `Bearer ${apiKey}` }
    : {}
  const res = await fetch(url, {
    method: 'GET',
    headers: { ...authHeaders, ...(config.headers ?? {}) },
    signal: AbortSignal.timeout(20_000)
  })
  if (!res.ok) throw new Error(explain(res.status))
  const declaredLength = Number(res.headers.get('content-length') ?? '')
  if (Number.isFinite(declaredLength) && declaredLength > MAX_SYNC_RESPONSE_BYTES) {
    throw new Error('服务商返回的模型列表过大（超过 5MB），已停止同步。')
  }
  const text = await res.text()
  if (Buffer.byteLength(text, 'utf8') > MAX_SYNC_RESPONSE_BYTES) {
    throw new Error('服务商返回的模型列表过大（超过 5MB），已停止同步。')
  }
  let payload: { data?: Array<Record<string, unknown>>; models?: Array<Record<string, unknown>> }
  try {
    payload = JSON.parse(text) as typeof payload
  } catch {
    throw new Error('服务商返回的不是 JSON（可能 Base URL 指向了网页，或服务商接口不可用）。')
  }
  const raw = Array.isArray(payload.data) ? payload.data : Array.isArray(payload.models) ? payload.models : []
  if (raw.length === 0) throw new Error('服务商没有返回任何模型。')
  const existingById = new Map(config.models.map((model) => [model.id, model]))
  const models: ModelInfo[] = []
  const seen = new Set<string>()
  let added = 0
  let updated = 0
  let skipped = 0
  let capped = false
  for (const item of raw) {
    if (models.length >= MAX_SYNC_MODELS) {
      capped = true
      break
    }
    if (!item || typeof item !== 'object') {
      skipped += 1
      continue
    }
    const id = String(item.id ?? item.name ?? item.model ?? '').trim()
    if (!id || id.length > MAX_MODEL_ID_CHARS || seen.has(id)) {
      skipped += 1
      continue
    }
    seen.add(id)
    const existing = existingById.get(id)
    const contextRaw =
      item.context_window ?? item.context_length ?? item.max_context_length ?? item.input_token_limit
    const outputRaw = item.max_output_tokens ?? item.max_tokens ?? item.output_token_limit
    const clampInt = (value: number, min: number, max: number): number => Math.min(max, Math.max(min, Math.round(value)))
    const contextValue = positiveNumber(contextRaw)
    const outputValue = positiveNumber(outputRaw)
    const rawModalities = item.input_modalities ?? (item.architecture as Record<string, unknown> | undefined)?.input_modalities
    const modalities = Array.isArray(rawModalities)
      ? rawModalities.map((value) => String(value).toLowerCase())
      : []
    const visionRaw = item.supports_vision ?? item.supports_image_input ?? item.vision
    const declaredVision =
      typeof visionRaw === 'boolean' ? visionRaw : modalities.length > 0 ? modalities.includes('image') : undefined
    const window = fallbackModelWindow({ id, local, isAnthropic, existing, declaredVision })
    const contextWindow = contextValue ? clampInt(contextValue, 1_024, 10_000_000) : window.contextWindow
    const maxOutput = outputValue ? clampInt(outputValue, 1, 2_000_000) : window.maxOutput
    const rawLabel = [item.display_name, item.name, existing?.label].find(
      (value): value is string => typeof value === 'string' && Boolean(value.trim())
    )
    const label = (rawLabel ?? id).trim().slice(0, 120) || id
    const supportsReasoning = existing?.supportsReasoning ?? true
    const reasoningStyle =
      existing?.reasoningStyle ?? (supportsReasoning ? (isAnthropic ? 'thinking' : 'effort') : undefined)
    const effortRaw = item.reasoning_efforts ?? item.supported_reasoning_efforts ?? item.reasoning_effort_support_list
    const parsedEfforts: ReasoningEffort[] | undefined = Array.isArray(effortRaw)
      ? [...new Set(effortRaw.filter((value): value is ReasoningEffort => isReasoningEffort(value)))]
      : existing?.reasoningEfforts
    const reasoningEfforts = parsedEfforts?.length
      ? parsedEfforts
      : supportsReasoning ? reasoningEffortsForModel(id, true) : undefined
    const contextOptionsRaw = item.context_length_options ?? item.context_window_options ?? item.supported_context_lengths
    const contextOptions = Array.isArray(contextOptionsRaw)
      ? [...new Set(contextOptionsRaw
          .map((value) => Number(value))
          .filter((value) => Number.isInteger(value) && value >= 1_024 && value <= contextWindow))]
          .sort((a, b) => a - b)
      : existing?.contextOptions
    const defaultContextRaw = item.default_context_window ?? item.defaultContextWindow
    const defaultContextWindow = Number.isInteger(Number(defaultContextRaw)) &&
      Number(defaultContextRaw) >= 1_024 && Number(defaultContextRaw) <= contextWindow
      ? Number(defaultContextRaw)
      : existing?.defaultContextWindow
    const info: ModelInfo = {
      id,
      label,
      contextWindow,
      maxOutput,
      supportsTools: existing?.supportsTools ?? true,
      supportsReasoning,
      ...(reasoningStyle ? { reasoningStyle } : {}),
      ...(window.supportsVision !== undefined ? { supportsVision: window.supportsVision } : {}),
      ...(reasoningEfforts?.length ? { reasoningEfforts } : {}),
      ...(contextOptions?.length ? { contextOptions } : {}),
      ...(defaultContextWindow ? { defaultContextWindow } : {}),
      ...(existing?.note ? { note: existing.note } : {})
    }
    if (existing) updated += 1
    else added += 1
    models.push(info)
  }
  if (models.length === 0) throw new Error('返回的模型列表无法解析。')
  const notes: string[] = []
  if (capped) notes.push(`服务商返回的模型超过 ${MAX_SYNC_MODELS} 个，保留前 ${models.length} 个`)
  if (skipped > 0) notes.push(`跳过 ${skipped} 个无效或重复条目`)
  return {
    added,
    updated,
    total: models.length,
    message:
      `已同步 ${models.length} 个模型（新增 ${added} 个 / 更新 ${updated} 个）` +
      `${notes.length > 0 ? `；${notes.join('；')}` : ''}。` +
      '服务商返回的上下文与输出上限已更新；未返回的保留本地值。',
    models,
    ...(capped ? { truncated: true } : {}),
    ...(skipped > 0 ? { skipped } : {})
  }
}
export const ENCRYPT_PREFIX = 'enc:'
export const LEGACY_FALLBACK_PREFIX = 'b64:'
const MEDIA_SECRET_PREFIX = 'media:'
function mediaSecretKey(id: string): string {
  return `${MEDIA_SECRET_PREFIX}${id}`
}
export interface SecretCrypto {
  available: boolean
  encrypt(value: string): string
  decrypt(encoded: string): string
}
export class SecretStorageUnavailableError extends Error {
  readonly code = 'SECRET_STORAGE_UNAVAILABLE'
  constructor(message: string) {
    super(message)
    this.name = 'SecretStorageUnavailableError'
  }
}
export function encodeSecret(value: string, crypto: SecretCrypto): string {
  if (!value) throw new SecretStorageUnavailableError('不能保存空的 API Key。')
  if (!crypto.available) {
    throw new SecretStorageUnavailableError(
      '系统加密服务不可用，Morrow 不会用可还原的方式保存 API Key。请修复系统凭据服务（Windows 凭据管理器 / safeStorage）后重试。'
    )
  }
  try {
    return ENCRYPT_PREFIX + crypto.encrypt(value)
  } catch (err) {
    throw new SecretStorageUnavailableError(
      `API Key 加密失败，已拒绝保存（不会降级为明文/base64）：${err instanceof Error ? err.message : String(err)}`
    )
  }
}
export interface DecodedSecret {
  value: string
  legacyInsecure: boolean
}
export function decodeSecret(raw: string | null | undefined, crypto: SecretCrypto): DecodedSecret | null {
  if (!raw) return null
  try {
    if (raw.startsWith(ENCRYPT_PREFIX)) {
      if (!crypto.available) return null
      return { value: crypto.decrypt(raw.slice(ENCRYPT_PREFIX.length)), legacyInsecure: false }
    }
    if (raw.startsWith(LEGACY_FALLBACK_PREFIX)) {
      return {
        value: Buffer.from(raw.slice(LEGACY_FALLBACK_PREFIX.length), 'base64').toString('utf8'),
        legacyInsecure: true
      }
    }
    return null
  } catch {
    return null
  }
}
interface SecretsFile {
  version: 1
  keys: Record<string, string>
}
const PROVIDER_ID_RE = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,63}$/
const RESERVED_KEYS = new Set(['__proto__', 'prototype', 'constructor'])
const PROVIDER_KINDS: ReadonlySet<ProviderKind> = new Set(['openai-compat', 'anthropic', 'demo'])
const MAX_MODELS = 200
const MAX_HEADERS = 32
const WEB_SEARCH_PROVIDERS: ReadonlySet<WebSearchProvider> = new Set(['native', 'tavily', 'brave', 'serper', 'searxng'])
export function normalizeHooks(raw: unknown): HookConfig[] {
  if (!Array.isArray(raw)) return []
  const hooks: HookConfig[] = []
  const seen = new Set<string>()
  for (const item of raw.slice(0, MAX_HOOKS)) {
    if (!isRecord(item)) continue
    const id = typeof item.id === 'string' ? item.id.trim().slice(0, 64) : ''
    const event = isHookEvent(item.event) ? item.event : null
    const command = typeof item.command === 'string' ? item.command.trim().slice(0, 2000) : ''
    if (!id || !event || !command || seen.has(id)) continue
    seen.add(id)
    hooks.push({ id, event, command, enabled: item.enabled === true })
  }
  return hooks
}
export function webSearchKeyId(provider: WebSearchProvider): string {
  return `websearch:${provider}`
}
function normalizeWebSearch(raw: unknown, fallback: WebSearchSettings): WebSearchSettings {
  if (!isRecord(raw)) return fallback
  const provider = WEB_SEARCH_PROVIDERS.has(raw.provider as WebSearchProvider)
    ? (raw.provider as WebSearchProvider)
    : fallback.provider
  const maxResults = typeof raw.maxResults === 'number' && Number.isFinite(raw.maxResults)
    ? Math.min(10, Math.max(1, Math.round(raw.maxResults)))
    : fallback.maxResults
  const legacyUnconfigured = provider !== 'native' && provider !== 'searxng' && raw.apiKeyStored !== true
  const enabled = typeof raw.enabled === 'boolean' ? raw.enabled : true
  return {
    enabled,
    provider: legacyUnconfigured ? 'native' : provider,
    ...(typeof raw.baseUrl === 'string' && raw.baseUrl.trim() ? { baseUrl: raw.baseUrl.trim().slice(0, 2048) } : {}),
    apiKeyStored: raw.apiKeyStored === true,
    maxResults
  }
}
function normalizeMediaEngine(raw: unknown, fallback: MediaEngineSettings): MediaEngineSettings {
  if (!isRecord(raw)) return fallback
  let comfyuiUrl = fallback.comfyuiUrl
  if (typeof raw.comfyuiUrl === 'string' && raw.comfyuiUrl.trim()) {
    try {
      const url = new URL(raw.comfyuiUrl.trim())
      if ((url.protocol === 'http:' || url.protocol === 'https:') && !url.username && !url.password) {
        comfyuiUrl = raw.comfyuiUrl.trim().slice(0, 2_048)
      }
    } catch {
    }
  }
  const pathValue = (value: unknown): string | null =>
    typeof value === 'string' && value.trim() ? value.trim().slice(0, 2_000) : null
  const clamp = (value: unknown, min: number, max: number, fallbackValue: number): number => {
    const number = typeof value === 'number' ? value : typeof value === 'string' ? Number(value) : NaN
    return Number.isFinite(number) ? Math.min(max, Math.max(min, Math.round(number))) : fallbackValue
  }
  const rawOutput = typeof raw.outputDir === 'string' ? raw.outputDir.trim().replace(/\\/g, '/') : ''
  const outputDir =
    rawOutput && !rawOutput.startsWith('.') && !rawOutput.includes('..') && !/^([a-zA-Z]:|\/)/.test(rawOutput)
      ? rawOutput.slice(0, 120)
      : fallback.outputDir
  return {
    enabled: raw.enabled !== false,
    comfyuiUrl,
    comfyuiDir: pathValue(raw.comfyuiDir),
    ffmpegPath: pathValue(raw.ffmpegPath),
    autoStart: raw.autoStart !== false,
    imageTimeoutSec: clamp(raw.imageTimeoutSec, 60, 3_600, fallback.imageTimeoutSec),
    videoTimeoutSec: clamp(raw.videoTimeoutSec, 120, 7_200, fallback.videoTimeoutSec),
    outputDir,
    imageModelId: pathValue(raw.imageModelId),
    videoModelId: pathValue(raw.videoModelId),
    musicModelId: pathValue(raw.musicModelId)
  }
}
function failValidation(message: string): never {
  throw new Error(message)
}
function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}
function atomicWrite(path: string, content: string): void {
  writeFileAtomic(path, content, { mode: 0o600 })
}
function normalizeModels(raw: unknown): ModelInfo[] {
  if (!Array.isArray(raw)) failValidation('模型列表格式不正确。')
  if (raw.length > MAX_MODELS) failValidation(`模型数量过多（上限 ${MAX_MODELS} 个）。`)
  const models: ModelInfo[] = []
  const seen = new Set<string>()
  for (const item of raw) {
    if (!isRecord(item)) failValidation('模型条目格式不正确。')
    const id = typeof item.id === 'string' ? item.id.trim() : ''
    if (!id || id.length > 160) failValidation('模型 ID 不能为空且不能超过 160 字符。')
    if (seen.has(id)) continue
    seen.add(id)
    const contextRaw = Number(item.contextWindow)
    if (!Number.isFinite(contextRaw) || contextRaw < 1_024 || contextRaw > 10_000_000) {
      failValidation(`模型「${id}」的上下文窗口不合法（1024–10000000）。`)
    }
    let maxOutput: number | undefined
    if (item.maxOutput !== undefined && item.maxOutput !== null) {
      const outputRaw = Number(item.maxOutput)
      if (!Number.isFinite(outputRaw) || outputRaw < 1 || outputRaw > 2_000_000) {
        failValidation(`模型「${id}」的最大输出不合法（1–2000000）。`)
      }
      maxOutput = Math.round(outputRaw)
    }
    const labelRaw = typeof item.label === 'string' ? item.label.trim() : ''
    const reasoningStyle =
      item.reasoningStyle === 'effort' || item.reasoningStyle === 'thinking' ? item.reasoningStyle : undefined
    const suppliedEfforts: ReasoningEffort[] | undefined = Array.isArray(item.reasoningEfforts)
      ? [...new Set(item.reasoningEfforts.filter((value): value is ReasoningEffort => isReasoningEffort(value)))]
      : undefined
    const reasoningEfforts = suppliedEfforts?.length
      ? suppliedEfforts
      : item.supportsReasoning === true || reasoningStyle !== undefined
        ? reasoningEffortsForModel(id, true)
        : undefined
    const contextOptionsRaw = Array.isArray(item.contextOptions) ? item.contextOptions : []
    const contextOptions = [...new Set(
      contextOptionsRaw
        .map((value) => Number(value))
        .filter((value) => Number.isInteger(value) && value >= 1_024 && value <= Math.round(contextRaw))
    )].sort((a, b) => a - b)
    const defaultContextRaw = Number(item.defaultContextWindow)
    const defaultContextWindow = Number.isInteger(defaultContextRaw) && defaultContextRaw >= 1_024 && defaultContextRaw <= Math.round(contextRaw)
      ? defaultContextRaw
      : undefined
    let pricing: ModelInfo['pricing']
    if (isRecord(item.pricing)) {
      const input = Number(item.pricing.inputPerMTok)
      const output = Number(item.pricing.outputPerMTok)
      const cache = item.pricing.cacheReadPerMTok === undefined ? undefined : Number(item.pricing.cacheReadPerMTok)
      if (
        Number.isFinite(input) && input >= 0 && input <= 100_000 &&
        Number.isFinite(output) && output >= 0 && output <= 100_000 &&
        (cache === undefined || (Number.isFinite(cache) && cache >= 0 && cache <= 100_000))
      ) {
        pricing = {
          inputPerMTok: input,
          outputPerMTok: output,
          ...(cache !== undefined ? { cacheReadPerMTok: cache } : {})
        }
      }
    }
    models.push({
      id,
      label: (labelRaw || id).slice(0, 120),
      contextWindow: Math.round(contextRaw),
      ...(maxOutput !== undefined ? { maxOutput } : {}),
      supportsTools: item.supportsTools !== false,
      ...(typeof item.supportsReasoning === 'boolean' ? { supportsReasoning: item.supportsReasoning } : {}),
      ...(typeof item.supportsVision === 'boolean' ? { supportsVision: item.supportsVision } : {}),
      ...(reasoningStyle ? { reasoningStyle } : {}),
      ...(reasoningEfforts?.length ? { reasoningEfforts } : {}),
      ...(contextOptions.length > 0 ? { contextOptions } : {}),
      ...(defaultContextWindow ? { defaultContextWindow } : {}),
      ...(item.contextEdited === true ? { contextEdited: true } : {}),
      ...(item.maxOutputEdited === true ? { maxOutputEdited: true } : {}),
      ...(pricing ? { pricing } : {}),
      ...(typeof item.note === 'string' && item.note.trim() ? { note: item.note.trim().slice(0, 200) } : {})
    })
  }
  if (models.length === 0) failValidation('至少保留一个模型。')
  return models
}
function preserveEditedModelContext(incoming: ModelInfo[], previous: ModelInfo[] | undefined): ModelInfo[] {
  if (!previous?.length) return incoming
  const priorById = new Map(previous.map((model) => [model.id, model]))
  let changed = false
  const models = incoming.map((model) => {
    const prior = priorById.get(model.id)
    const keepContext = prior?.contextEdited === true && model.contextEdited !== true
    const keepOutput = prior?.maxOutputEdited === true && model.maxOutputEdited !== true
    if (!keepContext && !keepOutput) return model
    changed = true
    let next = { ...model }
    if (keepContext) {
      const contextWindow = Math.max(model.contextWindow, prior!.contextWindow)
      const defaultContextWindow =
        prior!.defaultContextWindow !== undefined
          ? Math.min(prior!.defaultContextWindow, contextWindow)
          : undefined
      const options =
        defaultContextWindow !== undefined
          ? [...new Set([...(prior!.contextOptions ?? []).filter((value) => value <= contextWindow), contextWindow])]
              .sort((a, b) => a - b)
          : undefined
      next = {
        ...next,
        contextWindow,
        ...(defaultContextWindow !== undefined ? { defaultContextWindow } : {}),
        ...(options?.length ? { contextOptions: options } : {}),
        contextEdited: true
      }
    }
    if (keepOutput && prior!.maxOutput !== undefined) {
      next = {
        ...next,
        maxOutput: Math.max(256, Math.min(prior!.maxOutput, next.contextWindow)),
        maxOutputEdited: true
      }
    }
    return next
  })
  return changed ? models : incoming
}
function normalizeHeaders(raw: unknown): Record<string, string> | undefined {
  if (raw === undefined || raw === null) return undefined
  if (!isRecord(raw)) failValidation('请求头格式不正确。')
  const entries = Object.entries(raw)
  if (entries.length > MAX_HEADERS) failValidation(`请求头过多（上限 ${MAX_HEADERS} 个）。`)
  const headers: Record<string, string> = {}
  for (const [rawKey, rawValue] of entries) {
    const key = rawKey.trim()
    if (!/^[A-Za-z0-9!#$%&'*+.^_`|~-]+$/.test(key) || RESERVED_KEYS.has(key)) {
      failValidation(`请求头名称不合法：${rawKey.slice(0, 40)}`)
    }
    if (typeof rawValue !== 'string' || /[\r\n]/.test(rawValue) || rawValue.length > 8_192) {
      failValidation(`请求头「${key}」的值不合法。`)
    }
    headers[key] = rawValue
  }
  return Object.keys(headers).length > 0 ? headers : undefined
}
function validateBaseUrl(kind: ProviderKind, raw: string): string {
  const baseUrl = raw.trim()
  if (kind === 'demo') return baseUrl
  if (!baseUrl || baseUrl.length > 2_048) failValidation('接口地址不能为空且不能超过 2048 字符。')
  let parsed: URL
  try {
    parsed = new URL(baseUrl)
  } catch {
    failValidation('接口地址不是合法的 URL。')
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    failValidation('接口地址只允许 http:// 或 https://。')
  }
  if (parsed.username || parsed.password) failValidation('接口地址不能包含用户名/密码，请改用请求头。')
  return baseUrl
}
function validateDefaultModel(providers: ProviderConfig[], raw: unknown): Settings['defaultModel'] {
  if (!isRecord(raw)) failValidation('默认模型格式不正确。')
  const providerId = typeof raw.providerId === 'string' ? raw.providerId.trim() : ''
  const modelId = typeof raw.modelId === 'string' ? raw.modelId.trim() : ''
  if (!providerId || !modelId) failValidation('默认模型格式不正确。')
  const model = findModel(providers, { providerId, modelId })
  if (!model) failValidation('默认模型不可用，请先保存模型提供方。')
  if (providers.find((provider) => provider.id === providerId)?.kind === 'demo') {
    failValidation('演示模型不能设为默认模型。')
  }
  let contextWindow: number | undefined
  if (raw.contextWindow !== undefined) {
    const value = Number(raw.contextWindow)
    const options = model.contextOptions ?? []
    if (!Number.isInteger(value) || value < 1_024 || value > model.contextWindow || options.length === 0 || !options.includes(value)) {
      failValidation('默认模型的上下文长度不合法。')
    }
    contextWindow = value
  }
  return { providerId, modelId, ...(contextWindow ? { contextWindow } : {}) }
}
function fallbackDefaultModel(providers: ProviderConfig[]): Settings['defaultModel'] {
  const realProviders = providers.filter((provider) => provider.kind !== 'demo')
  if (findModel(realProviders, DEFAULT_MODEL)) return DEFAULT_MODEL
  for (const provider of realProviders) {
    const model = provider.models[0]
    if (model) return { providerId: provider.id, modelId: model.id }
  }
  return DEFAULT_MODEL
}
export class SettingsStore {
  private settings: Settings
  private secrets: SecretsFile
  private encryptionAvailable = false
  private mergeDropped = false
  constructor() {
    ensureDataDirs()
    this.encryptionAvailable = this.checkEncryption()
    this.settings = this.loadSettings()
    this.secrets = this.loadSecrets()
    this.migrateLegacySecrets()
    const migrated = this.migrateLayout(this.settings)
    this.settings = this.mergeBuiltinProviders(migrated.settings)
    const defaultRepaired = this.ensureDefaultModel()
    this.syncKeyFlags()
    if (migrated.changed || defaultRepaired || this.mergeDropped) this.persist()
    log.info('settings loaded', { encryptionAvailable: this.encryptionAvailable })
  }
  private checkEncryption(): boolean {
    try {
      return safeStorage.isEncryptionAvailable()
    } catch (err) {
      log.warn('safeStorage unavailable', String(err))
      return false
    }
  }
  private loadSettings(): Settings {
    const fallback = defaultSettings()
    const testMode = process.env.MORROW_TEST === '1' || process.argv.includes('--test-mode')
    const file = dataPath('settings.json')
    if (!existsSync(file)) {
      return testMode ? { ...fallback, evolutionEnabled: false, episodeMemoryEnabled: false } : fallback
    }
    try {
      const parsed = JSON.parse(readFileSync(file, 'utf8')) as Partial<Settings>
      const clampFontSize = (value: unknown, min: number, max: number, fallbackValue: number): number =>
        typeof value === 'number' && Number.isFinite(value)
          ? Math.min(max, Math.max(min, Math.round(value)))
          : fallbackValue
      const savedFontSize = clampFontSize(parsed.fontSize, 12, 15, fallback.fontSize)
      const savedCodeFontSize = clampFontSize(parsed.codeFontSize, 11, 14, fallback.codeFontSize)
      const codeFonts = ['ibm-plex', 'jetbrains', 'system'] as const
      const savedCodeFont = codeFonts.includes(parsed.codeFont as (typeof codeFonts)[number])
        ? (parsed.codeFont as (typeof codeFonts)[number])
        : fallback.codeFont
      const evolutionEnabled = testMode
        ? false
        : typeof parsed.evolutionEnabled === 'boolean'
          ? parsed.evolutionEnabled
          : fallback.evolutionEnabled
      const episodeMemoryEnabled = testMode
        ? false
        : typeof parsed.episodeMemoryEnabled === 'boolean'
          ? parsed.episodeMemoryEnabled
          : fallback.episodeMemoryEnabled
      const mediaProviders = normalizeCloudMediaProviders(parsed.mediaProviders)
      return {
        ...fallback,
        ...parsed,
        fontSize: savedFontSize,
        codeFontSize: savedCodeFontSize,
        codeFont: savedCodeFont,
        evolutionEnabled,
        episodeMemoryEnabled,
        layoutVersion: parsed.layoutVersion ?? 1,
        providers: parsed.providers?.length ? parsed.providers : fallback.providers,
        webSearch: normalizeWebSearch(parsed.webSearch, fallback.webSearch),
        mediaEngine: normalizeMediaEngine(parsed.mediaEngine, fallback.mediaEngine),
        answerStyle: normalizeAnswerStyle(parsed.answerStyle),
        answerStyleCustom: normalizeAnswerStyleCustom(parsed.answerStyleCustom),
        hooks: normalizeHooks(parsed.hooks),
        collaborationMaxWorkers:
          typeof parsed.collaborationMaxWorkers === 'number' && Number.isFinite(parsed.collaborationMaxWorkers)
            ? Math.max(0, Math.min(8, Math.round(parsed.collaborationMaxWorkers)))
            : fallback.collaborationMaxWorkers,
        collaborationStuckAlerts:
          typeof parsed.collaborationStuckAlerts === 'boolean'
            ? parsed.collaborationStuckAlerts
            : fallback.collaborationStuckAlerts,
        shortcuts: normalizeShortcutMap(parsed.shortcuts),
        mediaProviders,
        mediaDefaults: normalizeMediaDefaults(parsed.mediaDefaults, mediaProviders),
        relayEnabled: parsed.relayEnabled === true,
        relayPort:
          typeof parsed.relayPort === 'number' && Number.isInteger(parsed.relayPort) && parsed.relayPort >= 0 && parsed.relayPort <= 65535
            ? parsed.relayPort
            : fallback.relayPort
      }
    } catch (err) {
      log.warn('settings parse failed, using defaults', String(err))
      return fallback
    }
  }
  private migrateLayout(settings: Settings): { settings: Settings; changed: boolean } {
    if ((settings.layoutVersion ?? 1) >= 2) return { settings, changed: false }
    return {
      settings: {
        ...settings,
        sidebarWidth: settings.sidebarWidth === 264 ? 240 : settings.sidebarWidth,
        canvasWidth: settings.canvasWidth === 560 ? 420 : settings.canvasWidth,
        layoutVersion: 2
      },
      changed: true
    }
  }
  private loadSecrets(): SecretsFile {
    const file = dataPath('secrets.json')
    if (!existsSync(file)) return { version: 1, keys: {} }
    try {
      const parsed = JSON.parse(readFileSync(file, 'utf8')) as Pick<SecretsFile, 'keys'>
      const keys: Record<string, string> = {}
      for (const [id, value] of Object.entries(parsed?.keys ?? {})) {
        if (typeof value === 'string') keys[id] = value
      }
      const legacy = Object.keys(keys).filter((id) => keys[id].startsWith(LEGACY_FALLBACK_PREFIX))
      if (legacy.length > 0) {
        log.warn('legacy insecure key storage detected (b64); keys must be re-saved', { providers: legacy })
      }
      return { version: 1, keys }
    } catch {
      return { version: 1, keys: {} }
    }
  }
  private migrateLegacySecrets(): void {
    if (!this.encryptionAvailable) return
    let changed = false
    for (const [id, raw] of Object.entries(this.secrets.keys)) {
      if (!raw.startsWith(LEGACY_FALLBACK_PREFIX)) continue
      const decoded = decodeSecret(raw, this.crypto())
      if (!decoded) continue
      try {
        this.secrets.keys[id] = encodeSecret(decoded.value, this.crypto())
        changed = true
      } catch (err) {
        log.warn('legacy key migration failed', { provider: id, error: String(err) })
      }
    }
    if (changed) {
      this.persistSecrets()
      log.info('legacy b64 secrets migrated to encrypted storage')
    }
  }
  private crypto(): SecretCrypto {
    return {
      available: this.encryptionAvailable,
      encrypt: (value) => safeStorage.encryptString(value).toString('base64'),
      decrypt: (encoded) => safeStorage.decryptString(Buffer.from(encoded, 'base64'))
    }
  }
  private mergeBuiltinProviders(settings: Settings): Settings {
    this.mergeDropped = false
    const builtins = builtinProviders()
    const builtinIds = new Set(builtins.map((preset) => preset.id))
    for (const provider of settings.providers) {
      if (provider.isBuiltin && !builtinIds.has(provider.id)) this.mergeDropped = true
    }
    const providers: ProviderConfig[] = builtins.map((preset) => {
      const existing = settings.providers.find((p) => p.id === preset.id)
      if (!existing) return preset
      return {
        ...preset,
        ...existing,
        name: existing.name || preset.name,
        isBuiltin: true,
        category: preset.category,
        models: (() => {
          const savedModels = existing.models ?? []
          const savedById = new Map(savedModels.map((model) => [model.id, model]))
          const presetIds = new Set(preset.models.map((model) => model.id))
          const retired = new Set(RETIRED_MODEL_IDS[preset.id] ?? [])
          if (savedModels.some((model) => retired.has(model.id))) this.mergeDropped = true
          const merged = preset.models.map((model) => {
            if (!existing.modelsSyncedAt) return model
            const saved = savedById.get(model.id)
            if (!saved) return model
            return normalizeReasoningStyle(
              {
                ...model,
                ...saved,
                ...(saved.pricing ? {} : model.pricing ? { pricing: model.pricing } : {}),
                ...(saved.note ? {} : model.note ? { note: model.note } : {})
              },
              preset.kind
            )
          })
          return [...merged, ...savedModels.filter((model) => !presetIds.has(model.id) && !retired.has(model.id))]
        })(),
        baseUrl: existing.baseUrl?.trim() || preset.baseUrl,
        ...(preset.kind === 'demo' ? { baseUrl: preset.baseUrl, enabled: true } : {})
      }
    })
    for (const provider of settings.providers) {
      if (!provider.isBuiltin && !builtinIds.has(provider.id)) {
        providers.push({
          category: 'custom',
          ...provider,
          models: provider.models.map((model) => normalizeReasoningStyle(model, provider.kind))
        })
      }
    }
    const defaultModel = findModel(providers, settings.defaultModel) ? settings.defaultModel : DEFAULT_MODEL
    return { ...settings, providers, defaultModel }
  }
  private syncKeyFlags(): void {
    this.settings.providers = this.settings.providers.map((provider) => ({
      ...provider,
      apiKeyStored: provider.kind === 'demo' ? true : Boolean(this.secrets.keys[provider.id])
    }))
    this.settings.mediaProviders = this.settings.mediaProviders.map((provider) => ({
      ...provider,
      apiKeyStored: Boolean(this.secrets.keys[mediaSecretKey(provider.id)])
    }))
    this.settings.webSearch = {
      ...this.settings.webSearch,
      apiKeyStored: Boolean(this.secrets.keys[webSearchKeyId(this.settings.webSearch.provider)])
    }
  }
  private persist(): void {
    const { providers, ...rest } = this.settings
    const sanitized: Settings = {
      ...rest,
      providers: providers.map((p) => ({ ...p, apiKeyStored: Boolean(this.secrets.keys[p.id]) || p.kind === 'demo' }))
    }
    atomicWrite(dataPath('settings.json'), JSON.stringify(sanitized, null, 2))
    this.settings = sanitized
  }
  private persistSecrets(): void {
    atomicWrite(dataPath('secrets.json'), JSON.stringify(this.secrets, null, 2))
  }
  get(): Settings {
    this.syncKeyFlags()
    const settings = structuredCloneSafe(this.settings)
    settings.providers = settings.providers.map((provider) => ({
      ...provider,
      models: provider.models.map((model) => normalizeReasoningStyle(model, provider.kind))
    }))
    return settings
  }
  private normalizeProviderConfig(config: ProviderConfig): ProviderConfig {
    if (!isRecord(config)) failValidation('模型提供方配置格式不正确。')
    const id = typeof config.id === 'string' ? config.id.trim() : ''
    if (!PROVIDER_ID_RE.test(id) || RESERVED_KEYS.has(id)) {
      failValidation('模型提供方 ID 不合法。')
    }
    const existing = this.settings.providers.find((provider) => provider.id === id)
    const isBuiltin = existing?.isBuiltin === true
    const requestedKind = config.kind
    if (!PROVIDER_KINDS.has(requestedKind)) failValidation('模型提供方类型不合法。')
    if (isBuiltin && existing && requestedKind !== existing.kind) {
      failValidation('内置模型提供方的协议类型不能修改。')
    }
    const kind: ProviderKind = isBuiltin ? existing!.kind : requestedKind
    if (!isBuiltin && kind === 'demo') failValidation('自定义模型提供方不能使用演示引擎。')
    const name = typeof config.name === 'string' ? config.name.trim() : ''
    if (!name || name.length > 80) failValidation('模型提供方名称不能为空且不能超过 80 字符。')
    if (typeof config.baseUrl !== 'string') failValidation('接口地址格式不正确。')
    const baseUrl = validateBaseUrl(kind, config.baseUrl || (isBuiltin ? existing!.baseUrl : ''))
    const models = normalizeModels(config.models).map((model) => normalizeReasoningStyle(model, kind))
    const headers = normalizeHeaders(config.headers)
    const retry = normalizeProviderRetry(config.retry)
    const category: ProviderCategory = isBuiltin
      ? (existing?.category ?? 'custom')
      : 'custom'
    const modelsSyncedAt =
      typeof config.modelsSyncedAt === 'number' && Number.isFinite(config.modelsSyncedAt) && config.modelsSyncedAt > 0
        ? Math.round(config.modelsSyncedAt)
        : existing?.modelsSyncedAt
    const managedBySubscription =
      config.managedBySubscription === true || (!isBuiltin && existing?.managedBySubscription === true)
    return {
      id,
      kind,
      name,
      baseUrl,
      models,
      apiKeyStored: false,
      enabled: config.enabled !== false,
      ...(headers ? { headers } : {}),
      ...(retry ? { retry } : {}),
      isBuiltin,
      ...(managedBySubscription ? { managedBySubscription: true } : {}),
      category,
      ...(modelsSyncedAt ? { modelsSyncedAt } : {})
    }
  }
  private ensureDefaultModel(): boolean {
    const provider = this.settings.providers.find((item) => item.id === this.settings.defaultModel.providerId)
    if (findModel(this.settings.providers, this.settings.defaultModel) && provider?.kind !== 'demo') return false
    this.settings.defaultModel = fallbackDefaultModel(this.settings.providers)
    return true
  }
  update(patch: Partial<Settings>): Settings {
    if (!isRecord(patch)) failValidation('设置格式不正确。')
    const allowed = new Set([
      'theme',
      'fontSize',
      'codeFontSize',
      'codeFont',
      'reduceMotion',
      'permissionMode',
      'sendKey',
      'runningSendMode',
      'defaultModel',
      'lastWorkspace',
      'recentWorkspaces',
      'onboardingDone',
      'sidebarCollapsed',
      'showTokenMeter',
      'sidebarWidth',
      'autoCompact',
      'compactThreshold',
      'compactTargetRatio',
      'collaborationMaxWorkers',
      'collaborationStuckAlerts',
      'canvasWidth',
      'composerHeight',
      'autoTitle',
      'evolutionEnabled',
      'episodeMemoryEnabled',
      'closeAction',
      'notifyOnFinish',
      'islandEnabled',
      'islandPosition',
      'reasoningEffort',
      'answerStyle',
      'answerStyleCustom',
      'hooks',
      'terminalShell',
      'mediaEngine',
      'relayEnabled',
      'relayPort',
      'shortcuts'
    ])
    for (const key of Object.keys(patch)) {
      if (key === 'providers' || key === 'version') continue
      if (!allowed.has(key)) failValidation(`不支持的设置项：${key}`)
    }
    const next: Settings = { ...this.settings }
    const bool = (key: 'reduceMotion' | 'onboardingDone' | 'sidebarCollapsed' | 'showTokenMeter' | 'autoCompact' | 'autoTitle' | 'evolutionEnabled' | 'episodeMemoryEnabled' | 'notifyOnFinish' | 'islandEnabled'): void => {
      const value = patch[key]
      if (typeof value !== 'boolean') failValidation(`设置项 ${key} 必须是布尔值。`)
      next[key] = value
    }
    if (Object.prototype.hasOwnProperty.call(patch, 'theme')) {
      if (patch.theme !== 'dark' && patch.theme !== 'light') failValidation('主题设置不合法。')
      next.theme = patch.theme
    }
    if (Object.prototype.hasOwnProperty.call(patch, 'fontSize')) {
      const value = patch.fontSize
      if (typeof value !== 'number' || !Number.isInteger(value) || value < 12 || value > 15) {
        failValidation('字号需在 12–15 之间。')
      }
      next.fontSize = value
    }
    if (Object.prototype.hasOwnProperty.call(patch, 'codeFontSize')) {
      const value = patch.codeFontSize
      if (typeof value !== 'number' || !Number.isInteger(value) || value < 11 || value > 14) {
        failValidation('代码字号需在 11–14 之间。')
      }
      next.codeFontSize = value
    }
    if (Object.prototype.hasOwnProperty.call(patch, 'codeFont')) {
      const value = patch.codeFont
      if (value !== 'ibm-plex' && value !== 'jetbrains' && value !== 'system') {
        failValidation('代码字体设置不合法。')
      }
      next.codeFont = value
    }
    if (Object.prototype.hasOwnProperty.call(patch, 'permissionMode')) {
      if (patch.permissionMode !== 'read-only' && patch.permissionMode !== 'ask' && patch.permissionMode !== 'auto') {
        failValidation('权限模式不合法。')
      }
      next.permissionMode = patch.permissionMode
    }
    if (Object.prototype.hasOwnProperty.call(patch, 'sendKey')) {
      if (patch.sendKey !== 'enter' && patch.sendKey !== 'ctrl+enter') failValidation('发送键设置不合法。')
      next.sendKey = patch.sendKey
    }
    if (Object.prototype.hasOwnProperty.call(patch, 'relayEnabled')) {
      if (typeof patch.relayEnabled !== 'boolean') failValidation('远程通道开关需为布尔值。')
      next.relayEnabled = patch.relayEnabled
    }
    if (Object.prototype.hasOwnProperty.call(patch, 'relayPort')) {
      const value = patch.relayPort
      if (typeof value !== 'number' || !Number.isInteger(value) || value < 0 || value > 65535) {
        failValidation('远程通道端口需为 0–65535 的整数。')
      }
      next.relayPort = value
    }
    if (Object.prototype.hasOwnProperty.call(patch, 'shortcuts')) {
      try {
        next.shortcuts = validateShortcutMap(patch.shortcuts)
      } catch (err) {
        failValidation(err instanceof Error ? err.message : '快捷键设置不合法。')
      }
    }
    if (Object.prototype.hasOwnProperty.call(patch, 'runningSendMode')) {
      if (patch.runningSendMode !== 'steer' && patch.runningSendMode !== 'queue') {
        failValidation('运行中发送方式不合法。')
      }
      next.runningSendMode = patch.runningSendMode
    }
    for (const key of ['reduceMotion', 'onboardingDone', 'sidebarCollapsed', 'showTokenMeter', 'autoCompact', 'autoTitle', 'evolutionEnabled', 'episodeMemoryEnabled', 'notifyOnFinish', 'islandEnabled'] as const) {
      if (Object.prototype.hasOwnProperty.call(patch, key)) bool(key)
    }
    if (Object.prototype.hasOwnProperty.call(patch, 'closeAction')) {
      if (patch.closeAction !== 'ask' && patch.closeAction !== 'minimize' && patch.closeAction !== 'quit') {
        failValidation('关闭动作不合法。')
      }
      next.closeAction = patch.closeAction
    }
    if (Object.prototype.hasOwnProperty.call(patch, 'islandPosition')) {
      const value = patch.islandPosition
      if (value !== null) {
        if (!isRecord(value) || !Number.isFinite(value.x) || !Number.isFinite(value.y)) {
          failValidation('灵动岛位置不合法。')
        }
        const x = Number(value.x)
        const y = Number(value.y)
        if (Math.abs(x) > 100_000 || Math.abs(y) > 100_000) failValidation('灵动岛位置超出范围。')
        next.islandPosition = { x: Math.round(x), y: Math.round(y) }
      } else {
        next.islandPosition = null
      }
    }
    if (Object.prototype.hasOwnProperty.call(patch, 'sidebarWidth')) {
      const value = patch.sidebarWidth
      if (typeof value !== 'number' || !Number.isFinite(value) || value < 200 || value > 400) {
        failValidation('侧栏宽度需在 200–400 之间。')
      }
      next.sidebarWidth = Math.round(value)
    }
    if (Object.prototype.hasOwnProperty.call(patch, 'canvasWidth')) {
      const value = patch.canvasWidth
      if (typeof value !== 'number' || !Number.isFinite(value) || value < 320 || value > 960) {
        failValidation('画布宽度需在 320–960 之间。')
      }
      next.canvasWidth = Math.round(value)
    }
    if (Object.prototype.hasOwnProperty.call(patch, 'composerHeight')) {
      const value = patch.composerHeight
      if (typeof value !== 'number' || !Number.isFinite(value) || (value !== 0 && (value < 80 || value > 360))) {
        failValidation('输入框高度需为 0（自动）或 80–360 之间。')
      }
      next.composerHeight = value === 0 ? 0 : Math.round(value)
    }
    if (Object.prototype.hasOwnProperty.call(patch, 'compactThreshold')) {
      const value = patch.compactThreshold
      if (typeof value !== 'number' || !Number.isFinite(value) || value < 0.5 || value > 0.95) {
        failValidation('压缩阈值需在 50%–95% 之间。')
      }
      next.compactThreshold = value
    }
    if (Object.prototype.hasOwnProperty.call(patch, 'compactTargetRatio')) {
      const value = patch.compactTargetRatio
      if (typeof value !== 'number' || !Number.isFinite(value) || value < 0.1 || value > 0.3) {
        failValidation('压缩目标需在 10%–30% 之间。')
      }
      next.compactTargetRatio = value
    }
    if (Object.prototype.hasOwnProperty.call(patch, 'collaborationMaxWorkers')) {
      const value = patch.collaborationMaxWorkers
      if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 8) {
        failValidation('同时运行的协作成员上限需在 0–8 之间（0=自动）。')
      }
      next.collaborationMaxWorkers = Math.round(value)
    }
    if (Object.prototype.hasOwnProperty.call(patch, 'collaborationStuckAlerts')) {
      if (typeof patch.collaborationStuckAlerts !== 'boolean') {
        failValidation('卡住提醒开关必须是布尔值。')
      }
      next.collaborationStuckAlerts = patch.collaborationStuckAlerts
    }
    if (Object.prototype.hasOwnProperty.call(patch, 'terminalShell')) {
      const value = patch.terminalShell
      if (typeof value !== 'string' || value.length > 40 || !/^[a-z0-9_-]*$/.test(value)) {
        failValidation('终端类型设置不合法。')
      }
      next.terminalShell = value
    }
    if (Object.prototype.hasOwnProperty.call(patch, 'answerStyle')) {
      if (!isAnswerStyleId(patch.answerStyle)) failValidation('回答风格设置不合法。')
      next.answerStyle = patch.answerStyle
    }
    if (Object.prototype.hasOwnProperty.call(patch, 'answerStyleCustom')) {
      const value = patch.answerStyleCustom
      if (typeof value !== 'string') failValidation('自定义回答风格必须是文本。')
      if (value.length > ANSWER_STYLE_MAX_CUSTOM) {
        failValidation(`自定义回答风格最多 ${ANSWER_STYLE_MAX_CUSTOM} 个字符。`)
      }
      next.answerStyleCustom = normalizeAnswerStyleCustom(value)
    }
    if (Object.prototype.hasOwnProperty.call(patch, 'reasoningEffort')) {
      const value = patch.reasoningEffort
      if (!isReasoningEffort(value)) failValidation('推理强度不合法。')
      next.reasoningEffort = value
    }
    if (Object.prototype.hasOwnProperty.call(patch, 'hooks')) {
      const value = patch.hooks
      if (!Array.isArray(value) || value.length > MAX_HOOKS) failValidation('钩子数量不合法（最多 20 个）。')
      const ids = new Set<string>()
      const enabledPerEvent = new Map<HookEvent, number>()
      const hooks: HookConfig[] = []
      for (const item of value) {
        if (!isRecord(item)) failValidation('钩子配置格式不正确。')
        const id = typeof item.id === 'string' ? item.id.trim() : ''
        if (!/^[A-Za-z0-9_-]{1,64}$/.test(id) || ids.has(id)) failValidation('钩子 id 不合法或重复。')
        if (!isHookEvent(item.event)) failValidation('钩子事件不合法。')
        const event = item.event
        const command = typeof item.command === 'string' ? item.command.trim() : ''
        if (!command || command.length > 2000 || command.includes('\0')) failValidation('钩子命令为空或过长（上限 2000 字）。')
        const enabled = item.enabled === true
        if (enabled) {
          const count = (enabledPerEvent.get(event) ?? 0) + 1
          if (count > MAX_ENABLED_HOOKS_PER_EVENT) {
            failValidation(`每个事件最多启用 ${MAX_ENABLED_HOOKS_PER_EVENT} 个钩子。`)
          }
          enabledPerEvent.set(event, count)
        }
        ids.add(id)
        hooks.push({ id, event, command, enabled })
      }
      next.hooks = hooks
    }
    if (Object.prototype.hasOwnProperty.call(patch, 'mediaEngine')) {
      if (!isRecord(patch.mediaEngine)) failValidation('多媒体设置格式不正确。')
      next.mediaEngine = normalizeMediaEngine(patch.mediaEngine, this.settings.mediaEngine)
    }
    if (Object.prototype.hasOwnProperty.call(patch, 'lastWorkspace')) {
      const value = patch.lastWorkspace
      if (value !== null && typeof value !== 'string') failValidation('工作区路径格式不正确。')
      if (typeof value === 'string' && value.trim().length > 4096) failValidation('工作区路径过长。')
      next.lastWorkspace = typeof value === 'string' ? value.trim() || null : null
    }
    if (Object.prototype.hasOwnProperty.call(patch, 'recentWorkspaces')) {
      const value = patch.recentWorkspaces
      if (!Array.isArray(value) || value.length > 10 || value.some((item) => typeof item !== 'string' || item.length > 4096)) {
        failValidation('最近工作区列表格式不正确。')
      }
      next.recentWorkspaces = [...new Set(value.map((item) => item.trim()).filter(Boolean))].slice(0, 6)
    }
    if (Object.prototype.hasOwnProperty.call(patch, 'defaultModel')) {
      next.defaultModel = validateDefaultModel(next.providers, patch.defaultModel)
    }
    next.version = 1
    next.providers = this.settings.providers
    this.settings = next
    this.ensureDefaultModel()
    this.persist()
    return this.get()
  }
  saveProvider(config: ProviderConfig, apiKey?: string): Settings {
    const normalized = this.normalizeProviderConfig(config)
    const providerId = normalized.id
    if (apiKey !== undefined) {
      const trimmed = apiKey.trim()
      if (trimmed === '') {
        delete this.secrets.keys[providerId]
        this.persistSecrets()
      } else {
        this.secrets.keys[providerId] = encodeSecret(trimmed, this.crypto())
        this.persistSecrets()
      }
    }
    const existing = this.settings.providers.find((p) => p.id === providerId)
    const models = preserveEditedModelContext(normalized.models, existing?.models)
    const clean: ProviderConfig = {
      ...normalized,
      models,
      apiKeyStored: Boolean(this.secrets.keys[providerId]) || normalized.kind === 'demo'
    }
    const index = this.settings.providers.findIndex((p) => p.id === providerId)
    if (index >= 0) this.settings.providers[index] = clean
    else this.settings.providers.push(clean)
    this.ensureDefaultModel()
    this.syncKeyFlags()
    this.persist()
    return this.get()
  }
  removeProvider(providerId: string): Settings {
    const provider = this.settings.providers.find((p) => p.id === providerId)
    if (!provider || provider.isBuiltin) {
      throw new Error('内置模型提供方不能删除，可以停用或清空 Key。')
    }
    this.settings.providers = this.settings.providers.filter((p) => p.id !== providerId)
    delete this.secrets.keys[providerId]
    this.persistSecrets()
    this.syncKeyFlags()
    this.ensureDefaultModel()
    this.persist()
    return this.get()
  }
  saveCloudMediaProvider(input: {
    id: string
    baseUrl?: string
    model?: string
    voice?: string
    enabled?: boolean
    apiKey?: string
  }): Settings {
    const preset = cloudMediaPreset(input.id)
    if (!preset) failValidation('不支持的多媒体服务。')
    const existing = this.settings.mediaProviders.find((item) => item.id === preset.id)
    const baseUrl = (input.baseUrl ?? existing?.baseUrl ?? preset.baseUrl).trim()
    if (!/^https?:\/\//i.test(baseUrl)) failValidation('服务地址需要以 http:// 或 https:// 开头。')
    const model = (input.model ?? existing?.model ?? preset.model).trim()
    if (!model || model.length > 200) failValidation('模型 ID 不能为空且不能超过 200 字符。')
    const voice = (input.voice ?? existing?.voice ?? '').trim()
    if ((input.apiKey ?? '').length > 8192) failValidation('API Key 过长。')
    if (input.apiKey !== undefined) {
      const trimmed = input.apiKey.trim()
      if (trimmed) {
        this.secrets.keys[mediaSecretKey(preset.id)] = encodeSecret(trimmed, this.crypto())
      } else {
        delete this.secrets.keys[mediaSecretKey(preset.id)]
      }
      this.persistSecrets()
    }
    const provider: CloudMediaProvider = {
      id: preset.id,
      capability: preset.capability,
      protocol: preset.protocol,
      name: preset.name,
      baseUrl,
      model,
      ...(voice ? { voice: voice.slice(0, 200) } : {}),
      enabled: input.enabled ?? existing?.enabled ?? true,
      apiKeyStored: Boolean(this.secrets.keys[mediaSecretKey(preset.id)]),
      isBuiltin: true
    }
    const index = this.settings.mediaProviders.findIndex((item) => item.id === preset.id)
    if (index >= 0) this.settings.mediaProviders[index] = provider
    else this.settings.mediaProviders.push(provider)
    if (!this.settings.mediaDefaults[preset.capability]) {
      this.settings.mediaDefaults[preset.capability] = preset.id
    }
    this.syncKeyFlags()
    this.persist()
    return this.get()
  }
  removeCloudMediaProvider(providerId: string): Settings {
    this.settings.mediaProviders = this.settings.mediaProviders.filter((item) => item.id !== providerId)
    for (const [capability, id] of Object.entries(this.settings.mediaDefaults)) {
      if (id === providerId) delete this.settings.mediaDefaults[capability as CloudMediaCapability]
    }
    delete this.secrets.keys[mediaSecretKey(providerId)]
    this.persistSecrets()
    this.syncKeyFlags()
    this.persist()
    return this.get()
  }
  setMediaDefault(capability: CloudMediaCapability, providerId: string | null): Settings {
    if (providerId !== null) {
      const provider = this.settings.mediaProviders.find((item) => item.id === providerId)
      if (!provider || provider.capability !== capability) failValidation('这个多媒体服务不能用于当前类型。')
      this.settings.mediaDefaults[capability] = providerId
    } else {
      delete this.settings.mediaDefaults[capability]
    }
    this.persist()
    return this.get()
  }
  getCloudMediaApiKey(providerId: string): string | null {
    return decodeSecret(this.secrets.keys[mediaSecretKey(providerId)], this.crypto())?.value ?? null
  }
  saveWebSearch(input: {
    enabled: boolean
    provider: WebSearchProvider
    baseUrl?: string
    maxResults: number
    apiKey?: string
  }): Settings {
    if (!WEB_SEARCH_PROVIDERS.has(input.provider)) failValidation('搜索服务商不合法。')
    if (typeof input.enabled !== 'boolean') failValidation('搜索开关值不合法。')
    if (input.apiKey !== undefined && input.apiKey.length > 4096) failValidation('API Key 过长。')
    const maxResults = Number(input.maxResults)
    if (!Number.isInteger(maxResults) || maxResults < 1 || maxResults > 10) {
      failValidation('搜索结果数需在 1–10 之间。')
    }
    let baseUrl: string | undefined
    if (input.provider === 'searxng') {
      const raw = (input.baseUrl ?? '').trim()
      if (!raw) failValidation('SearXNG 需要填写实例地址。')
      if (raw.length > 2048) failValidation('SearXNG 地址过长。')
      let parsed: URL
      try {
        parsed = new URL(raw)
      } catch {
        failValidation('SearXNG 地址不是合法 URL。')
      }
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        failValidation('SearXNG 地址只允许 http:// 或 https://。')
      }
      if (parsed.username || parsed.password) failValidation('SearXNG 地址不能包含账号密码。')
      if (parsed.search || parsed.hash) failValidation('SearXNG 地址不能包含查询参数或片段。')
      baseUrl = raw.replace(/\/+$/, '')
    }
    const keyId = webSearchKeyId(input.provider)
    if (input.apiKey !== undefined) {
      const trimmed = input.apiKey.trim()
      if (trimmed === '') {
        delete this.secrets.keys[keyId]
        this.persistSecrets()
      } else {
        this.secrets.keys[keyId] = encodeSecret(trimmed, this.crypto())
        this.persistSecrets()
      }
    }
    const keyStored = Boolean(this.secrets.keys[keyId])
    if (input.provider !== 'searxng' && input.provider !== 'native' && input.enabled && !keyStored) {
      failValidation('启用联网搜索前，请先填写搜索服务的 API Key。')
    }
    this.settings.webSearch = {
      enabled: input.enabled,
      provider: input.provider,
      ...(baseUrl ? { baseUrl } : {}),
      apiKeyStored: keyStored,
      maxResults
    }
    this.persist()
    return this.get()
  }
  getWebSearchKey(): string | null {
    return this.getApiKey(webSearchKeyId(this.settings.webSearch.provider))
  }
  getApiKey(providerId: string): string | null {
    const raw = this.secrets.keys[providerId]
    if (!raw) return null
    const decoded = decodeSecret(raw, this.crypto())
    if (!decoded) {
      log.error('decrypt provider key failed', { providerId })
      return null
    }
    if (decoded.legacyInsecure) {
      log.warn('provider key uses legacy insecure storage; please re-save it', { providerId })
    }
    return decoded.value
  }
  hasAnyApiKey(): boolean {
    return this.settings.providers.some(
      (p) => p.enabled && p.kind !== 'demo' && (p.category === 'local' || Boolean(this.secrets.keys[p.id]))
    )
  }
}
function structuredCloneSafe<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}
let instance: SettingsStore | null = null
export function getSettingsStore(): SettingsStore {
  if (!instance) instance = new SettingsStore()
  return instance
}
