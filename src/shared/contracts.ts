// 应用级契约：模型、订阅、连接器、研究、定时任务、记忆、命令与 IPC。
import type { ModelInfo, ModelRef, ProviderConfig, ProviderRetryPolicy, ReasoningEffort, Settings, Artifact, ChatMessage, CollaborationAttempt, CollaborationAttemptStatus, CollaborationStatusChange, CollaborationStatusSource, CollaborationTaskStatus, ResearchDepth, ResearchState, ArtifactExportFormat, ArtifactVersionInfo, AskUserAnswer, Attachment, Bootstrap, CloseAction, CreateSessionInput, FileSearchResult, PermissionDecision, PermissionMode, ProviderTestResult, Result, RuntimeEventListener, SendMessageInput, SendMessageResult, Session, SessionMeta, SessionMode, StuckAlert, SuperAgentState, SuperTask, SuperTaskStatus, MemberOperation, TokenActivitySummary, WindowState, WorkspaceInfo, PairIssueResult, PairDeviceView } from './types'
import { DEFAULT_SHORTCUTS } from './shortcuts'

/**
 * 内置模型预设。
 * 数据截至 2026-12-12，来源与核对结果见 docs/REFERENCE.md 的订阅与模型来源说明；
 * 每个内置服务只保留最新 2-3 个型号，旧 ID 见 RETIRED_MODEL_IDS，升级时从设置里清掉。
 * 设置页支持「从服务商同步模型列表」在运行时刷新上下文/输出上限等元数据。
 */

const deepseekModels: ModelInfo[] = [
  {
    id: 'deepseek-flash',
    label: 'DeepSeek V4.1 Flash',
    contextWindow: 1_000_000,
    maxOutput: 393_216,
    supportsTools: true,
    supportsVision: true,

    supportsReasoning: true,
    reasoningEfforts: ['off', 'low', 'high', 'max'],
    note: '官方别名，指向 V4.1 Flash 1017 快照；速度快、性价比高'
  },
  {
    id: 'deepseek-v4-pro',
    label: 'DeepSeek V4 Pro',
    contextWindow: 1_000_000,
    maxOutput: 393_216,
    supportsTools: true,
    supportsVision: true,

    supportsReasoning: true,
    reasoningEfforts: ['high', 'max'],
    note: '旗舰推理与复杂任务能力，适合长任务'
  }
]

const kimiModels: ModelInfo[] = [
  {
    id: 'kimi-k3.1-pro',
    label: 'Kimi K3.1 Pro',
    contextWindow: 1_048_576,
    maxOutput: 65_536,
    supportsTools: true,
    supportsReasoning: true,
    note: 'K3 系列最新旗舰；适合复杂 Agent 与长任务'
  },
  {
    id: 'kimi-k3',
    label: 'Kimi K3',
    contextWindow: 1_048_576,
    maxOutput: 65_536,
    supportsTools: true,
    supportsVision: true,

    supportsReasoning: true,
    note: '支持图片输入'
  },
  {
    id: 'kimi-k2.8-preview',
    label: 'Kimi K2.8 Preview',
    contextWindow: 1_048_576,
    maxOutput: 65_536,
    supportsTools: true,
    supportsReasoning: true,
    note: '上一代预览模型；新任务优先 K3.1 Pro'
  }
]

const qwenModels: ModelInfo[] = [
  {
    id: 'qwen4-max',
    label: 'Qwen4 Max',
    contextWindow: 1_000_000,
    maxOutput: 262_144,
    supportsTools: true,
    supportsVision: true,
    supportsReasoning: true,
    note: '通义最新旗舰；支持图文视频输入与 1M 上下文'
  },
  {
    id: 'qwen3.8-max',
    label: 'Qwen3.8 Max',
    contextWindow: 1_000_000,
    maxOutput: 131_072,
    supportsTools: true,
    supportsReasoning: true,
    note: '通义千问旗舰，适合复杂任务'
  },
  {
    id: 'qwen3.8-flash-next',
    label: 'Qwen3.8 Flash Next',
    contextWindow: 1_000_000,
    maxOutput: 65_536,
    supportsTools: true,
    supportsReasoning: true,
    note: '最新高性价比版本，速度快，适合日常任务'
  }
]

const anthropicModels: ModelInfo[] = [
  {
    id: 'claude-fable-5-2',
    label: 'Claude Fable 5.2',
    contextWindow: 1_000_000,
    maxOutput: 128_000,
    supportsTools: true,
    supportsVision: true,
    supportsReasoning: true,
    reasoningEfforts: ['low', 'medium', 'high', 'xhigh', 'max'],
    note: 'Anthropic 当前旗舰（2026-11-09）；自适应思考，默认 medium',
    pricing: { inputPerMTok: 8, outputPerMTok: 40, cacheReadPerMTok: 0.4 }
  },
  {
    id: 'claude-opus-5-5',
    label: 'Claude Opus 5.5',
    contextWindow: 1_000_000,
    maxOutput: 128_000,
    supportsTools: true,
    supportsVision: true,

    supportsReasoning: true,
    note: 'Anthropic 旗舰，适合长任务与复杂写作'
  },
  {
    id: 'claude-sonnet-5-5',
    label: 'Claude Sonnet 5.5',
    contextWindow: 1_000_000,
    maxOutput: 128_000,
    supportsTools: true,
    supportsVision: true,

    supportsReasoning: true,
    note: '速度与质量平衡'
  }
]

const openaiModels: ModelInfo[] = [
  {
    id: 'gpt-6.3-astra',
    label: 'GPT-6.3 Astra',
    contextWindow: 1_050_000,
    maxOutput: 128_000,
    supportsTools: true,
    supportsVision: true,
    supportsReasoning: true,
    note: 'OpenAI 当前旗舰（2026-12-11）；1.05M 窗口、128K 输出，支持文本/图片/音频/视频输入',
    pricing: { inputPerMTok: 8, outputPerMTok: 40, cacheReadPerMTok: 0.4 }
  },
  {
    id: 'gpt-6.2-astra',
    label: 'GPT-6.2 Astra',
    contextWindow: 872_000,
    maxOutput: 128_000,
    supportsTools: true,
    supportsVision: true,
    supportsReasoning: true,
    note: 'GPT-6.2 推理档（2026-11-17）；默认窗口 272K，上限 872K'
  },
  {
    id: 'gpt-6.2-sol',
    label: 'GPT-6.2 Sol',
    contextWindow: 872_000,
    maxOutput: 128_000,
    supportsTools: true,
    supportsVision: true,
    supportsReasoning: true,
    note: 'GPT-6.2 通用档；默认窗口 500K，上限 872K，低延迟'
  }
]

const geminiModels: ModelInfo[] = [
  {
    id: 'gemini-4-neon',
    label: 'Gemini 4 Neon',
    contextWindow: 1_048_576,
    maxOutput: 65_536,
    supportsTools: true,
    supportsVision: true,
    supportsReasoning: true,
    note: 'Gemini 4 当前主力（2026-11-18）；1M 统一窗口，同步输出 64K，可后台长解码',
    pricing: { inputPerMTok: 3, outputPerMTok: 15 }
  },
  {
    id: 'gemini-4-hydrogen',
    label: 'Gemini 4 Hydrogen',
    contextWindow: 1_048_576,
    maxOutput: 65_536,
    supportsTools: true,
    supportsVision: true,
    supportsReasoning: true,
    note: 'Gemini 4 高能力档（2026-11-12）'
  },
  {
    id: 'gemini-4-carbon',
    label: 'Gemini 4 Carbon',
    contextWindow: 1_048_576,
    maxOutput: 65_536,
    supportsTools: true,
    supportsVision: true,
    supportsReasoning: true,
    note: 'Gemini 4 旗舰档（2026-11-10），适合超长资料',
    pricing: { inputPerMTok: 4, outputPerMTok: 20 }
  }
]

const glmModels: ModelInfo[] = [
  {
    id: 'glm-5.4',
    label: 'GLM-5.4',
    contextWindow: 1_000_000,
    maxOutput: 128_000,
    supportsTools: true,
    supportsVision: true,
    supportsReasoning: true,
    note: '智谱当前旗舰（2026-11-23）；1M 上下文，支持视频/图片/文本输入',
    pricing: { inputPerMTok: 1.4, outputPerMTok: 4.4 }
  },
  {
    id: 'glm-5.3',
    label: 'GLM-5.3',
    contextWindow: 1_000_000,
    maxOutput: 128_000,
    supportsTools: true,
    supportsReasoning: true,
    note: '智谱旗舰（2026-10-15），默认深入思考'
  },
  {
    id: 'glm-5.3-flash',
    label: 'GLM-5.3 Flash',
    contextWindow: 1_000_000,
    maxOutput: 128_000,
    supportsTools: true,
    supportsVision: true,

    supportsReasoning: true,
    note: '原生多模态、低成本版本（320B 总参 / 18B 激活）'
  }
]

const miniMaxModels: ModelInfo[] = [
  {
    id: 'MiniMax-M4',
    label: 'MiniMax M4',
    contextWindow: 1_000_000,
    maxOutput: 262_144,
    supportsTools: true,
    supportsVision: true,
    supportsReasoning: true,
    note: 'MiniMax 当前旗舰（2026-12-03）；1M 上下文、262K 输出，支持图片输入',
    pricing: { inputPerMTok: 0.8, outputPerMTok: 3.1 }
  },
  {
    id: 'MiniMax-M3.1-Flash',
    label: 'MiniMax M3.1 Flash',
    contextWindow: 1_000_000,
    maxOutput: 65_536,
    supportsTools: true,
    supportsReasoning: true,
    note: 'M3.1 Flash 正式版，速度优先'
  },
  {
    id: 'MiniMax-M3',
    label: 'MiniMax M3',
    contextWindow: 1_000_000,
    maxOutput: 512_000,
    supportsTools: true,
    supportsReasoning: true,
    note: '擅长代码和 Agent 任务'
  }
]

const xiaomiModels: ModelInfo[] = [
  {
    id: 'mimo-v2.6-pro',
    label: 'MiMo V2.6 Pro',
    contextWindow: 1_048_576,
    maxOutput: 131_072,
    supportsTools: true,
    supportsReasoning: true,
    note: '小米旗舰，擅长工具调用与复杂推理'
  },
  {
    id: 'mimo-v2.6-flash',
    label: 'MiMo V2.6 Flash',
    contextWindow: 1_048_576,
    maxOutput: 131_072,
    supportsTools: true,
    supportsReasoning: true,
    note: '速度与成本优先'
  }
]

const metaModels: ModelInfo[] = [
  {
    id: 'muse-ember-1.1',
    label: 'Muse Ember 1.1',
    contextWindow: 1_000_000,
    maxOutput: 524_288,
    supportsTools: true,
    supportsReasoning: true,
    note: 'Meta 当前旗舰（2026-12-08）；1M 上下文、512K 输出，低价长文任务优先',
    pricing: { inputPerMTok: 0.07, outputPerMTok: 0.35 }
  },
  {
    id: 'muse-wonder-1.0',
    label: 'Muse Wonder 1.0',
    contextWindow: 1_048_576,
    maxOutput: 131_072,
    supportsTools: true,
    supportsVision: true,
    supportsReasoning: true,
    reasoningEfforts: ['low', 'medium', 'high', 'xhigh', 'max'],
    note: 'Meta 2026-10 新旗舰；支持文本、图片与视频输入',
    pricing: { inputPerMTok: 4, outputPerMTok: 20, cacheReadPerMTok: 0.2 }
  },
  {
    id: 'muse-spark-1.3',
    label: 'Muse Spark 1.3',
    contextWindow: 1_048_576,
    maxOutput: 131_072,
    supportsTools: true,
    supportsReasoning: true,
    note: 'Meta 的 Agent 与编程模型',
    pricing: { inputPerMTok: 1.25, outputPerMTok: 4.25, cacheReadPerMTok: 0.15 }
  }
]

const xaiModels: ModelInfo[] = [
  {
    id: 'grok-4.7',
    label: 'Grok 4.7',
    contextWindow: 500_000,
    maxOutput: 65_536,
    supportsTools: true,
    supportsVision: true,

    supportsReasoning: true,
    note: 'xAI 当前旗舰（2026-09-21），支持图片输入'
  },
  {
    id: 'grok-4.6',
    label: 'Grok 4.6',
    contextWindow: 500_000,
    maxOutput: 65_536,
    supportsTools: true,
    supportsReasoning: true,
    note: '500K 上下文、低延迟，适合日常与长任务'
  }
]

/**
 * 已从内置目录下线的模型：读取旧设置时一并移除，避免升级后设置页仍显示被替换的型号。
 * 只列内置模型 ID；自定义 Provider 自有模型不受影响。
 */
export const RETIRED_MODEL_IDS: Record<string, readonly string[]> = {
  xai: ['grok-4.1', 'grok-4.1-fast', 'grok-4.1-fast-reasoning'],
  kimi: ['kimi-k2.7', 'kimi-k2.7-code', 'kimi-k2.6-preview'],
  // DeepSeek 官方已把 v4-flash 路由到 v4.1-flash，保留旧 ID 只会拿到同一个模型却占一个位置。
  // 1017 是 deepseek-flash 的快照别名，内置目录只保留官方别名，避免同一模型出现两行。
  deepseek: ['deepseek-v4-flash', 'deepseek-v4.1-flash-1017'],
  // 每个内置服务只保留最新 2-3 个型号；以下均为已经让位的上一代。
  anthropic: ['claude-fable-5-1', 'claude-haiku-5-5'],
  openai: ['gpt-6.1-sol', 'gpt-6-astra', 'gpt-6-sol', 'gpt-6-luna'],
  gemini: ['gemini-4-argon', 'gemini-3.8-flash'],
  glm: ['glm-5.2'],
  minimax: ['MiniMax-M2.7'],
  llamacpp: ['Sage-A1.5-Q4_K_M', 'Sage-A1.5', 'local-model', 'Qwen3.8-27B-Coder390']
}

const localModels: ModelInfo[] = [
  {
    id: 'local-model',
    label: '本地模型（请改成实际模型 ID）',
    contextWindow: 131_072,
    maxOutput: 32_768,
    supportsTools: true,
    note: 'Ollama/LM Studio 的模型 ID 以本机加载为准，可在设置里编辑'
  }
]

/**
 * 本机 Strata 的 Qwen4 多模态模型。
 * 两个条目共用同一个 OpenAI 兼容端点；128K 是客户端预算档，不会切换引擎 preset。
 * 服务端 preset 的 max-tokens 已放宽到 64K，因此 256K 档可以请求 64K 输出。
 */
const strataModels: ModelInfo[] = [
  {
    id: 'qwen4-35b-a3b-128k',
    label: 'Qwen4 35B A3B · 128K',
    contextWindow: 131_072,
    maxOutput: 32_768,
    supportsTools: true,
    // 已用真实 PNG + image_url 验证：Qwen4 能从图片里读出颜色并回答。
    supportsVision: true,
    supportsReasoning: true,
    reasoningStyle: 'effort',
    reasoningEfforts: ['off', 'low', 'high', 'xhigh'],
    contextOptions: [131_072],
    defaultContextWindow: 131_072,
    note: '本地 Strata；128K 上下文、最多 32K 输出，支持图片输入，适合日常任务'
  },
  {
    id: 'qwen4-35b-a3b-256k',
    label: 'Qwen4 35B A3B · 256K',
    contextWindow: 262_144,
    maxOutput: 65_536,
    supportsTools: true,
    // 已用真实 PNG + image_url 验证：Qwen4 能从图片里读出颜色并回答。
    supportsVision: true,
    supportsReasoning: true,
    reasoningStyle: 'effort',
    reasoningEfforts: ['off', 'low', 'high', 'xhigh'],
    contextOptions: [131_072, 262_144],
    defaultContextWindow: 262_144,
    note: '本地 Strata；256K 上下文、最多 64K 输出，支持图片输入，适合长文分析'
  }
]

/** llama.cpp 的 llama-server 默认监听 8000；模型由用户自行添加，不再预置 Coder390。 */
const llamaCppModels: ModelInfo[] = []

export const DEMO_PROVIDER_ID = 'demo'

export const DEMO_MODEL_ID = 'morrow-demo'

/** 参考价（美元 / 百万 tokens），仅用于成本估算；实际以服务商账单为准。 */
const PRICING_TABLE: Array<[RegExp, { inputPerMTok: number; outputPerMTok: number; cacheReadPerMTok?: number }]> = [
  [/deepseek.*flash/i, { inputPerMTok: 0.14, outputPerMTok: 0.28, cacheReadPerMTok: 0.014 }],
  [/deepseek/i, { inputPerMTok: 0.55, outputPerMTok: 2.19, cacheReadPerMTok: 0.055 }],
  [/kimi/i, { inputPerMTok: 0.6, outputPerMTok: 2.5 }],
  [/claude.*fable/i, { inputPerMTok: 10, outputPerMTok: 50, cacheReadPerMTok: 2.5 }],
  [/claude.*haiku/i, { inputPerMTok: 0.8, outputPerMTok: 4 }],
  [/claude/i, { inputPerMTok: 3, outputPerMTok: 15, cacheReadPerMTok: 0.3 }],
  [/muse.*wonder/i, { inputPerMTok: 4, outputPerMTok: 20, cacheReadPerMTok: 0.2 }],
  [/muse.*spark/i, { inputPerMTok: 1.25, outputPerMTok: 4.25, cacheReadPerMTok: 0.15 }],
  [/gpt-6|gpt-5/i, { inputPerMTok: 2.5, outputPerMTok: 10, cacheReadPerMTok: 0.25 }],
  [/gemini.*flash/i, { inputPerMTok: 0.3, outputPerMTok: 1.2 }],
  [/gemini/i, { inputPerMTok: 1.25, outputPerMTok: 5 }],
  [/glm/i, { inputPerMTok: 0.6, outputPerMTok: 2.2 }],
  [/grok/i, { inputPerMTok: 2, outputPerMTok: 10 }],
  [/qwen/i, { inputPerMTok: 0.4, outputPerMTok: 1.2 }],
  [/minimax/i, { inputPerMTok: 0.3, outputPerMTok: 1.2 }]
]

export function pricingForModel(modelId: string): ModelInfo['pricing'] {
  const found = PRICING_TABLE.find(([pattern]) => pattern.test(modelId))
  return found ? { ...found[1] } : undefined
}

/**
 * 已知模型家族的真实可读长度与输出上限。
 *
 * 第三方网关的 /models 大多不返回上下文元数据，过去一律兜底成 128K / 32K，
 * 会把能跑 1M 的模型压到 128K。这里按家族给出与内置预设一致的数值，
 * 仅作「服务商没声明」时的兜底；用户手动编辑过的模型不会被覆盖。
 */
export interface KnownModelSpec {
  contextWindow: number
  maxOutput: number
  supportsVision?: boolean
}

const KNOWN_MODEL_SPECS: Array<[RegExp, KnownModelSpec]> = [
  // DeepSeek V4 家族（V4.1 Flash / V4 Pro）：1M 上下文，393216 输出（约 384K）。
  [/deepseek.*(?:v4|flash)/i, { contextWindow: 1_000_000, maxOutput: 393_216, supportsVision: true }],
  [/kimi[-_]?k3|k3\.1/i, { contextWindow: 1_048_576, maxOutput: 65_536 }],
  [/claude[-_]/i, { contextWindow: 1_000_000, maxOutput: 128_000, supportsVision: true }],
  [/gpt-6|gpt-5\.[4-9]/i, { contextWindow: 1_050_000, maxOutput: 128_000, supportsVision: true }],
  [/gemini[-_]/i, { contextWindow: 1_048_576, maxOutput: 65_536, supportsVision: true }],
  // GLM-5.4 是当前多模态旗舰；5.3 普通版仍然只按文本模型处理。
  [/glm[-_]?5\.4/i, { contextWindow: 1_000_000, maxOutput: 128_000, supportsVision: true }],
  [/glm[-_]?5\.3/i, { contextWindow: 1_000_000, maxOutput: 128_000 }],
  // MiniMax 的 Flash 档输出上限明显小于 M3/M4 旗舰。
  [/minimax.*flash/i, { contextWindow: 1_000_000, maxOutput: 65_536 }],
  [/minimax[-_]?m4/i, { contextWindow: 1_000_000, maxOutput: 262_144, supportsVision: true }],
  [/minimax[-_]?m3/i, { contextWindow: 1_000_000, maxOutput: 512_000 }],
  [/qwen4/i, { contextWindow: 1_000_000, maxOutput: 262_144, supportsVision: true }],
  [/qwen3\.8/i, { contextWindow: 1_000_000, maxOutput: 65_536 }],
  [/mimo[-_]?v2\.[6-9]/i, { contextWindow: 1_048_576, maxOutput: 131_072 }],
  // Muse Ember 1.1 是低价长文档，输出上限 512K；其他 Muse 仍按 131K 兜底。
  [/muse[-_]?ember[-_]?1\.1/i, { contextWindow: 1_000_000, maxOutput: 524_288 }],
  [/muse[-_]/i, { contextWindow: 1_048_576, maxOutput: 131_072, supportsVision: true }],
  [/grok[-_]?4\.[6-9]/i, { contextWindow: 500_000, maxOutput: 65_536, supportsVision: true }]
]

/** 按模型 ID 猜出该家族的上下文 / 输出上限；未知家族返回 undefined，绝不乱猜。 */
export function knownModelSpec(modelId: string | null | undefined): KnownModelSpec | undefined {
  const id = (modelId ?? '').trim()
  if (!id) return undefined
  return KNOWN_MODEL_SPECS.find(([pattern]) => pattern.test(id))?.[1]
}

/** Provider 未配置重试策略时的默认值，与请求层内置默认保持一致。 */
export const DEFAULT_PROVIDER_RETRY: ProviderRetryPolicy = { maxRetries: 3, delays: [800, 2000, 5000] }

/** 重试次数与退避的合法范围；设置页与主进程校验共用。 */
export const PROVIDER_RETRY_BOUNDS = {
  maxRetries: { min: 0, max: 8 },
  delay: { min: 0, max: 60_000 },
  maxDelays: 8
} as const

/** 把任意输入收敛成合法的重试策略；不合法时返回 undefined（沿用默认）。 */
export function normalizeProviderRetry(raw: unknown): ProviderRetryPolicy | undefined {
  if (!raw || typeof raw !== 'object') return undefined
  const record = raw as { maxRetries?: unknown; delays?: unknown }
  const retries = Number(record.maxRetries)
  if (!Number.isInteger(retries) || retries < PROVIDER_RETRY_BOUNDS.maxRetries.min || retries > PROVIDER_RETRY_BOUNDS.maxRetries.max) {
    return undefined
  }
  const delaysRaw = Array.isArray(record.delays) ? record.delays.slice(0, PROVIDER_RETRY_BOUNDS.maxDelays) : []
  const delays: number[] = []
  for (const value of delaysRaw) {
    const delay = Number(value)
    if (!Number.isFinite(delay) || delay < PROVIDER_RETRY_BOUNDS.delay.min || delay > PROVIDER_RETRY_BOUNDS.delay.max) continue
    delays.push(Math.round(delay))
  }
  return { maxRetries: retries, delays: delays.length > 0 ? delays : [...DEFAULT_PROVIDER_RETRY.delays] }
}

/**
 * 已知模型族的真实思考档位。只收录有把握的档位；未知家族不猜测，
 * 由 UI 只提供“自动（不指定）”，避免把 medium/xhigh 发给不支持的 API。
 */
const REASONING_EFFORT_PATTERNS: Array<[RegExp, ReasoningEffort[]]> = [
  // DeepSeek V4.1 Flash：官方档位 none/low/high/max，Morrow 用 off 表示 none。
  [/deepseek.*(?:flash|v4\.1)/i, ['off', 'low', 'high', 'max']],
  // V4 Pro / 旧版 V4：官方高力度档位为 high/max。
  [/deepseek/i, ['high', 'max']],
  // GPT-6.1 Sol 等：low/medium/high/xhigh/max（不支持 none/minimal）。
  [/^(gpt-|o\d)/i, ['low', 'medium', 'high', 'xhigh', 'max']],
  // Claude 5.5 家族：低到 max 五档。
  [/claude/i, ['low', 'medium', 'high', 'xhigh', 'max']],
  // Kimi K3/K3.1 Pro/K2.8：low/high/max。
  [/kimi|^k3/i, ['low', 'high', 'max']],
  // GLM-5.3 / 5.3-Flash：low/high/max，默认 max。
  [/glm/i, ['low', 'high', 'max']],
  // MiniMax M3.1 Flash：low 到 max 五档。
  [/minimax/i, ['low', 'medium', 'high', 'xhigh', 'max']],
  // Qwen3.8：官方低/中/xhigh 三档；max/high 会映射到 xhigh。
  [/qwen/i, ['low', 'medium', 'xhigh']],
  // Gemini 4 Argon / 3.8 Flash：LOW/MEDIUM/HIGH。
  [/gemini/i, ['low', 'medium', 'high']],
  // Grok 4.6/4.7：low/medium/high/xhigh，默认 high。
  [/grok/i, ['low', 'medium', 'high', 'xhigh']],
  // Meta Muse Spark：low/medium/high/xhigh。
  [/muse/i, ['low', 'medium', 'high', 'xhigh']]
]

export function reasoningEffortsForModel(modelId: string, supportsReasoning = true): ReasoningEffort[] | undefined {
  if (!supportsReasoning) return undefined
  const found = REASONING_EFFORT_PATTERNS.find(([pattern]) => pattern.test(modelId))
  return found ? [...found[1]] : undefined
}

/** 订阅渠道保存 Provider 前统一补齐真实档位；显式元数据优先。 */
export function enrichModelCapabilities(models: ModelInfo[]): ModelInfo[] {
  return models.map((model) => {
    if (!model.supportsReasoning) return model
    const efforts = model.reasoningEfforts ?? reasoningEffortsForModel(model.id, true)
    return efforts ? { ...model, reasoningEfforts: efforts } : model
  })
}

/** 给内置模型补充推理映射与参考价；未知模型不猜测价格。 */
function enrichModels(models: ModelInfo[], providerId: string): ModelInfo[] {
  return models.map((model) => {
    // OpenAI 兼容协议（DeepSeek/Kimi/Qwen/GLM 等）同样使用 reasoning_effort；
    // 只有 Anthropic 走 thinking.budget_tokens。缺失 style 会导致 UI 隐藏推理选项。
    const reasoningStyle =
      model.reasoningStyle ??
      (model.supportsReasoning ? (providerId === 'anthropic' ? 'thinking' : 'effort') : undefined)
    const reasoningEfforts =
      model.reasoningEfforts ?? reasoningEffortsForModel(model.id, model.supportsReasoning === true)
    const pricing = model.pricing ?? pricingForModel(model.id)
    return {
      ...model,
      ...(reasoningStyle ? { reasoningStyle } : {}),
      ...(reasoningEfforts ? { reasoningEfforts } : {}),
      ...(pricing ? { pricing } : {})
    }
  })
}

export function builtinProviders(): ProviderConfig[] {
  return [
    {
      id: 'deepseek',
      kind: 'openai-compat',
      name: 'DeepSeek',
      baseUrl: 'https://api.deepseek.com/v1',
      models: enrichModels(deepseekModels, 'deepseek'),
      apiKeyStored: false,
      enabled: true,
      isBuiltin: true,
      category: 'cn'
    },
    {
      id: 'kimi',
      kind: 'openai-compat',
      name: 'Kimi（月之暗面）',
      baseUrl: 'https://api.moonshot.cn/v1',
      models: enrichModels(kimiModels, 'kimi'),
      apiKeyStored: false,
      enabled: true,
      isBuiltin: true,
      category: 'cn'
    },
    {
      id: 'qwen',
      kind: 'openai-compat',
      name: '通义千问（阿里云）',
      baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
      models: enrichModels(qwenModels, 'qwen'),
      apiKeyStored: false,
      enabled: true,
      isBuiltin: true,
      category: 'cn'
    },
    {
      id: 'glm',
      kind: 'openai-compat',
      name: '智谱 GLM（Z.AI）',
      baseUrl: 'https://open.bigmodel.cn/api/paas/v4',
      models: enrichModels(glmModels, 'glm'),
      apiKeyStored: false,
      enabled: true,
      isBuiltin: true,
      category: 'cn'
    },
    {
      id: 'minimax',
      kind: 'openai-compat',
      name: 'MiniMax',
      baseUrl: 'https://api.minimax.io/v1',
      models: enrichModels(miniMaxModels, 'minimax'),
      apiKeyStored: false,
      enabled: true,
      isBuiltin: true,
      category: 'cn'
    },
    {
      id: 'mimo',
      kind: 'openai-compat',
      name: '小米 MiMo',
      baseUrl: 'https://api.xiaomimimo.com/v1',
      models: enrichModels(xiaomiModels, 'mimo'),
      apiKeyStored: false,
      enabled: true,
      isBuiltin: true,
      category: 'cn'
    },
    {
      id: 'anthropic',
      kind: 'anthropic',
      name: 'Anthropic Claude',
      baseUrl: 'https://api.anthropic.com',
      models: enrichModels(anthropicModels, 'anthropic'),
      apiKeyStored: false,
      enabled: true,
      isBuiltin: true,
      category: 'global'
    },
    {
      id: 'openai',
      kind: 'openai-compat',
      name: 'OpenAI',
      baseUrl: 'https://api.openai.com/v1',
      models: enrichModels(openaiModels, 'openai'),
      apiKeyStored: false,
      enabled: true,
      isBuiltin: true,
      category: 'global'
    },
    {
      id: 'gemini',
      kind: 'openai-compat',
      name: 'Google Gemini',
      baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai/',
      models: enrichModels(geminiModels, 'gemini'),
      apiKeyStored: false,
      enabled: true,
      isBuiltin: true,
      category: 'global'
    },
    {
      id: 'xai',
      kind: 'openai-compat',
      name: 'xAI Grok',
      baseUrl: 'https://api.x.ai/v1',
      models: enrichModels(xaiModels, 'xai'),
      apiKeyStored: false,
      enabled: true,
      isBuiltin: true,
      category: 'global'
    },
    {
      id: 'meta',
      kind: 'openai-compat',
      name: 'Meta（Muse）',
      baseUrl: 'https://api.meta.ai/v1',
      models: enrichModels(metaModels, 'meta'),
      apiKeyStored: false,
      enabled: true,
      isBuiltin: true,
      category: 'global'
    },
    {
      id: 'strata',
      kind: 'openai-compat',
      name: 'Strata（本地 Qwen4）',
      baseUrl: 'http://127.0.0.1:8080/v1',
      models: enrichModels(strataModels, 'strata'),
      apiKeyStored: false,
      enabled: true,
      isBuiltin: true,
      category: 'local'
    },
    {
      id: 'ollama',
      kind: 'openai-compat',
      name: 'Ollama（本地）',
      baseUrl: 'http://127.0.0.1:11434/v1',
      models: enrichModels(localModels, 'local').map((m) => ({ ...m, label: 'Ollama 本地模型（改成实际 ID）' })),
      apiKeyStored: false,
      enabled: false,
      isBuiltin: true,
      category: 'local'
    },
    {
      id: 'llamacpp',
      kind: 'openai-compat',
      name: 'llama.cpp（本地）',
      baseUrl: 'http://127.0.0.1:8000/v1',
      models: enrichModels(llamaCppModels, 'local'),
      apiKeyStored: false,
      enabled: false,
      isBuiltin: true,
      category: 'local'
    },
    {
      id: 'lmstudio',
      kind: 'openai-compat',
      name: 'LM Studio（本地）',
      baseUrl: 'http://127.0.0.1:1234/v1',
      models: enrichModels(localModels, 'local').map((m) => ({ ...m, label: 'LM Studio 本地模型（改成实际 ID）' })),
      apiKeyStored: false,
      enabled: false,
      isBuiltin: true,
      category: 'local'
    },
    {
      id: DEMO_PROVIDER_ID,
      kind: 'demo',
      name: '演示引擎',
      baseUrl: 'local://demo',
      models: [
        {
          id: DEMO_MODEL_ID,
          label: 'Morrow Demo',
          contextWindow: 128_000,
          supportsTools: true,
          note: '离线体验，不消耗任何额度'
        }
      ],
      apiKeyStored: true,
      enabled: true,
      isBuiltin: true,
      category: 'local'
    }
  ]
}

export const DEFAULT_MODEL: ModelRef = { providerId: 'deepseek', modelId: 'deepseek-flash' }

export const DEMO_MODEL: ModelRef = { providerId: DEMO_PROVIDER_ID, modelId: DEMO_MODEL_ID }

/**
 * 老版本保存/同步的模型可能只有 supportsReasoning、没有 reasoningStyle。
 * 这里统一补齐：Anthropic 用 thinking budget，其余 OpenAI 兼容协议用 reasoning_effort。
 * demo 模型不推断，避免演示模式意外带出推理参数。
 */
export function normalizeReasoningStyle(model: ModelInfo, kind: ProviderConfig['kind']): ModelInfo {
  if (model.reasoningStyle || model.supportsReasoning !== true || kind === 'demo') return model
  return { ...model, reasoningStyle: kind === 'anthropic' ? 'thinking' : 'effort' }
}

export function findModel(providers: ProviderConfig[], ref: ModelRef): ModelInfo | null {
  const provider = providers.find((p) => p.id === ref.providerId)
  const model = provider?.models.find((m) => m.id === ref.modelId) ?? null
  return model && provider ? normalizeReasoningStyle(model, provider.kind) : null
}

/** 统一本机/局域网服务判定：provider 测试、模型同步与设置页共用同一规则。 */
function normalizeHost(host: string): string {
  return host.trim().toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '')
}

export function isLoopbackHost(host: string): boolean {
  const value = normalizeHost(host)
  return value === 'localhost' || value === '::1' || /^127\./.test(value)
}

export function isPrivateNetworkHost(host: string): boolean {
  const value = normalizeHost(host)
  if (isLoopbackHost(value) || value.endsWith('.local')) return true
  // IPv6 唯一本地地址 fc00::/7 与链路本地 fe80::/10
  if (/^f[cd][0-9a-f]{2}:/.test(value) || /^fe[89ab][0-9a-f]:/.test(value)) return true
  const parts = value.split('.')
  if (parts.length !== 4) return false
  const octets = parts.map(Number)
  if (octets.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return false
  const [first, second] = octets as [number, number, number, number]
  return (
    first === 10 ||
    (first === 172 && second >= 16 && second <= 31) ||
    (first === 192 && second === 168) ||
    (first === 169 && second === 254)
  )
}

export function isLocalServiceUrl(value: string, options: { allowPrivate?: boolean } = {}): boolean {
  try {
    const url = new URL(value.trim())
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return false
    return options.allowPrivate ? isPrivateNetworkHost(url.hostname) : isLoopbackHost(url.hostname)
  } catch {
    return false
  }
}

export function defaultSettings(): Settings {
  return {
    version: 1,
    theme: 'dark',
    fontSize: 14,
    codeFontSize: 12,
    codeFont: 'jetbrains',
    reduceMotion: false,
    permissionMode: 'ask',
    sendKey: 'enter',
    runningSendMode: 'queue',
    providers: builtinProviders(),
    defaultModel: DEFAULT_MODEL,
    lastWorkspace: null,
    recentWorkspaces: [],
    onboardingDone: false,
    sidebarCollapsed: false,
    showTokenMeter: true,
    autoTitle: true,
    evolutionEnabled: true,
    episodeMemoryEnabled: true,
    sidebarWidth: 240,
    autoCompact: true,
    compactThreshold: 0.8,
    compactTargetRatio: 0.15,
    collaborationMaxWorkers: 0,
    collaborationStuckAlerts: true,
    canvasWidth: 420,
    composerHeight: 0,
    layoutVersion: 2,
    webSearch: {
      enabled: true,
      provider: 'native',
      apiKeyStored: false,
      maxResults: 5
    },
    mediaEngine: {
      enabled: true,
      comfyuiUrl: 'http://127.0.0.1:8188',
      comfyuiDir: null,
      ffmpegPath: null,
      autoStart: true,
      imageTimeoutSec: 600,
      videoTimeoutSec: 3600,
      outputDir: 'media'
    },
    closeAction: 'ask',
    notifyOnFinish: true,
    islandEnabled: true,
    islandPosition: null,
    reasoningEffort: 'auto',
    answerStyle: 'balanced',
    answerStyleCustom: '',
    hooks: [],
    terminalShell: '',
    shortcuts: { ...DEFAULT_SHORTCUTS },
    mediaProviders: [],
    mediaDefaults: {},
    // 手机远程通道默认关闭：用户必须主动开启，才可能被配对设备访问。
    relayEnabled: false,
    // 0 = 由系统分配端口，避免与用户机器上的其他服务撞车。
    relayPort: 0
  }
}

/** 推荐给新手的三个建议任务（空状态） */
export const SUGGESTIONS = [
  {
    title: '整理这份文件夹',
    description: '扫描工作区，把散落的文件归类，写一份清单说明改了什么',
    prompt: '帮我整理一下当前工作区：先看看有哪些文件，按类型归类，然后告诉我整理结果，并生成一份清单。'
  },
  {
    title: '做一份数据分析报告',
    description: '读取表格数据，算出关键结论，生成可分享的报告',
    prompt: '帮我分析工作区里的数据文件，找出三条最重要的结论，并生成一份自包含的 HTML 报告。'
  },
  {
    title: '写一个能直接用的小工具',
    description: '说清需求，它会把代码写好、跑通、给你成品',
    prompt: '帮我写一个实用的小工具网页，要求单文件、离线可用、界面简洁。'
  }
] as const

export const REASONING_EFFORTS = ['auto', 'off', 'low', 'medium', 'high', 'xhigh', 'max'] as const satisfies readonly ReasoningEffort[]

const REASONING_EFFORT_SET = new Set<string>(REASONING_EFFORTS)

export function isReasoningEffort(value: unknown): value is ReasoningEffort {
  return typeof value === 'string' && REASONING_EFFORT_SET.has(value)
}

function normalizeEffortList(value: unknown): ReasoningEffort[] {
  if (!Array.isArray(value)) return []
  return [...new Set(value.filter((item): item is ReasoningEffort => isReasoningEffort(item)))]
}

/**
 * 模型实际可选的思考强度：auto 表示“不指定、交给服务端”，显式档位只来自模型元数据。
 * 没有元数据时不猜测 low/high 等档位，避免像 DeepSeek medium 这样的上游 400。
 */
export function modelReasoningEfforts(model: ModelInfo | null | undefined): ReasoningEffort[] {
  if (!model?.supportsReasoning || !model.reasoningStyle) return []
  const explicit = normalizeEffortList(model.reasoningEfforts)
  return explicit.length > 0 ? ['auto', ...explicit.filter((effort) => effort !== 'auto')] : ['auto']
}

/** 请求前把历史/默认值收敛到模型真实支持的档位；不合法时退回 auto（不发送参数）。 */
export function normalizeReasoningEffortForModel(
  model: ModelInfo | null | undefined,
  effort: ReasoningEffort | undefined
): ReasoningEffort | undefined {
  if (!model?.supportsReasoning || !model.reasoningStyle) return undefined
  if (!effort || effort === 'auto') return 'auto'
  return modelReasoningEfforts(model).includes(effort) ? effort : 'auto'
}

export function reasoningRequestFor(
  model: ModelInfo | null | undefined,
  effort: ReasoningEffort | undefined
): { effort: ReasoningEffort; style: 'effort' | 'thinking' } | undefined {
  const normalized = normalizeReasoningEffortForModel(model, effort)
  if (!normalized || normalized === 'auto' || !model?.reasoningStyle) return undefined
  return { effort: normalized, style: model.reasoningStyle }
}

export function modelContextOptions(model: ModelInfo | null | undefined): number[] {
  if (!model?.contextOptions?.length) return []
  const max = model.contextWindow
  return [...new Set(model.contextOptions.filter((value) => Number.isInteger(value) && value >= 1_024 && value <= max))]
    .sort((a, b) => a - b)
}

/** 标准上下文档位；档位推导时把比例值吸附到这些常用窗口。 */
const CONTEXT_TIER_LADDER = [8_192, 16_384, 32_768, 65_536, 100_000, 128_000, 200_000, 256_000, 384_000, 400_000, 512_000, 1_000_000, 2_000_000]

/**
 * 按模型完整窗口推导 3 档上下文（仿 Qoder：1M 模型为 200K / 400K / 1M）。
 * 1M 及以上按 20% / 40% / 100%，其余按 25% / 50% / 100%；中间档吸附到常用窗口。
 */
export function contextTiersFor(maxWindow: number): number[] {
  const max = Math.max(1_024, Math.round(maxWindow))
  const ratios = max >= 900_000 ? [0.2, 0.4] : [0.25, 0.5]
  const tiers = new Set<number>()
  for (const ratio of ratios) {
    const target = max * ratio
    const candidates = CONTEXT_TIER_LADDER.filter((value) => value >= 8_192 && value < max)
    if (candidates.length === 0) continue
    const snapped = candidates.reduce((best, value) =>
      Math.abs(value - target) < Math.abs(best - target) ? value : best
    )
    tiers.add(snapped)
  }
  tiers.add(max)
  return [...tiers].sort((a, b) => a - b)
}

/** 选择上下文档位：选完整窗口时清除覆盖；否则写入默认值与可选档位（供输入框再调整）。 */
export function withModelContextChoice(model: ModelInfo, chosen: number): ModelInfo {
  const max = Math.max(1_024, Math.round(model.contextWindow))
  const value = Math.max(1_024, Math.round(chosen))
  if (value >= max) {
    const next: ModelInfo = { ...model, contextEdited: true }
    delete next.defaultContextWindow
    delete next.contextOptions
    return next
  }
  return {
    ...model,
    defaultContextWindow: value,
    contextOptions: [...new Set([...contextTiersFor(max), value])].sort((a, b) => a - b),
    contextEdited: true
  }
}

/** 用户选择最大输出：订阅模型一般都有长上下文，只保留 32K 起的 3–4 档。 */
const MAX_OUTPUT_PRESETS = [32_768, 65_536, 131_072, 262_144]
export function modelMaxOutputOptions(model: ModelInfo | null | undefined): number[] {
  if (!model) return []
  const current = model.maxOutput && model.maxOutput > 0 ? Math.round(model.maxOutput) : 0
  // 1M 上下文模型追加 256K 输出；其余最高 128K。仍不能超过上下文窗口
  const ceiling = model.contextWindow >= 1_000_000 ? 262_144 : 131_072
  const cap = Math.min(model.contextWindow, Math.max(ceiling, current))
  // 上下文窗口本身也作为一个可选值（如十进制 128K = 128000，不在整档位里）
  const values = [...MAX_OUTPUT_PRESETS.filter((value) => value <= cap), cap, ...(current > 0 ? [current] : [])]
  return [...new Set(values)].sort((a, b) => a - b)
}

/** 订阅渠道创建的 Provider：只在订阅页管理，模型页只保留官方 API 接入。 */
export function isSubscriptionManagedProvider(
  provider: Pick<ProviderConfig, 'id' | 'managedBySubscription'>
): boolean {
  return provider.managedBySubscription === true ||
    /^subscription-/.test(provider.id) ||
    /-subscription$/.test(provider.id)
}

/** 自定义订阅声明能力的上下文上限：够覆盖当前最长的商业模型，又不至于让手误变成天文数字。 */
export const MAX_CUSTOM_MODEL_CONTEXT = 4_000_000

/** 自定义订阅单个模型的保守默认值（用户没声明时使用，绝不凭空放大）。 */
export const DEFAULT_CUSTOM_MODEL_CONTEXT = 128_000

export const DEFAULT_CUSTOM_MODEL_OUTPUT = 32_768

/** 取值必须是正整数；缺失或非法时退回默认值，并且不超过给定上限。 */
export function positiveOr(value: number | undefined, fallback: number, ceiling: number): number {
  const parsed = Math.round(Number(value))
  if (!Number.isFinite(parsed) || parsed <= 0) return Math.min(fallback, ceiling)
  return Math.min(parsed, ceiling)
}

/**
 * 把 `模型ID | 上下文 | 最大输出 | 思考档位 | vision,no-tools` 这行文本解析成能力声明。
 *
 * 用一行一模型而不是一堆控件，是因为网关通常暴露十几个模型，逐个开表单会让设置页
 * 变成一堵墙。只有出现在 `models` 里的 ID 才会保留：删掉模型时它的旧能力值不该残留。
 */
export function parseCustomModelSpecs(
  text: string,
  models: readonly string[]
): CustomSubscriptionModelInput[] {
  const wanted = new Set(models)
  const out: CustomSubscriptionModelInput[] = []
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim()
    if (!line) continue
    const [idPart, contextPart, outputPart, effortPart, markPart] = line.split('|').map((piece) => piece.trim())
    const id = idPart ?? ''
    if (!id || !wanted.has(id)) continue
    const spec: CustomSubscriptionModelInput = { id }
    const contextWindow = Number(contextPart)
    if (Number.isFinite(contextWindow) && contextWindow > 0) {
      spec.contextWindow = Math.min(Math.round(contextWindow), MAX_CUSTOM_MODEL_CONTEXT)
    }
    const maxOutput = Number(outputPart)
    if (Number.isFinite(maxOutput) && maxOutput > 0) {
      spec.maxOutput = Math.round(maxOutput)
    }
    const efforts = (effortPart ?? '')
      .split(',')
      .map((item) => item.trim())
      .filter((item): item is ReasoningEffort => isReasoningEffort(item))
    if (efforts.length > 0) {
      spec.supportsReasoning = true
      spec.reasoningEfforts = efforts
    }
    const marks = (markPart ?? '').split(',').map((item) => item.trim())
    if (marks.includes('vision')) spec.supportsVision = true
    if (marks.includes('no-tools')) spec.supportsTools = false
    out.push(spec)
  }
  return out
}

/** 反向渲染：把能力声明写回上面那行文本，供设置页回显。 */
export function formatCustomModelSpecs(
  models: readonly string[],
  specs: readonly CustomSubscriptionModelInput[] | undefined
): string {
  const byId = new Map((specs ?? []).map((spec) => [spec.id, spec]))
  return models
    .map((id) => {
      const spec = byId.get(id)
      if (!spec) return id
      const marks = [spec.supportsVision ? 'vision' : '', spec.supportsTools === false ? 'no-tools' : '']
        .filter(Boolean)
        .join(',')
      const efforts = spec.reasoningEfforts?.join(',') ?? (spec.supportsReasoning ? 'low,medium,high' : '')
      return [id, spec.contextWindow ?? '', spec.maxOutput ?? '', efforts, marks].join(' | ')
    })
    .join('\n')
}

/** 订阅接入页面的公共契约；不把明文 token 暴露给渲染层。 */

export type SubscriptionProtocol = 'openai-compat' | 'anthropic'

export interface SubscriptionQuotaWindow {
  label: string
  usedPercent: number
  /** 窗口长度（秒）；上游未提供时省略 */
  windowSeconds?: number
  /** 重置时间（epoch ms） */
  resetAt?: number
}

export interface CodexSubscriptionAccount {
  email?: string
  plan?: string
  accountId?: string
  /** access token 的过期时间（epoch ms） */
  expiresAt?: number
  source?: 'codex-cli' | 'oauth'
}

export interface CodexSubscriptionQuota {
  plan?: string
  email?: string
  windows: SubscriptionQuotaWindow[]
  credits?: {
    hasCredits: boolean
    unlimited: boolean
    balance?: number
  }
  fetchedAt: number
  message?: string
}

export interface CodexSubscriptionState {
  available: boolean
  connected: boolean
  providerId?: string
  account?: CodexSubscriptionAccount
  quota?: CodexSubscriptionQuota
  models: ModelInfo[]
  enabled: boolean
  sourcePath?: string
  error?: string
}

export interface CustomSubscriptionRecord {
  id: string
  name: string
  protocol: SubscriptionProtocol
  baseUrl: string
  providerId: string
  models: string[]
  /** 每个模型的能力覆盖；旧记录没有这个字段，读取时按保守默认值处理。 */
  modelSpecs?: CustomSubscriptionModelInput[]
  createdAt: number
}

export interface CustomSubscriptionState {
  record: CustomSubscriptionRecord
  provider?: ProviderConfig
  connected: boolean
  error?: string
}

export interface QoderQuotaBucket {
  kind: 'personal' | 'add-on' | 'org'
  total?: number
  used?: number
  remaining?: number
  unit?: string
}

export interface QoderSubscriptionAccount {
  email?: string
  name?: string
  uid?: string
  region: 'global' | 'cn'
  expiresAt?: number
  source?: 'pat' | 'device' | 'local'
  sourcePath?: string
}

export interface QoderSubscriptionQuota {
  buckets: QoderQuotaBucket[]
  expiresAt?: number
  fetchedAt: number
  message?: string
}

export interface QoderSubscriptionState {
  available: boolean
  connected: boolean
  providerId?: string
  account?: QoderSubscriptionAccount
  quota?: QoderSubscriptionQuota
  models: ModelInfo[]
  enabled: boolean
  patUrl: string
  localImport?: { available: boolean; path: string }
  error?: string
}

export type AgentSubscriptionId =
  | 'kimi'
  | 'glm'
  | 'minimax'
  | 'step'
  | 'command-code'
  | 'cline'
  | 'antigravity'
  | 'opencode'
  | 'opendesign'

export interface AgentQuotaWindow {
  id: string
  label: string
  usedPercent?: number
  used?: number
  total?: number
  remaining?: number
  unit?: string
  resetAt?: number
}

export interface AgentSubscriptionAccount {
  email?: string
  name?: string
  uid?: string
  plan?: string
  region?: string
  expiresAt?: number
  source?: string
  sourcePath?: string
}

export interface AgentSubscriptionQuota {
  windows: AgentQuotaWindow[]
  fetchedAt: number
  message?: string
}

export interface AgentSubscriptionState {
  id: AgentSubscriptionId
  name: string
  connected: boolean
  providerId?: string
  account?: AgentSubscriptionAccount
  quota?: AgentSubscriptionQuota
  models: ModelInfo[]
  enabled: boolean
  login: 'device' | 'oauth' | 'token' | 'local' | 'browser'
  /** 登录页可选的区域；缺省表示该渠道没有区域选择。 */
  regionOptions?: { value: string; label: string }[]
  defaultRegion?: string
  /** 可直接粘贴的长期密钥（API key / PAT）；存在时设置页显示输入框。 */
  tokenLogin?: { label: string; placeholder: string; help?: string }
  localImport?: { available: boolean; path: string }
  /** 可按模型调整 Morrow 本地上下文预算时提供；defaults 是服务商/内置默认，overrides 是用户设置值 */
  contextEdit?: {
    presets: number[]
    defaults: Record<string, number>
    overrides: Record<string, number>
  }
  error?: string
}

export interface SubscriptionStatus {
  codex: CodexSubscriptionState
  qoder?: QoderSubscriptionState
  agents?: AgentSubscriptionState[]
  custom: CustomSubscriptionState[]
  disclaimer: string
}

/**
 * 自定义订阅里单个模型的元数据覆盖。
 *
 * 过去自定义订阅把每个模型都写死成 128K 上下文 / 32K 输出、且强制不带思考，
 * 于是接一个 1M 上下文的网关模型也只能用到八分之一。这里允许逐个模型声明
 * 真实能力；缺省字段保持保守默认值，不会凭空放大。
 */
export interface CustomSubscriptionModelInput {
  id: string
  contextWindow?: number
  maxOutput?: number
  supportsTools?: boolean
  supportsVision?: boolean
  supportsReasoning?: boolean
  reasoningEfforts?: ReasoningEffort[]
}

export interface CustomSubscriptionInput {
  id?: string
  name: string
  protocol: SubscriptionProtocol
  baseUrl: string
  apiKey: string
  models: string[]
  /** 与 models 一一对应的能力覆盖；不填则沿用保守默认值。 */
  modelSpecs?: CustomSubscriptionModelInput[]
}

export type SubscriptionAction =
  | { action: 'import-codex'; path?: string }
  | { action: 'login-codex' }
  | { action: 'refresh-codex' }
  | { action: 'remove-codex' }
  | { action: 'set-codex-enabled'; enabled: boolean }
  | { action: 'test-codex' }
  | { action: 'login-qoder'; pat: string; region: 'global' | 'cn' }
  | { action: 'login-qoder-device' }
  | { action: 'import-qoder-local' }
  | { action: 'refresh-qoder' }
  | { action: 'remove-qoder' }
  | { action: 'test-qoder' }
  | { action: 'set-qoder-enabled'; enabled: boolean }
  | { action: 'set-qoder-context'; modelId: string; contextWindow: number }
  | { action: 'login-agent'; id: AgentSubscriptionId; region?: string }
  | { action: 'login-agent-token'; id: AgentSubscriptionId; token: string; region?: string }
  | { action: 'import-agent-local'; id: AgentSubscriptionId }
  | { action: 'refresh-agent'; id: AgentSubscriptionId }
  | { action: 'remove-agent'; id: AgentSubscriptionId }
  | { action: 'test-agent'; id: AgentSubscriptionId }
  | { action: 'set-agent-enabled'; id: AgentSubscriptionId; enabled: boolean }
  | { action: 'set-agent-context'; id: AgentSubscriptionId; modelId: string; contextWindow: number | null }
  | { action: 'set-agent-output'; id: AgentSubscriptionId; modelId: string; maxOutput: number }
  | { action: 'set-codex-context'; modelId: string; contextWindow: number | null }
  | { action: 'set-codex-output'; modelId: string; maxOutput: number }
  | { action: 'set-qoder-output'; modelId: string; maxOutput: number }
  | { action: 'set-custom-context'; id: string; modelId: string; contextWindow: number | null }
  | { action: 'set-custom-output'; id: string; modelId: string; maxOutput: number }
  | { action: 'add-custom'; input: CustomSubscriptionInput }
  | { action: 'update-custom'; input: CustomSubscriptionInput }
  | { action: 'remove-custom'; id: string }
  | { action: 'test-custom'; id: string }
  | { action: 'set-custom-enabled'; id: string; enabled: boolean }

export interface SubscriptionTestResult {
  ok: boolean
  latencyMs: number
  message: string
}
// 连接器目录（A3）：经过核对的官方远程端点 / 官方本机 MCP 服务。

export type ConnectorCatalogCategory = 'remote' | 'local'

export type ConnectorCatalogTransport = 'http' | 'stdio'

export interface ConnectorCatalogEntry {
  id: string
  /** MCP server 名称（只能含字母/数字/下划线/点/短横线） */
  name: string
  /** 界面上显示的名称 */
  label: string
  vendor: string
  description: string
  detail: string
  category: ConnectorCatalogCategory
  transport: ConnectorCatalogTransport
  official: boolean
  /** 远程服务地址（http） */
  url?: string
  /** 需要的请求头（Authorization） */
  headerKey?: string
  /** 本机服务需要的环境变量（如 NOTION_TOKEN） */
  envKey?: string
  /** 需要用户填写密钥 */
  requiresToken: boolean
  tokenLabel?: string
  tokenPlaceholder?: string
  tokenHint?: string
  /** 需要用户选择文件夹（filesystem） */
  requiresFolder?: boolean
  /** 本机服务：npx 包参数（不含 -y），例如 ['@modelcontextprotocol/server-memory'] */
  packageArgs?: string[]
  /** 本机服务需要 npx / Node.js */
  requiresNpx: boolean
  /** 连接测试超时（本机首次运行可能需要下载，给足时间） */
  timeoutMs: number
  docsUrl: string
  docsLabel: string
  notes?: string[]
}

export interface ConnectorRuntimeStatus {
  platform: string
  npx: { available: boolean; version?: string }
  /** 检测失败时给用户的可读提示 */
  note?: string
}

export const CONNECTOR_CATALOG: readonly ConnectorCatalogEntry[] = [
  {
    id: 'github-remote',
    name: 'github',
    label: 'GitHub',
    vendor: 'GitHub 官方',
    description: '搜索仓库、读取 Issue / PR、查看代码与提交。',
    detail: '通过 GitHub 官方在线服务连接。需要 GitHub Token，只保存在本机；Morrow 不会把令牌发给模型。',
    category: 'remote',
    transport: 'http',
    official: true,
    url: 'https://api.githubcopilot.com/mcp/',
    headerKey: 'Authorization',
    requiresToken: true,
    tokenLabel: 'GitHub Token',
    tokenPlaceholder: 'github_pat_… 或 ghp_…',
    tokenHint: '建议只授予需要的仓库和只读权限；令牌会加密保存在本机。',
    requiresNpx: false,
    timeoutMs: 30_000,
    docsUrl: 'https://github.com/github/github-mcp-server',
    docsLabel: 'GitHub MCP 文档',
    notes: ['地址来自 GitHub 官方；如果组织禁用了远程 MCP，请改用 GitHub 官方提供的其他安装方式。']
  },
  {
    id: 'linear-remote',
    name: 'linear',
    label: 'Linear',
    vendor: 'Linear 官方',
    description: '查看与创建 Issue、项目与团队动态。',
    detail: '通过 Linear 官方在线服务连接。使用 API Key，无需在本机安装服务。',
    category: 'remote',
    transport: 'http',
    official: true,
    url: 'https://mcp.linear.app/mcp',
    headerKey: 'Authorization',
    requiresToken: true,
    tokenLabel: 'Linear API Key',
    tokenPlaceholder: 'lin_api_…',
    tokenHint: '在 Linear 的 Settings → API 创建个人 API Key；只保存在本机。',
    requiresNpx: false,
    timeoutMs: 30_000,
    docsUrl: 'https://linear.app/docs/mcp',
    docsLabel: 'Linear MCP 文档'
  },
  {
    id: 'filesystem-local',
    name: 'filesystem',
    label: '文件系统',
    vendor: 'MCP 官方参考服务',
    description: '让 Morrow 通过 MCP 读写你指定的一个文件夹。',
    detail: '官方 filesystem 参考服务。安装时选择一个文件夹，Morrow 只会把该文件夹作为服务参数，不会自动扩大范围。',
    category: 'local',
    transport: 'stdio',
    official: true,
    requiresToken: false,
    requiresFolder: true,
    packageArgs: ['@modelcontextprotocol/server-filesystem'],
    requiresNpx: true,
    timeoutMs: 120_000,
    docsUrl: 'https://github.com/modelcontextprotocol/servers/tree/main/src/filesystem',
    docsLabel: 'filesystem 文档',
    notes: ['需要电脑已安装 Node.js。首次安装会下载服务，可能需要一两分钟。']
  },
  {
    id: 'memory-local',
    name: 'memory',
    label: '长期记忆',
    vendor: 'MCP 官方参考服务',
    description: '一份由本地 MCP 服务保存的长期知识图谱。',
    detail: '官方 memory 参考服务，数据只保存在本机。与 Morrow 自带的「记忆中心」不同：这是给 Agent 调用的独立 MCP 工具。',
    category: 'local',
    transport: 'stdio',
    official: true,
    requiresToken: false,
    packageArgs: ['@modelcontextprotocol/server-memory'],
    requiresNpx: true,
    timeoutMs: 120_000,
    docsUrl: 'https://github.com/modelcontextprotocol/servers/tree/main/src/memory',
    docsLabel: 'memory 文档',
    notes: ['需要电脑已安装 Node.js。']
  },
  {
    id: 'sequential-local',
    name: 'sequential-thinking',
    label: '顺序思考',
    vendor: 'MCP 官方参考服务',
    description: '把复杂问题拆成可检查的思考步骤。',
    detail: '官方 sequential-thinking 参考服务，适合需要显式推理链的任务。',
    category: 'local',
    transport: 'stdio',
    official: true,
    requiresToken: false,
    packageArgs: ['@modelcontextprotocol/server-sequential-thinking'],
    requiresNpx: true,
    timeoutMs: 120_000,
    docsUrl: 'https://github.com/modelcontextprotocol/servers/tree/main/src/sequentialthinking',
    docsLabel: 'sequential-thinking 文档',
    notes: ['需要电脑已安装 Node.js。']
  },
  {
    id: 'notion-local',
    name: 'notion',
    label: 'Notion',
    vendor: 'Notion 官方',
    description: '搜索、读取和编辑 Notion 页面与数据库。',
    detail: 'Notion 官方本机 MCP 服务。安装后把你的 Integration Token 填入环境变量；记得在 Notion 中把目标页面共享给这个 Integration。',
    category: 'local',
    transport: 'stdio',
    official: true,
    requiresToken: true,
    tokenLabel: 'Notion Integration Token',
    tokenPlaceholder: 'secret_… 或 ntn_…',
    tokenHint: '在 Notion 的 Integrations 页面创建内部集成并复制 Token；它只保存在本机。',
    envKey: 'NOTION_TOKEN',
    packageArgs: ['@notionhq/notion-mcp-server'],
    requiresNpx: true,
    timeoutMs: 120_000,
    docsUrl: 'https://github.com/makenotion/notion-mcp-server',
    docsLabel: 'Notion MCP 文档',
    notes: ['需要电脑已安装 Node.js。', '安装前请在 Notion 中把相关页面授权给这个 Integration。']
  },
  {
    id: 'playwright-local',
    name: 'playwright',
    label: 'Playwright',
    vendor: 'Microsoft 官方',
    description: '用 Playwright 打开浏览器、截图、点击与读取页面。',
    detail: 'Microsoft 官方 Playwright MCP。与 Morrow 自带浏览器不同：它通过 MCP 工具提供更完整的网页自动化能力。',
    category: 'local',
    transport: 'stdio',
    official: true,
    requiresToken: false,
    packageArgs: ['@playwright/mcp@latest'],
    requiresNpx: true,
    timeoutMs: 120_000,
    docsUrl: 'https://github.com/microsoft/playwright-mcp',
    docsLabel: 'Playwright MCP 文档',
    notes: ['需要电脑已安装 Node.js；首次运行可能还需要下载浏览器组件。']
  },
  {
    id: 'context7-local',
    name: 'context7',
    label: 'Context7 文档',
    vendor: 'Upstash 社区',
    description: '查询各类开源库的最新文档与代码示例。',
    detail: 'Context7 的本地 MCP 服务。适合查库文档；安装会运行社区维护的服务，请只在你信任的电脑上使用。',
    category: 'local',
    transport: 'stdio',
    official: false,
    requiresToken: false,
    packageArgs: ['@upstash/context7-mcp'],
    requiresNpx: true,
    timeoutMs: 120_000,
    docsUrl: 'https://github.com/upstash/context7',
    docsLabel: 'Context7 文档',
    notes: ['需要电脑已安装 Node.js。', '这是社区服务，不是 Morrow 官方内置工具。']
  }
] as const

export function findCatalogEntry(id: string): ConnectorCatalogEntry | null {
  return CONNECTOR_CATALOG.find((entry) => entry.id === id) ?? null
}

/**
 * 目录里本机 MCP 服务的启动命令构造（纯函数，可在单元测试覆盖）。
 * Windows 上 npx 是 .cmd，必须通过 cmd.exe 启动；目录参数带空格时需要加引号。
 */

export interface LocalNpxInvocation {
  command: string
  args: string[]
}

export function quoteCmdToken(value: string): string {
  if (!/[\s"&|<>^()%!]/.test(value)) return value
  return `"${value.replace(/"/g, '""')}"`
}

export function buildLocalNpxInvocation(
  packageArgs: string[],
  folder: string | null | undefined,
  platform: string,
  comspec?: string
): LocalNpxInvocation {
  const fullArgs = ['-y', ...packageArgs, ...(folder ? [folder] : [])]
  if (platform === 'win32') {
    return {
      command: comspec || 'cmd.exe',
      args: ['/d', '/s', '/c', ['npx', ...fullArgs].map(quoteCmdToken).join(' ')]
    }
  }
  return { command: 'npx', args: fullArgs }
}

export interface ResearchDepthConfig {
  label: string
  description: string
  maxRounds: number
  minSources: number
}

export const RESEARCH_DEPTHS: Record<ResearchDepth, ResearchDepthConfig> = {
  quick: {
    label: '快速',
    description: '2 轮检索，至少 4 个独立来源；适合快速确认一件事。',
    maxRounds: 2,
    minSources: 4
  },
  standard: {
    label: '标准',
    description: '4 轮检索，至少 10 个独立来源；适合一般调研与对比。',
    maxRounds: 4,
    minSources: 10
  },
  deep: {
    label: '深入',
    description: '6 轮检索，至少 20 个独立来源；适合需要交叉验证的重要判断。',
    maxRounds: 6,
    minSources: 20
  }
}

export function normalizeResearchDepth(value: unknown): ResearchDepth {
  return value === 'quick' || value === 'deep' ? value : 'standard'
}

export function createResearchState(
  topic: string,
  depth: ResearchDepth,
  now: number = Date.now(),
  options: { status?: 'planning' | 'searching'; plan?: string } = {}
): ResearchState {
  const config = RESEARCH_DEPTHS[depth]
  return {
    topic: topic.trim().slice(0, 500) || '未命名研究',
    depth,
    status: options.status ?? 'searching',
    round: 1,
    maxRounds: config.maxRounds,
    minSources: config.minSources,
    sourceCount: 0,
    startedAt: now,
    updatedAt: now,
    ...(options.plan ? { plan: options.plan.slice(0, 20_000) } : {})
  }
}

export interface ResearchSource {
  url: string
  title: string
}

/** 用户确认计划后开始检索的输入。 */
export interface ResearchStartInput {
  plan: string
  depth?: ResearchDepth
}

/** 独立来源的归一化键：忽略 hash、末尾斜杠、UTM 跟踪参数与主机大小写。 */
function sourceKey(raw: string): string | null {
  try {
    const url = new URL(raw)
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null
    url.hash = ''
    url.hostname = url.hostname.toLowerCase()
    if (url.pathname.length > 1) url.pathname = url.pathname.replace(/\/+$/, '')
    for (const key of [...url.searchParams.keys()]) {
      if (/^utm_/i.test(key)) url.searchParams.delete(key)
    }
    return url.toString()
  } catch {
    return null
  }
}

/** 从消息中的 web_search / web_fetch 成功结果收集独立来源（按归一化 URL 去重）。 */
export function collectResearchSources(messages: ChatMessage[], since = 0): ResearchSource[] {
  const seen = new Set<string>()
  const sources: ResearchSource[] = []
  const add = (url: unknown, title: unknown): void => {
    if (typeof url !== 'string') return
    const key = sourceKey(url)
    if (!key || seen.has(key)) return
    seen.add(key)
    sources.push({ url, title: typeof title === 'string' && title ? title : url })
  }
  for (const message of messages) {
    if (message.createdAt < since) continue
    for (const block of message.content) {
      if (block.type !== 'tool_use' || block.status !== 'success') continue
      const meta = block.result?.meta as Record<string, unknown> | null | undefined
      if (block.name === 'web_search') {
        const raw = meta && Array.isArray(meta.sources) ? meta.sources : []
        for (const item of raw as Array<Record<string, unknown>>) add(item.url, item.title)
      } else if (block.name === 'web_fetch' && meta) {
        add(meta.finalUrl ?? meta.requestedUrl, meta.title)
      }
    }
  }
  return sources
}

function assistantTextSince(messages: ChatMessage[], since: number): string {
  const chunks: string[] = []
  for (const message of messages) {
    if (message.role !== 'assistant' || message.createdAt < since) continue
    for (const block of message.content) {
      if (block.type === 'text') chunks.push(block.text)
    }
  }
  return chunks.join('\n')
}

/** 一条消息/成品是否具备「带来源章节 + 至少两个链接」的报告结构。 */
function hasSourceEvidence(text: string, allowedSources?: ReadonlySet<string>): boolean {
  if (!text) return false
  const links = text.match(/https?:\/\/[^\s)\]>"']+/g) ?? []
  const cited = new Set<string>()
  for (const raw of links) {
    const key = sourceKey(raw)
    if (!key) continue
    if (allowedSources && !allowedSources.has(key)) continue
    cited.add(key)
  }
  if (cited.size < 2) return false
  return /(?:^|\n)\s{0,3}(?:#{1,6}\s*)?(?:\*\*)?\s*(?:参考来源|参考資料|参考资料|来源|sources?|references?)\s*(?:\*\*)?\s*[:：]?\s*(?=\n|$)/i.test(
    text
  )
}

/** 最终报告：有研究/报告标题的文本成品，或正文具备来源章节与两个可核对链接的成品/回复。 */
export function hasResearchReport(
  messages: ChatMessage[],
  artifacts: Artifact[],
  startedAt: number,
  sources: ResearchSource[] = []
): { present: boolean; artifactId?: string } {
  // 引用必须能回到真实搜索/读取到的来源。只数「文本里有两个 URL」会让编造的
  // 链接也通过完成门槛；这里用 collectResearchSources 的归一化结果做交叉核对。
  const allowedSources = new Set(sources.map((source) => sourceKey(source.url)).filter((key): key is string => Boolean(key)))
  const artifact = [...artifacts]
    .reverse()
    .find(
      (item) =>
        item.updatedAt >= startedAt &&
        (item.kind === 'markdown' || item.kind === 'html' || item.kind === 'text') &&
        (/研究|报告|research|report/i.test(item.title) || hasSourceEvidence(item.content ?? '', allowedSources))
    )
  if (artifact) return { present: true, artifactId: artifact.id }
  return { present: hasSourceEvidence(assistantTextSince(messages, startedAt), allowedSources) }
}

export interface ResearchDecision {
  status: 'searching' | 'completed' | 'stopped'
  sourceCount: number
  gap?: string
  artifactId?: string
  followUpPrompt?: string
}

/**
 * 每轮结束后的判断：
 * - 来源与报告都达标 → completed；
 * - 还有轮次 → searching + 下一轮补查指令；
 * - 到上限 → stopped（如实说明差多少，不伪装成已完成）。
 */
export function decideResearchNextStep(
  state: ResearchState,
  messages: ChatMessage[],
  artifacts: Artifact[]
): ResearchDecision {
  const sources = collectResearchSources(messages, state.startedAt)
  const sourceCount = sources.length
  const report = hasResearchReport(messages, artifacts, state.startedAt, sources)
  if (sourceCount >= state.minSources && report.present) {
    return {
      status: 'completed',
      sourceCount,
      ...(report.artifactId ? { artifactId: report.artifactId } : {})
    }
  }
  const missing: string[] = []
  if (sourceCount < state.minSources) missing.push(`独立来源 ${sourceCount}/${state.minSources}`)
  if (!report.present) missing.push('还缺一份带引用来源的研究报告')
  const gap = missing.join('；')
  if (state.round >= state.maxRounds) {
    return {
      status: 'stopped',
      sourceCount,
      gap: `已到研究轮次上限（${state.round}/${state.maxRounds}）：${gap}。可以继续发送消息再研究一轮。`,
      ...(report.artifactId ? { artifactId: report.artifactId } : {})
    }
  }
  const nextRound = state.round + 1
  return {
    status: 'searching',
    sourceCount,
    gap,
    followUpPrompt: [
      `继续这项深度研究（第 ${nextRound}/${state.maxRounds} 轮）。当前 ${gap}。`,
      state.steer ? `用户补充要求（必须纳入本轮）：${state.steer}` : '',
      '请按要求补查：',
      '1. 换 2-3 组不同角度的关键词再搜索，不要重复已经用过的来源；',
      '2. 用 web_fetch 阅读至少 2 个新来源，核对关键事实与日期；',
      '3. 区分事实、推断和未知，把分歧写清楚；',
      '4. 最后更新一份完整的 Markdown 研究报告，用 open_artifact 打开；每条结论保留 [编号] 和 URL。',
      '不要向用户提问。'
    ]
      .filter((line) => line !== '')
      .join('\n')
  }
}

/** 研究模式系统提示段（运行时状态由主进程注入）。 */
export function buildResearchPromptSection(state: ResearchState): string {
  const config = RESEARCH_DEPTHS[state.depth]
  return [
    '## 深度研究模式',
    `- 研究主题：${state.topic}`,
    `- 深度：${config.label}（最多 ${state.maxRounds} 轮检索，至少 ${state.minSources} 个独立来源）`,
    `- 当前轮次：第 ${state.round}/${state.maxRounds} 轮；已记录的独立来源：${state.sourceCount}/${state.minSources}`,
    state.gap ? `- 上一轮缺口：${state.gap}` : '',
    state.plan ? `\n## 已确认的研究计划\n${state.plan}` : '',
    state.steer ? `\n## 用户补充要求（本轮必须优先处理）\n${state.steer}` : '',
    '',
    '工作方式：',
    '1. 先拆出 3-5 个需要查清的子问题，用 todo_write 记录；',
    '2. 每一轮至少做 2 次不同关键词的 web_search，覆盖不同角度；对关键来源用 web_fetch 读正文；',
    '3. 只引用实际搜索或读取过的 URL；不得编造来源、标题、日期或数字；',
    '4. 交叉核对：同一事实尽量有 2 个独立来源；不一致时把分歧和各自出处写出来；',
    '5. 明确区分「已核实的事实」「基于资料的推断」「仍未知/需要更新」；',
    '6. 最终用 Markdown 写研究报告：标题、摘要、关键结论（每条带 [n]）、证据与分歧、关键数据/时间线、局限、参考来源（[n] 标题 + URL）；',
    '7. 报告用 open_artifact（kind=markdown）放到画布上；',
    '8. 不修改任何文件、不运行命令、不调用 MCP；不需要向用户提问，缺信息就如实写进「局限」。',
    state.plan ? '9. 严格遵守已确认的研究计划；如需偏离，先在报告里说明原因。' : '',
    '',
    '如果本轮结束时来源或报告仍不完整，系统会自动发起下一轮补查；你只需把当前这一轮做扎实。'
  ]
    .filter((line) => line !== '')
    .join('\n')
}

/** 计划阶段：只生成可审阅的计划，不检索、不写报告。 */
export function buildResearchPlanPrompt(state: ResearchState): string {
  const config = RESEARCH_DEPTHS[state.depth]
  return [
    '## 深度研究：制定计划阶段',
    '你现在的唯一任务是制定研究计划。不要调用任何工具，不要开始搜索，也不要写最终报告。',
    '',
    `用户的研究主题：${state.topic}`,
    `研究深度：${config.label}（最多 ${config.maxRounds} 轮检索，至少 ${config.minSources} 个独立来源）`,
    '',
    '请输出一份简洁、可编辑的 Markdown 研究计划，必须包含：',
    '1. `# 研究计划：<主题>` 标题；',
    '2. `## 研究目标`：一句话说明最终要回答什么；',
    '3. `## 范围与假设`：时间范围、地域、对象、必要的边界；',
    '4. `## 子问题`：4-6 个可检索、可验证的问题；',
    '5. `## 检索策略`：关键词方向、优先来源类型、需要交叉核对的关键事实；',
    '6. `## 报告结构`：摘要、关键结论、证据与分歧、时间线/数据、局限、参考来源；',
    '7. `## 需要确认`：只列出真正影响结论的 0-3 个未知项，供用户修改。',
    '',
    '要求：不要编造事实或来源；用简体中文；控制在一页内。用户会直接编辑这份计划，然后开始研究。'
  ].join('\n')
}
// 定时任务：共享的调度规则、校验与展示文案。

export type ScheduleKind = 'once' | 'daily' | 'weekly'

export type ScheduledPermission = 'read-only' | 'auto'

export type ScheduledTaskStatus = 'never' | 'running' | 'success' | 'error' | 'stopped' | 'missed'

export interface ScheduleSpec {
  kind: ScheduleKind
  /** 本地时间 HH:mm（24 小时制） */
  time: string
  /** once：本地日期 YYYY-MM-DD */
  date?: string
  /** weekly：0=周日 … 6=周六 */
  weekday?: number
}

export interface ScheduledTask {
  id: string
  title: string
  prompt: string
  schedule: ScheduleSpec
  /** 绑定的工作区；null = 不绑定文件夹 */
  workspace: string | null
  permissionMode: ScheduledPermission
  enabled: boolean
  createdAt: number
  updatedAt: number
  /** 下一次自动执行时间；暂停/一次性已执行后为 null */
  nextRunAt: number | null
  /**
   * 期望产物（相对工作区的路径）。
   *
   * 定时任务最大的风险是无人值守：模型回一句「已完成」就被记成 success，
   * 直到用户真需要这份周报时才发现 out/ 下没有文件，而 nextRunAt 已经推进、
   * 不会再补跑。声明了 expect 的任务，成功判定前会真的去核这些文件是否存在、
   * 非空、且是本次运行之后写的。不填则维持原行为（只判技术性完成）。
   */
  expect?: string[]
  lastRunAt: number | null
  lastStatus: ScheduledTaskStatus
  lastError?: string
  lastSessionId?: string
}

export interface ScheduledTaskInput {
  title: string
  prompt: string
  schedule: ScheduleSpec
  workspace: string | null
  permissionMode: ScheduledPermission
  enabled: boolean
}

export const SCHEDULE_MAX_TASKS = 50

export const SCHEDULE_MAX_TITLE_CHARS = 80

export const SCHEDULE_MAX_PROMPT_CHARS = 20_000

/** 应用重启后，错过不超过这个时间的任务会补跑一次。 */
export const SCHEDULE_CATCHUP_MS = 60 * 60 * 1000

/** 单次自动运行的最长等待（防止提问/挂起占住队列）。 */
export const SCHEDULE_RUN_TIMEOUT_MS = 30 * 60 * 1000

export const WEEKDAY_LABELS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'] as const

export function isScheduleKind(value: unknown): value is ScheduleKind {
  return value === 'once' || value === 'daily' || value === 'weekly'
}

export function isScheduledPermission(value: unknown): value is ScheduledPermission {
  return value === 'read-only' || value === 'auto'
}

function parseTime(value: string): { hours: number; minutes: number } | null {
  const match = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(value.trim())
  if (!match) return null
  return { hours: Number(match[1]), minutes: Number(match[2]) }
}

function parseDate(value: string): { year: number; month: number; day: number } | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim())
  if (!match) return null
  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  const check = new Date(year, month - 1, day)
  if (check.getFullYear() !== year || check.getMonth() !== month - 1 || check.getDate() !== day) return null
  return { year, month, day }
}

function atTime(base: Date, hours: number, minutes: number): Date {
  const next = new Date(base.getTime())
  next.setHours(hours, minutes, 0, 0)
  return next
}

/**
 * 计算下一次执行时间（本地时区）。
 * - once：日期+时间必须存在；返回时间可能早于 from，调用方据此给出「已过去」错误。
 * - daily：今天该时刻已过则明天。
 * - weekly：本周该星期几已过则下周。
 * 返回 null 表示规则本身无效。
 */
export function computeNextRun(spec: ScheduleSpec, from: number = Date.now()): number | null {
  const time = parseTime(spec.time)
  if (!time) return null
  const base = new Date(from)
  if (spec.kind === 'once') {
    if (!spec.date) return null
    const date = parseDate(spec.date)
    if (!date) return null
    const target = new Date(date.year, date.month - 1, date.day, time.hours, time.minutes, 0, 0)
    return target.getTime()
  }
  if (spec.kind === 'daily') {
    const target = atTime(base, time.hours, time.minutes)
    if (target.getTime() <= from) target.setDate(target.getDate() + 1)
    return target.getTime()
  }
  if (spec.kind === 'weekly') {
    if (typeof spec.weekday !== 'number' || !Number.isInteger(spec.weekday) || spec.weekday < 0 || spec.weekday > 6) {
      return null
    }
    const target = atTime(base, time.hours, time.minutes)
    let delta = (spec.weekday - target.getDay() + 7) % 7
    if (delta === 0 && target.getTime() <= from) delta = 7
    target.setDate(target.getDate() + delta)
    return target.getTime()
  }
  return null
}

/** 校验并规范化调度规则；不合法时抛出可直接展示给用户的中文错误。 */
export function validateScheduleSpec(spec: ScheduleSpec, from: number = Date.now()): {
  spec: ScheduleSpec
  nextRunAt: number
} {
  if (!spec || !isScheduleKind(spec.kind)) throw new Error('请选择执行频率。')
  if (!parseTime(spec.time)) throw new Error('时间格式不对，应为 HH:mm。')
  const normalized: ScheduleSpec = { kind: spec.kind, time: spec.time.trim() }
  if (spec.kind === 'once') {
    if (!spec.date || !parseDate(spec.date)) throw new Error('请选择一个有效日期。')
    normalized.date = spec.date
    const next = computeNextRun(normalized, from)
    if (next === null) throw new Error('执行时间不合法。')
    if (next <= from + 5_000) throw new Error('一次性任务的时间需要晚于现在。')
    return { spec: normalized, nextRunAt: next }
  }
  if (spec.kind === 'weekly') {
    if (typeof spec.weekday !== 'number' || !Number.isInteger(spec.weekday) || spec.weekday < 0 || spec.weekday > 6) {
      throw new Error('请选择星期几。')
    }
    normalized.weekday = spec.weekday
  }
  const next = computeNextRun(normalized, from)
  if (next === null) throw new Error('执行时间不合法。')
  return { spec: normalized, nextRunAt: next }
}

/** 「每天 09:00」「每周一 09:00」「10月22日 09:00 · 一次」 */
export function describeSchedule(spec: ScheduleSpec, options: { withOnceSuffix?: boolean } = {}): string {
  const time = spec.time
  if (spec.kind === 'daily') return `每天 ${time}`
  if (spec.kind === 'weekly') {
    const weekday = typeof spec.weekday === 'number' ? WEEKDAY_LABELS[spec.weekday] ?? '' : ''
    return weekday ? `每${weekday} ${time}` : `每周 ${time}`
  }
  const date = spec.date ? parseDate(spec.date) : null
  const label = date ? `${date.month}月${date.day}日 ${time}` : `一次 ${time}`
  return options.withOnceSuffix === false ? label : `${label} · 一次`
}

/** 下一次执行的简短中文描述；用于列表与状态条。 */
export function describeNextRun(nextRunAt: number | null, now: number = Date.now()): string {
  if (nextRunAt === null) return '未安排'
  const date = new Date(nextRunAt)
  const today = new Date(now)
  const startOfToday = new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime()
  const startOfTarget = new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime()
  const dayDiff = Math.round((startOfTarget - startOfToday) / 86_400_000)
  const hh = String(date.getHours()).padStart(2, '0')
  const mm = String(date.getMinutes()).padStart(2, '0')
  const time = `${hh}:${mm}`
  if (nextRunAt <= now) return '即将执行'
  const diff = nextRunAt - now
  if (diff < 60_000) return '不到 1 分钟后'
  if (dayDiff === 0) return `今天 ${time}`
  if (dayDiff === 1) return `明天 ${time}`
  if (dayDiff > 1 && dayDiff < 7) return `${dayDiff} 天后 ${time}`
  return `${date.getMonth() + 1}月${date.getDate()}日 ${time}`
}

export function describeLastStatus(status: ScheduledTaskStatus): string {
  switch (status) {
    case 'never':
      return '还没运行'
    case 'running':
      return '正在运行'
    case 'success':
      return '上次成功'
    case 'error':
      return '上次失败'
    case 'stopped':
      return '上次已停止'
    case 'missed':
      return '上次错过'
  }
}
/** 任务经验（自动记忆）与记忆中心事件的共享契约。 */
export type EpisodeOutcome = 'completed' | 'failed'

export type MemoryImportance = 1 | 2 | 3

export type MemoryEmbeddingMode = 'model' | 'vector'

export interface MemoryEmbeddingStatus {
  mode: MemoryEmbeddingMode
  label: string
  model: string
  dimensions: number
}

export interface LocalModelServiceCandidate {
  id: string
  label: string
  protocol: 'ollama' | 'openai'
  baseUrl: string
}

export interface TaskEpisode {
  id: string
  scope: 'project' | 'global'
  workspace: string | null
  title: string
  /** 当时用户想完成什么 */
  intent: string
  /** 任务结果摘要（不是完整对话） */
  summary: string
  outcome: EpisodeOutcome
  /** 成员/工具名称（去重，最多 12 个） */
  tools: string[]
  /** 改动或产出文件（相对工作区，最多 12 个） */
  files: string[]
  tags: string[]
  /** 1–3 星；越高越优先保留和检索 */
  importance: MemoryImportance
  /** 最近一次被带入对话的时间 */
  lastUsedAt: number
  /** 被带入对话的次数 */
  useCount: number
  sourceSessionId: string
  sourceSessionTitle: string
  sourceMessageId: string
  createdAt: number
  updatedAt: number
  enabled: boolean
}

export interface EpisodeStats {
  scope: 'project' | 'global'
  workspace: string | null
  total: number
  enabled: number
  limit: number
  /** 超出上限后累计自动淘汰的条数 */
  forgotten: number
  embedding?: MemoryEmbeddingStatus
}

export interface EpisodeListResult {
  entries: TaskEpisode[]
  stats: EpisodeStats
  /** 条目 id → 0–1 相关度；仅在带查询时返回 */
  relevance?: Record<string, number>
  embedding?: MemoryEmbeddingStatus
}

export interface EpisodeInjection {
  text: string
  usedTokens: number
  limitTokens: number
  totalEnabled: number
  included: number
  embedding?: MemoryEmbeddingStatus
}

export const EPISODE_CHANGED_EVENT = 'feature:memory:episodes-changed'

export interface ToolCatalogEntry {
  name: string
  description: string
  category: 'read' | 'write' | 'exec' | 'meta'
  risk: 'low' | 'medium' | 'high'
  domain: string
  approval: string
}
export const MEMORY_CHANGED_EVENT = 'feature:memory:changed'

/**
 * 自进化建议（记忆中心）：任务后复盘产出的可采纳改进。
 *
 * 设计取舍：
 * - 建议只是候选，用户点「采纳」后才写入记忆或技能库；
 * - 每条建议都带来源会话、置信度和过期时间，方便复盘与清理；
 * - 一次只保留少量待处理建议，避免把记忆中心变成通知中心。
 */
export type EvolutionMemoryScope = 'project' | 'global'

export type EvolutionKind = 'memory' | 'skill'

export type EvolutionAction = 'create' | 'update'

export type EvolutionStatus = 'pending' | 'applied' | 'ignored'

export interface EvolutionSuggestion {
  id: string
  kind: EvolutionKind
  action: EvolutionAction
  /** 列表中的短标题；记忆为一句概括，技能为 kebab-case 技能名 */
  title: string
  /** 一句话说明这条建议会改变什么 */
  summary: string
  /** 为什么值得保留（来自对话里的纠正、失败重试或可复用流程） */
  rationale: string
  /** 0–1；低于阈值的建议不会入库 */
  confidence: number
  status: EvolutionStatus
  /** 记忆目标范围；技能建议为 null */
  scope: EvolutionMemoryScope | null
  /** 项目记忆的目标工作区；全局记忆/技能为 null */
  workspace: string | null
  /** 来源会话的工作区，用于展示上下文 */
  sourceWorkspace: string | null
  /** 记忆正文，或完整 SKILL.md（含 frontmatter） */
  content: string
  /** 记忆标签 */
  tags: string[]
  /** update 时的目标记忆 id 或技能 id */
  targetId: string | null
  sourceSessionId: string
  sourceSessionTitle: string
  createdAt: number
  updatedAt: number
  expiresAt: number
  appliedAt?: number
  appliedTarget?: string
}

export interface EvolutionListResult {
  suggestions: EvolutionSuggestion[]
  pending: number
  lastReviewedAt: number | null
}

export type EvolutionSkipReason =
  | 'disabled'
  | 'temporary'
  | 'demo'
  | 'research'
  | 'unattended'
  | 'no-session'
  | 'no-model'
  | 'running'
  | 'no-signal'
  | 'cooldown'
  | 'pending-limit'
  | 'empty'
  | 'timeout'

export interface EvolutionReviewResult {
  suggestions: EvolutionSuggestion[]
  /** 本次新写入的候选数量（更新已有候选不计入） */
  created: number
  reviewedAt: number | null
  skipped?: EvolutionSkipReason
  message?: string
}

export interface EvolutionAppliedTarget {
  kind: EvolutionKind
  id: string
  /** 给用户看的名称（记忆摘要 / 技能名） */
  label: string
}

export interface EvolutionApplyResult {
  suggestion: EvolutionSuggestion
  target: EvolutionAppliedTarget
}

export const EVOLUTION_MIN_CONFIDENCE = 0.7

export const EVOLUTION_MAX_SUGGESTIONS_PER_REVIEW = 3

export const EVOLUTION_MAX_PENDING = 6

export const EVOLUTION_EXPIRES_MS = 14 * 24 * 60 * 60 * 1000

export const EVOLUTION_REVIEW_COOLDOWN_MS = 10 * 60 * 1000

export const EVOLUTION_MAX_CONTENT_CHARS = 20_000

export const EVOLUTION_MAX_SUMMARY_CHARS = 300

export const EVOLUTION_MAX_TITLE_CHARS = 80

export const EVOLUTION_MAX_RATIONALE_CHARS = 600

export const EVOLUTION_MAX_STORE_BYTES = 2 * 1024 * 1024

export const EVOLUTION_CHANGED_EVENT = 'feature:evolution:changed'

export const EVOLUTION_SKIP_LABEL: Record<EvolutionSkipReason, string> = {
  disabled: '自动检查已关闭',
  temporary: '临时对话不参与检查',
  demo: '演示对话不参与检查',
  research: '研究任务暂不生成建议',
  unattended: '无人值守任务不生成建议',
  'no-session': '还没有可以检查的对话',
  'no-model': '还没有连接可用的模型',
  running: '任务结束后再检查',
  'no-signal': '这次没有发现值得长期保留的内容',
  cooldown: '本轮刚刚检查过，稍后再试',
  'pending-limit': '待处理建议已满，先处理已有建议',
  empty: '对话内容太少，暂时无法检查',
  timeout: '检查超时，稍后再试'
}
/** 内置斜杠命令名。自定义命令与它们重名时不会出现在菜单，避免静默覆盖内置行为。 */
export const RESERVED_COMMAND_NAMES: ReadonlySet<string> = new Set([
  'new',
  'temp',
  'demo',
  'plan',
  'settings',
  'btw',
  'super-agent',
  'goal',
  'init',
  'clear',
  'rewind',
  'export',
  'export-json',
  'usage',
  'compact',
  'git',
  'research'
])

/** `/init` 模板：渲染层与主进程共用的提示词，避免两处文案漂移。 */
export const INIT_RULES_PROMPT = [
  '请先只读分析当前工作区，然后创建或更新项目规则文件 AGENTS.md。',
  '',
  '分析内容：目录结构、README/文档、package.json 或构建脚本、已有测试与代码约定。',
  'AGENTS.md 使用简体中文，包含：',
  '1. 项目概述（这是什么、给谁用）',
  '2. 目录结构与关键文件',
  '3. 常用命令（安装依赖、开发、构建、测试、lint）',
  '4. 代码风格与协作约定',
  '5. 注意事项（不要改哪些文件、环境要求）',
  '',
  '如果工作区已有规则文件（AGENTS.md / CLAUDE.md / MORROW.md，含 .morrow/ 下的），先读取并在现有文件上补充更新，不要新建重复文件、不要删除已有约定。',
  '只修改规则文件，不要改动其他文件；写文件会按当前权限模式请求我批准。完成后用几句话说明你写了什么。'
].join('\n')

/** 自定义斜杠命令模板展开：支持 $ARGUMENTS 与 $1..$9；没有占位符时把参数附在末尾。 */
export function expandCustomCommand(template: string, rawArgs: string): string {
  const args = rawArgs.trim()
  const positional = args ? args.split(/\s+/) : []
  const hasPlaceholder = /\$ARGUMENTS|\$[1-9](?!\d)/.test(template)
  const expanded = template.replace(/\$ARGUMENTS|\$([1-9])(?!\d)/g, (match, digit?: string) => {
    if (match === '$ARGUMENTS') return args
    return positional[Number(digit) - 1] ?? ''
  })
  if (!hasPlaceholder && args) return `${expanded.trimEnd()}\n\n${args}`.trim()
  return expanded.trim()
}

/**
 * Morrow 实际支持的键盘快捷键清单。
 * 设置 → 快捷键直接渲染这里；新增快捷键时同时更新真实处理器，避免 UI 展示不可用的键。
 */
export interface ShortcutEntry {
  id: string
  keys: string
  label: string
  hint?: string
  /** 仅在对应功能开启时可用 */
  requires?: 'islandEnabled'
  /** 发送键跟随设置动态显示 */
  dynamic?: 'sendKey'
}

export interface ShortcutGroup {
  id: string
  label: string
  description?: string
  entries: ShortcutEntry[]
}

export const SHORTCUT_GROUPS: ShortcutGroup[] = [
  {
    id: 'global',
    label: '全局',
    description: '在 Morrow 窗口里生效；新建对话、命令面板、侧栏、设置、终端与桌面伙伴可在上方自定义。',
    entries: [{ id: 'escape', keys: 'Esc', label: '停止生成或关闭弹窗' }]
  },
  {
    id: 'chat',
    label: '对话输入',
    description: '在输入框中生效；发送键跟随「设置 → 回答」。',
    entries: [
      {
        id: 'send',
        keys: 'Enter',
        label: '发送消息',
        hint: '可在设置 → 回答切换为 Ctrl+Enter',
        dynamic: 'sendKey'
      },
      { id: 'newline', keys: 'Shift+Enter', label: '在消息中换行' },
      { id: 'command', keys: '/', label: '打开命令菜单' },
      { id: 'mention', keys: '@', label: '引用文件夹里的文件' }
    ]
  },
  {
    id: 'editor',
    label: '编辑器',
    description: '在画布或文件编辑器聚焦时生效。',
    entries: [
      { id: 'save', keys: 'Ctrl+S', label: '保存当前文件' },
      { id: 'find', keys: 'Ctrl+F', label: '查找' },
      { id: 'undo', keys: 'Ctrl+Z', label: '撤销' },
      { id: 'redo', keys: 'Ctrl+Y', label: '重做' }
    ]
  },
  {
    id: 'files',
    label: '文件树',
    description: '在文件树获得焦点时生效。',
    entries: [
      { id: 'open', keys: 'Enter', label: '打开文件或展开文件夹' },
      { id: 'rename', keys: 'F2', label: '重命名' },
      { id: 'delete', keys: 'Delete', label: '删除' },
      { id: 'navigate', keys: '方向键', label: '在文件之间移动' },
      { id: 'menu', keys: 'Shift+F10', label: '打开右键菜单' }
    ]
  },
  {
    id: 'browser',
    label: '内置浏览器',
    description: '内置浏览器面板显示时生效。',
    entries: [
      { id: 'new-tab', keys: 'Ctrl+T', label: '新建标签页' },
      { id: 'address', keys: 'Ctrl+L', label: '聚焦地址栏' },
      { id: 'close-tab', keys: 'Ctrl+W', label: '关闭当前标签页' },
      { id: 'next-tab', keys: 'Ctrl+Tab', label: '切换到下一个标签页' },
      { id: 'prev-tab', keys: 'Ctrl+Shift+Tab', label: '切换到上一个标签页' }
    ]
  }
]
/** 发送给模型的单张图片上限（压缩/缩放后）；主流视觉接口都按此量级限制。 */
export const ATTACHMENT_IMAGE_MAX_BYTES = 5 * 1024 * 1024

/** 单条用户消息里所有图片的合计上限，避免一次请求塞入几十 MB 视觉输入 */
export const ATTACHMENT_TOTAL_IMAGE_MAX_BYTES = 20 * 1024 * 1024

/** 允许读取并交给渲染层缩放的原始图片上限；超过则只保留元数据。 */
export const ATTACHMENT_IMAGE_SOURCE_MAX_BYTES = 24 * 1024 * 1024

export const ATTACHMENT_TEXT_MAX_BYTES = 512 * 1024

export const ATTACHMENT_TEXT_MAX_CHARS = 120_000

/** 单条用户消息里所有文本附件的合计上限（含多个附件时从前往后分配） */
export const ATTACHMENT_TOTAL_TEXT_MAX_CHARS = 80_000

export const ATTACHMENT_MAX_COUNT = 8

/** 文本编辑器/预览单次最多读入的字节数；超过时只读展示开头并标记截断。 */
export const TEXT_PREVIEW_MAX_BYTES = 8 * 1024 * 1024

export const PDF_PREVIEW_MAX_BYTES = 200 * 1024 * 1024

export const DOCX_PREVIEW_MAX_BYTES = 50 * 1024 * 1024

/** XLSX/PPTX/ODF/EPUB/RTF 内联转换上限 */
export const OFFICE_PREVIEW_MAX_BYTES = 50 * 1024 * 1024

/** ZIP/JAR 列表上限（不解压，仅读中央目录） */
export const ARCHIVE_PREVIEW_MAX_BYTES = 100 * 1024 * 1024

export type FilePreviewKind =
  | 'image'
  | 'pdf'
  | 'docx'
  | 'xlsx'
  | 'pptx'
  | 'document'
  | 'archive'
  | 'audio'
  | 'video'
  | 'unsupported'

export interface FilePreviewMeta {
  path: string
  absolutePath: string
  kind: FilePreviewKind
  mime: string | null
  size: number
  mtimeMs: number
  /** 媒体/PDF 的带权限令牌地址；Office/文档/压缩包没有 */
  url?: string
  note?: string
}

export interface XlsxSheetPreview {
  name: string
  rows: string[][]
  truncated: boolean
}

export interface XlsxPreviewResult {
  sheets: XlsxSheetPreview[]
  warnings: string[]
  size: number
  mtimeMs: number
}

export interface PptxSlidePreview {
  index: number
  title: string
  lines: string[]
}

export interface PptxPreviewResult {
  slides: PptxSlidePreview[]
  warnings: string[]
  size: number
  mtimeMs: number
}

export interface DocumentPreviewResult {
  html: string
  format: string
  warnings: string[]
  size: number
  mtimeMs: number
}

export interface ArchiveEntryPreview {
  name: string
  dir: boolean
  size: number
  compressedSize: number
  date: string | null
}

export interface ArchivePreviewResult {
  entries: ArchiveEntryPreview[]
  total: number
  truncated: boolean
  size: number
  mtimeMs: number
}

/** 可作为聊天图片附件（视觉模型 + Canvas 可稳定解码）的格式 */
const ATTACHMENT_IMAGE_EXTENSIONS = new Set(['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp'])

/** 文件预览可尝试渲染的图片格式；解码失败时 UI 会降级为系统应用打开 */
const PREVIEW_IMAGE_EXTENSIONS = new Set([
  ...ATTACHMENT_IMAGE_EXTENSIONS,
  'jfif', 'apng', 'svg', 'ico', 'avif', 'tif', 'tiff', 'heic', 'heif'
])

const AUDIO_EXTENSIONS = new Set([
  'mp3', 'wav', 'ogg', 'oga', 'm4a', 'm4b', 'aac', 'flac', 'opus',
  'aif', 'aiff', 'aifc', 'amr', 'wma'
])

const VIDEO_EXTENSIONS = new Set([
  'mp4', 'm4v', 'webm', 'ogv', 'mov', 'mkv', 'avi',
  'mpg', 'mpeg', '3gp', '3g2', 'wmv', 'flv', 'ts', 'm2ts'
])

const XLSX_EXTENSIONS = new Set(['xlsx', 'xlsm', 'xltx', 'xltm'])

const PPTX_EXTENSIONS = new Set(['pptx', 'pptm', 'ppsx', 'potx'])

const DOCUMENT_EXTENSIONS = new Set(['rtf', 'odt', 'ods', 'odp', 'epub'])

const ARCHIVE_EXTENSIONS = new Set(['zip', 'jar', 'whl', 'vsix'])

const TABLE_EXTENSIONS = new Set(['csv', 'tsv'])

const MIME_BY_EXTENSION: Record<string, string> = {
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  ogg: 'audio/ogg',
  oga: 'audio/ogg',
  m4a: 'audio/mp4',
  aac: 'audio/aac',
  flac: 'audio/flac',
  opus: 'audio/ogg',
  mp4: 'video/mp4',
  m4v: 'video/mp4',
  webm: 'video/webm',
  ogv: 'video/ogg',
  mov: 'video/quicktime',
  mkv: 'video/x-matroska',
  avi: 'video/x-msvideo',
  pdf: 'application/pdf',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  xlsm: 'application/vnd.ms-excel.sheet.macroEnabled.12',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  pptm: 'application/vnd.ms-powerpoint.presentation.macroEnabled.12',
  rtf: 'application/rtf',
  odt: 'application/vnd.oasis.opendocument.text',
  ods: 'application/vnd.oasis.opendocument.spreadsheet',
  odp: 'application/vnd.oasis.opendocument.presentation',
  epub: 'application/epub+zip',
  zip: 'application/zip',
  jar: 'application/java-archive',
  whl: 'application/zip',
  vsix: 'application/zip',
  jfif: 'image/jpeg',
  tif: 'image/tiff',
  tiff: 'image/tiff',
  heic: 'image/heic',
  heif: 'image/heif',
  avif: 'image/avif',
  ico: 'image/x-icon',
  apng: 'image/apng',
  aif: 'audio/aiff',
  aiff: 'audio/aiff',
  aifc: 'audio/aiff',
  m4b: 'audio/mp4',
  amr: 'audio/amr',
  wma: 'audio/x-ms-wma',
  mpg: 'video/mpeg',
  mpeg: 'video/mpeg',
  '3gp': 'video/3gpp',
  '3g2': 'video/3gpp2',
  wmv: 'video/x-ms-wmv',
  flv: 'video/x-flv',
  ts: 'video/mp2t',
  m2ts: 'video/mp2t',
  srt: 'text/plain',
  vtt: 'text/vtt',
  ass: 'text/plain',
  ics: 'text/calendar',
  diff: 'text/x-diff',
  patch: 'text/x-diff'
}

const EXTENSIONLESS_TEXT_NAMES = new Set([
  'readme', 'license', 'licence', 'notice', 'copying', 'authors', 'changelog',
  'dockerfile', 'makefile', 'procfile', 'gemfile', 'rakefile', 'justfile', 'todo'
])

const DOTFILE_TEXT_NAMES = new Set([
  '.env', '.gitignore', '.npmrc', '.editorconfig', '.dockerignore', '.prettierignore', '.eslintignore'
])

const TEXT_EXTENSIONS = new Set([
  'txt', 'md', 'markdown', 'mdx', 'csv', 'tsv', 'json', 'jsonl', 'yaml', 'yml', 'xml', 'html', 'htm',
  'css', 'scss', 'sass', 'less', 'js', 'mjs', 'cjs', 'ts', 'tsx', 'jsx', 'vue', 'svelte', 'py', 'rb',
  'go', 'rs', 'java', 'kt', 'kts', 'swift', 'cs', 'php', 'c', 'h', 'cpp', 'hpp', 'cc', 'sql', 'sh', 'ps1',
  'bat', 'cmd', 'toml', 'ini', 'conf', 'properties', 'log', 'svg', 'env', 'r', 'lua', 'pl', 'ex', 'exs',
  'tex', 'srt', 'vtt', 'ass', 'ssa', 'ics', 'diff', 'patch', 'graphql', 'gql', 'proto', 'dart', 'scala',
  'groovy', 'gradle', 'cmake', 'mk', 'lock', 'editorconfig'
])

function baseName(nameOrPath: string): string {
  return nameOrPath.replace(/\\/g, '/').split('/').pop() ?? ''
}

export function fileExtension(nameOrPath: string): string {
  const name = baseName(nameOrPath)
  const dot = name.lastIndexOf('.')
  return dot >= 0 ? name.slice(dot + 1).toLowerCase() : ''
}

/** 聊天附件可用的图片格式（raster） */
export function isImageFileName(nameOrPath: string): boolean {
  return ATTACHMENT_IMAGE_EXTENSIONS.has(fileExtension(nameOrPath))
}

/** 文件预览可尝试的图片格式（包含 SVG/TIFF/HEIC 等） */
export function isPreviewImageFileName(nameOrPath: string): boolean {
  return PREVIEW_IMAGE_EXTENSIONS.has(fileExtension(nameOrPath))
}

export function isTextFileName(nameOrPath: string): boolean {
  const name = baseName(nameOrPath).toLowerCase()
  if (name.startsWith('.env')) return true
  if (DOTFILE_TEXT_NAMES.has(name)) return true
  if (!name.includes('.') && EXTENSIONLESS_TEXT_NAMES.has(name)) return true
  return TEXT_EXTENSIONS.has(fileExtension(name))
}

export function imageMediaTypeFor(nameOrPath: string): string | null {
  const ext = fileExtension(nameOrPath)
  if (!ATTACHMENT_IMAGE_EXTENSIONS.has(ext)) return null
  if (ext === 'jpg' || ext === 'jpeg') return 'image/jpeg'
  return `image/${ext}`
}

export function isPdfFileName(nameOrPath: string): boolean {
  return fileExtension(nameOrPath) === 'pdf'
}

export function isDocxFileName(nameOrPath: string): boolean {
  return fileExtension(nameOrPath) === 'docx'
}

export function isAudioFileName(nameOrPath: string): boolean {
  return AUDIO_EXTENSIONS.has(fileExtension(nameOrPath))
}

export function isVideoFileName(nameOrPath: string): boolean {
  const ext = fileExtension(nameOrPath)
  // .ts 默认视为 TypeScript 文本；只有 .m2ts 走视频
  if (ext === 'ts') return false
  return VIDEO_EXTENSIONS.has(ext)
}

export function isXlsxFileName(nameOrPath: string): boolean {
  return XLSX_EXTENSIONS.has(fileExtension(nameOrPath))
}

export function isPptxFileName(nameOrPath: string): boolean {
  return PPTX_EXTENSIONS.has(fileExtension(nameOrPath))
}

export function isDocumentFileName(nameOrPath: string): boolean {
  return DOCUMENT_EXTENSIONS.has(fileExtension(nameOrPath))
}

export function isArchiveFileName(nameOrPath: string): boolean {
  return ARCHIVE_EXTENSIONS.has(fileExtension(nameOrPath))
}

export function isTableFileName(nameOrPath: string): boolean {
  return TABLE_EXTENSIONS.has(fileExtension(nameOrPath))
}

export function isLegacyOfficeFileName(nameOrPath: string): boolean {
  return /^(?:doc|xls|ppt)$/i.test(fileExtension(nameOrPath))
}

export function mimeTypeForFileName(nameOrPath: string): string | null {
  return imageMediaTypeFor(nameOrPath) ?? MIME_BY_EXTENSION[fileExtension(nameOrPath)] ?? null
}

/** 非文本文档的预览类型；文本文件由调用方先判断，不走这里。 */
export function binaryPreviewKindForFileName(nameOrPath: string): FilePreviewKind | null {
  // 文本优先：SVG/CSV/TS 等即使也能被浏览器当图片/视频，仍走可编辑文本路径
  if (isTextFileName(nameOrPath)) return null
  if (isPdfFileName(nameOrPath)) return 'pdf'
  if (isXlsxFileName(nameOrPath)) return 'xlsx'
  if (isPptxFileName(nameOrPath)) return 'pptx'
  if (isDocxFileName(nameOrPath)) return 'docx'
  if (isDocumentFileName(nameOrPath)) return 'document'
  if (isArchiveFileName(nameOrPath)) return 'archive'
  if (isPreviewImageFileName(nameOrPath)) return 'image'
  if (isAudioFileName(nameOrPath)) return 'audio'
  if (isVideoFileName(nameOrPath)) return 'video'
  return null
}

export function previewKindForFileName(nameOrPath: string): FilePreviewKind | 'text' {
  if (isTextFileName(nameOrPath)) return 'text'
  return binaryPreviewKindForFileName(nameOrPath) ?? 'unsupported'
}

/** 所有 invoke 通道唯一来源，主进程与 preload 都必须引用这里 */
export const IPC = {
  bootstrap: 'app:bootstrap',
  openExternal: 'app:open-external',
  openDataDir: 'app:open-data-dir',
  openLogs: 'app:open-logs',
  appTheme: 'app:theme',
  changeDataDir: 'app:change-data-dir',
  resetDataDir: 'app:reset-data-dir',
  takeLaunchFocus: 'app:take-launch-focus',

  windowMinimize: 'window:minimize',
  windowToggleMaximize: 'window:toggle-maximize',
  windowClose: 'window:close',
  windowResolveClose: 'window:resolve-close',
  windowState: 'window:state',

  sessionList: 'session:list',
  sessionCreate: 'session:create',
  sessionLoad: 'session:load',
  sessionRename: 'session:rename',
  sessionDelete: 'session:delete',
  sessionSetModel: 'session:set-model',
  sessionSetPermissionMode: 'session:set-permission-mode',
  sessionSetMode: 'session:set-mode',
  sessionSetReasoning: 'session:set-reasoning',
  sessionSetPinned: 'session:set-pinned',
  sessionSetArchived: 'session:set-archived',
  sessionBranch: 'session:branch',
  sessionExport: 'session:export',
  sessionClearAll: 'session:clear-all',
  collaborationConfirm: 'collaboration:confirm',
  collaborationStopTask: 'collaboration:stop-task',
  collaborationDismissStuck: 'collaboration:dismiss-stuck',
  collaborationRetryTask: 'collaboration:retry-task',
  collaborationReactivate: 'collaboration:reactivate',
  collaborationResolveConflict: 'collaboration:resolve-conflict',
  collaborationRevokeArtifact: 'collaboration:revoke-artifact',
  collaborationResources: 'collaboration:resources',
  collaborationSendMessage: 'collaboration:send-message',
  collaborationCancelMessage: 'collaboration:cancel-message',
  collaborationProjection: 'collaboration:projection',
  chatRegenerate: 'chat:regenerate',
  chatEditResend: 'chat:edit-resend',
  chatDeleteAfter: 'chat:delete-after',

  chatSend: 'chat:send',
  chatCancel: 'chat:cancel',
  chatCompact: 'chat:compact',
  researchStart: 'research:start',
  researchSteer: 'research:steer',

  queueList: 'queue:list',
  queueAdd: 'queue:add',
  queueUpdate: 'queue:update',
  queueRemove: 'queue:remove',
  /** 运行中把补充要求并入当前这一轮（不打断） */
  steerRun: 'queue:steer',

  permissionRespond: 'permission:respond',
  questionRespond: 'question:respond',

  settingsGet: 'settings:get',
  settingsUpdate: 'settings:update',
  settingsChanged: 'settings:changed',
  settingsSaveProvider: 'settings:save-provider',
  settingsRemoveProvider: 'settings:remove-provider',
  settingsSaveMediaProvider: 'settings:save-media-provider',
  settingsRemoveMediaProvider: 'settings:remove-media-provider',
  settingsSetMediaDefault: 'settings:set-media-default',
  settingsTestProvider: 'settings:test-provider',
  settingsCompleteOnboarding: 'settings:complete-onboarding',
  settingsSyncModels: 'settings:sync-models',
  settingsSaveWebSearch: 'settings:save-web-search',
  settingsTestWebSearch: 'settings:test-web-search',

  // 手机配对：设置页「手机配对」区块用。
  // 三个通道刻意分开而不是合成一个「配对操作」：
  // 它们的失败原因完全不同（没开启 / 没票据 / 设备不存在），
  // 合并会让界面只能报一句含糊的「操作失败」。
  relayPairIssue: 'relay:pair-issue',
  relayPairList: 'relay:pair-list',
  relayPairRevoke: 'relay:pair-revoke',
  /**
   * 设备表变更推送（主 → 渲染）。
   *
   * 用户可能正盯着设置页，而手机在那时完成配对。没有这条推送，
   * 列表要等用户关掉设置再打开才会更新 —— 而用户刚在手机上看到「配对成功」，
   * 桌面上却还写着「还没有配对的手机」。
   */
  relayPairChanged: 'relay:pair-changed',

  goalStart: 'goal:start',
  goalPause: 'goal:pause',
  goalResume: 'goal:resume',
  goalStop: 'goal:stop',
  goalClear: 'goal:clear',

  planSetMode: 'plan:set-mode',
  planApprove: 'plan:approve',
  planRevise: 'plan:revise',
  planReject: 'plan:reject',

  checkpointList: 'checkpoint:list',
  checkpointPreview: 'checkpoint:preview',
  checkpointRewind: 'checkpoint:rewind',
  checkpointReplayPreview: 'checkpoint:replay-preview',
  checkpointResume: 'checkpoint:resume',

  workspacePick: 'workspace:pick',
  workspaceValidate: 'workspace:validate',
  workspaceCreateDemo: 'workspace:create-demo',

  fileSearch: 'file:search',
  fileAttach: 'file:attach',
  artifactRead: 'artifact:read',
  artifactPreviewHtml: 'artifact:preview-html',
  artifactOpenExternal: 'artifact:open-external',
  artifactReveal: 'artifact:reveal',
  artifactSaveToWorkspace: 'artifact:save-to-workspace',
  artifactVersions: 'artifact:versions',
  artifactVersionRead: 'artifact:version-read',
  artifactVersionRestore: 'artifact:version-restore',
  artifactExport: 'artifact:export',
  artifactExportText: 'artifact:export-text',
  tokenActivityGet: 'token-activity:get',
  islandState: 'island:state',
  islandSetExpanded: 'island:set-expanded',
  islandHide: 'island:hide',
  islandOpenMain: 'island:open-main',
  islandQuickSend: 'island:quick-send',
  islandSyncStudio: 'island:sync-studio',
  fileRestoreSnapshot: 'file:restore-snapshot'
} as const

export const EVENT_CHANNEL = 'morrow:event'

export const WINDOW_STATE_CHANNEL = 'morrow:window-state'

/** 主进程请求渲染层弹出关闭询问（最小化到任务栏 / 完全退出） */
export const WINDOW_CLOSE_REQUEST_CHANNEL = 'morrow:window-close-requested'

/** 系统通知点击后聚焦某个会话（主 → 渲染） */
export const FOCUS_SESSION_CHANNEL = 'morrow:focus-session'

/** 灵动岛状态推送（主进程 → 灵动岛窗口） */
export const ISLAND_UPDATE_CHANNEL = 'island:update'

/** 灵动岛把一句话交给主窗口发送（主进程 → 主窗口） */
export const ISLAND_QUICK_SEND_CHANNEL = 'morrow:island:quick-send'

/** 灵动岛请求主窗口切到某会话或新建会话（主进程 → 主窗口） */
export const ISLAND_OPEN_CHANNEL = 'morrow:island:open'

export interface IslandQuickSendInput {
  text: string
  /** 指定会话；缺省 = 主窗口当前会话 */
  sessionId?: string | null
}

export interface IslandOpenMainInput {
  sessionId?: string | null
  /** 打开后新建一个空对话 */
  newSession?: boolean
  /** 打开主窗口并切到创作台 */
  studio?: boolean
}

export interface IslandStudioSyncInput {
  active: boolean
  projectId?: string | null
  projectTitle?: string
  kind?: 'short' | 'novel' | 'drama'
  stage?: string
  jobLabel?: string
  jobProgress?: number | null
  jobStatus?: 'queued' | 'running' | 'review' | 'done' | 'failed' | 'cancelled'
  startedAt?: number | null
  jobs?: number
}

export interface CompactResult {
  compacted: boolean
  savedTokens: number
  messageCount: number
  reason?: string
}

export interface ProviderTestInput {
  providerId: string
  config?: Partial<ProviderConfig>
  apiKey?: string
  modelId?: string
}

export interface SaveProviderInput {
  config: ProviderConfig
  apiKey?: string
}

export interface GoalStartInput {
  sessionId: string
  objective: string
  maxRounds?: number
  /** 可选的预算参数（不传用产品默认：60 分钟有效运行 / 3 轮无进展；工具调用不设上限） */
  maxActiveMs?: number
  maxNoProgressRounds?: number
}

export interface GoalActionResult {
  goal: import('./types').Goal | null
  /** 若启动了新一轮运行，返回 runId */
  runId?: string
}

export interface PlanActionResult {
  plan: import('./types').SessionPlan | null
  /** 批准或修订后若自动启动了运行，返回 runId */
  runId?: string
  meta?: import('./types').SessionMeta
}

export interface SyncModelsResult {
  providerId: string
  providerName: string
  added: number
  updated: number
  total: number
  message: string
  models: ModelInfo[]
  truncated?: boolean
  skipped?: number
  settings?: import('./types').Settings
}

export interface SaveWebSearchInput {
  enabled: boolean
  provider: import('./types').WebSearchProvider
  baseUrl?: string
  maxResults: number
  apiKey?: string
}

export interface WebSearchTestResult {
  ok: boolean
  provider: string
  sourceCount: number
  latencyMs: number
  message: string
  sources?: import('./types').WebSearchSource[]
}

export interface CompleteOnboardingInput {
  providerId?: string
  apiKey?: string
  model?: ModelRef
  workspace?: string | null
  demo?: boolean
}

export interface UpdateSettingsInput extends Partial<Settings> {}

/**
 * preload 通过 contextBridge 暴露给渲染层的窄接口。
 * 渲染层只能看到这个对象，拿不到 ipcRenderer / node。
 */
export interface MorrowApi {
  isTest: boolean
  bootstrap(): Promise<Result<Bootstrap>>
  onEvent(listener: RuntimeEventListener): () => void
  collaboration: {
    /** 用户核对后确认一条 uncertain/executed 动作，避免重复执行 */
    confirmAction(input: { projectId: string; actionId: string }): Promise<Result<import('./types').CollaborationProjection>>
    /** 单独停止一个后台协作成员任务；其他任务继续 */
    stopTask(input: { projectId: string; taskId: string }): Promise<Result<{ stopped: boolean }>>
    /** 关闭“可能卡住”的提醒，保留该协作成员继续工作 */
    dismissStuck(input: { projectId: string; taskId: string }): Promise<Result<{ dismissed: boolean }>>
    /** 从本机记录单独重试一项未完成任务；已完成的任务不会重跑 */
    retryTask(input: { sessionId: string; projectId: string; taskId: string }): Promise<Result<{ started: boolean }>>
    /** 带原线程与新指令重新激活一个已结束的协作成员 */
    reactivate(input: {
      sessionId: string
      projectId: string
      taskId: string
      text: string
      clientMessageId?: string
    }): Promise<Result<{ started: boolean }>>
    /** 选择保留主版本或采用成员版本；主文件在冲突期间不被覆盖 */
    resolveConflict(input: {
      sessionId: string
      projectId: string
      conflictId: string
      choice: 'current' | 'incoming'
    }): Promise<Result<{ resolved: boolean }>>
    /** 撤回有误成果版本的可用标记；旧版本与使用记录保留 */
    revokeArtifact(input: {
      sessionId: string
      projectId: string
      name: string
      version: number
      reason?: string
    }): Promise<Result<{ revoked: boolean }>>
    /** 当前桌面/端口租约，说明谁正在使用共享资源 */
    resources(): Promise<Result<import('./types').SharedResourceView[]>>
    /** 向指定运行中任务投递补充要求；先保存，协作成员在安全步读取 */
    sendMessage(input: {
      sessionId: string
      projectId?: string
      taskId: string
      text: string
      clientMessageId?: string
      replyTo?: string
    }): Promise<Result<{ message: import('./types').CollaborationMessage; projection: import('./types').CollaborationProjection }>>
    cancelMessage(input: { projectId: string; messageId: string }): Promise<Result<import('./types').CollaborationProjection>>
    projection(projectId: string): Promise<Result<import('./types').CollaborationProjection>>
  }
  island: {
    /** 当前桌面小伙伴状态（重开灵动岛时恢复） */
    snapshot(): Promise<Result<import('./types').IslandSnapshot>>
    /** 展开/收起；主进程负责改变窗口尺寸并保持贴边 */
    setExpanded(expanded: boolean): Promise<Result<void>>
    /** 完全隐藏灵动岛（不关闭功能，仍可从托盘/快捷键唤回） */
    hide(): Promise<Result<void>>
    /** 打开主窗口，可顺带切到指定会话或新建对话 */
    openMain(input?: IslandOpenMainInput): Promise<Result<void>>
    /** 把一句话交给主窗口发送；主窗口会显示并开始运行 */
    quickSend(input: IslandQuickSendInput): Promise<Result<void>>
    /** 主窗口切到创作台时，灵动岛显示作品与任务进度 */
    syncStudio(input: IslandStudioSyncInput): Promise<Result<void>>
    onState(listener: (snapshot: import('./types').IslandSnapshot) => void): () => void
    /** 仅主窗口使用：接收灵动岛转来的消息 */
    onQuickSend(listener: (input: IslandQuickSendInput) => void): () => void
    /** 仅主窗口使用：响应灵动岛的「打开/新对话」 */
    onOpen(listener: (input: IslandOpenMainInput) => void): () => void
  }
  window: {
    minimize(): Promise<Result<void>>
    toggleMaximize(): Promise<Result<boolean>>
    close(): Promise<Result<void>>
    /** 在关闭询问弹窗里做出选择：记住并立即执行 */
    resolveClose(action: Exclude<CloseAction, 'ask'>): Promise<Result<void>>
    getState(): Promise<Result<WindowState>>
    onStateChange(listener: (state: WindowState) => void): () => void
    /** 主进程请求显示关闭询问弹窗 */
    onCloseRequested(listener: () => void): () => void
  }
  chat: {
    send(input: SendMessageInput): Promise<Result<SendMessageResult>>
    /** 用户确认深度研究计划后开始检索 */
    startResearch(input: { sessionId: string; plan: string; depth?: import('./types').ResearchDepth }): Promise<Result<SendMessageResult>>
    /** 检索中追加研究要求（下一轮优先纳入） */
    steerResearch(input: { sessionId: string; text: string }): Promise<Result<import('./types').ResearchState>>
    cancel(runId: string): Promise<Result<void>>
    compact(sessionId: string): Promise<Result<CompactResult>>
    /** 重新生成最后一条用户消息的回复 */
    regenerate(sessionId: string): Promise<Result<SendMessageResult>>
    /** 编辑一条用户消息并从这里重新发送 */
    editResend(sessionId: string, messageId: string, text: string): Promise<Result<SendMessageResult>>
    /** 删除某条消息之后的所有消息（保留该条） */
    deleteAfter(sessionId: string, messageId: string): Promise<Result<Session>>
    respondPermission(requestId: string, decision: PermissionDecision, sandbox?: boolean): Promise<Result<void>>
    respondQuestion(requestId: string, answer: AskUserAnswer): Promise<Result<void>>
  }
  session: {
    list(): Promise<Result<SessionMeta[]>>
    create(input: CreateSessionInput): Promise<Result<Session>>
    load(sessionId: string): Promise<Result<Session>>
    rename(sessionId: string, title: string): Promise<Result<SessionMeta>>
    remove(sessionId: string): Promise<Result<void>>
    setModel(sessionId: string, model: ModelRef): Promise<Result<SessionMeta>>
    setPermissionMode(sessionId: string, mode: PermissionMode): Promise<Result<SessionMeta>>
    /** 切换显式「聊天 / 工作」模式（运行中会被拒绝；持久化到会话文件并广播 session_updated） */
    setMode(sessionId: string, mode: SessionMode): Promise<Result<SessionMeta>>
    /** 切换当前会话推理强度 */
    setReasoningEffort(
      sessionId: string,
      effort: import('./types').ReasoningEffort
    ): Promise<Result<SessionMeta>>
    setPinned(sessionId: string, pinned: boolean): Promise<Result<SessionMeta>>
    setArchived(sessionId: string, archived: boolean): Promise<Result<SessionMeta>>
    /** 从某条消息分叉出一个新会话 */
    branch(sessionId: string, messageId: string, title?: string): Promise<Result<Session>>
    /** 导出为 Markdown / JSON；返回保存路径，取消返回 null */
    exportSession(sessionId: string, format: 'markdown' | 'json'): Promise<Result<string | null>>
    /** 清除全部对话及其派生数据（快照/检查点/成品版本/用量/审批日志），不删除工作区文件 */
    clearAll(): Promise<Result<{ deleted: number }>>
  }
  settings: {
    get(): Promise<Result<Settings>>
    update(patch: UpdateSettingsInput): Promise<Result<Settings>>
    onChanged(listener: (settings: Settings) => void): () => void
    saveProvider(input: SaveProviderInput): Promise<Result<Settings>>
    removeProvider(providerId: string): Promise<Result<Settings>>
    saveMediaProvider(input: import('./types').SaveCloudMediaProviderInput): Promise<Result<Settings>>
    removeMediaProvider(providerId: string): Promise<Result<Settings>>
    setMediaDefault(capability: import('./media-cloud').CloudMediaCapability, providerId: string | null): Promise<Result<Settings>>
    testProvider(input: ProviderTestInput): Promise<Result<ProviderTestResult>>
    completeOnboarding(input: CompleteOnboardingInput): Promise<Result<Bootstrap>>
    syncModels(providerId: string): Promise<Result<SyncModelsResult>>
    saveWebSearch(input: SaveWebSearchInput): Promise<Result<Settings>>
    testWebSearch(): Promise<Result<WebSearchTestResult>>
  }
  goal: {
    start(input: GoalStartInput): Promise<Result<GoalActionResult>>
    pause(sessionId: string): Promise<Result<GoalActionResult>>
    resume(sessionId: string): Promise<Result<GoalActionResult>>
    stop(sessionId: string): Promise<Result<GoalActionResult>>
    clear(sessionId: string): Promise<Result<GoalActionResult>>
  },
  plan: {
    /** 开启/关闭计划模式（仅工作模式可用；运行中拒绝） */
    setMode(sessionId: string, enabled: boolean): Promise<Result<import('./types').SessionMeta>>
    /** 批准当前待审计划，自动切到执行并启动一轮运行 */
    approve(sessionId: string): Promise<Result<PlanActionResult>>
    /** 带着修改意见重新生成计划（自动启动计划模式运行） */
    revise(sessionId: string, feedback: string): Promise<Result<PlanActionResult>>
    /** 拒绝当前计划（保留在会话里，可重新规划） */
    reject(sessionId: string, feedback?: string): Promise<Result<PlanActionResult>>
  },
  checkpoints: {
    list(sessionId: string): Promise<Result<import('./types').TurnCheckpoint[]>>
    preview(sessionId: string, checkpointId: string): Promise<Result<import('./types').RewindPreview>>
    rewind(
      sessionId: string,
      checkpointId: string,
      scope: import('./types').RewindScope
    ): Promise<Result<import('./types').RewindResult>>
    /** 恢复预览：跳过成功步、重跑失败/未执行步 */
    replayPreview(sessionId: string, checkpointId: string): Promise<Result<import('./types').CheckpointReplayPreview>>
    /** 从检查点继续：保留成功步骤，只重跑失败/未执行步骤 */
    resume(sessionId: string, checkpointId: string): Promise<Result<import('./types').SendMessageResult>>
  },
  queue: {
    list(sessionId: string): Promise<Result<import('./types').QueuedMessage[]>>
    add(input: { sessionId: string; text: string; attachments?: import('./types').Attachment[] }): Promise<
      Result<import('./types').QueuedMessage[]>
    >
    update(input: { sessionId: string; queueId: string; text: string }): Promise<
      Result<import('./types').QueuedMessage[]>
    >
    remove(input: { sessionId: string; queueId: string }): Promise<Result<import('./types').QueuedMessage[]>>
    /** 任务运行中把补充要求并入当前这一轮，不打断已执行的内容 */
    steer(input: { sessionId: string; text: string }): Promise<Result<{ accepted: boolean }>>
  },
  workspace: {
    pick(): Promise<Result<WorkspaceInfo | null>>
    validate(path: string): Promise<Result<WorkspaceInfo>>
    createDemo(): Promise<Result<WorkspaceInfo>>
  }
  files: {
    search(root: string, query: string, limit?: number): Promise<Result<FileSearchResult[]>>
    attach(): Promise<Result<Attachment[]>>
    /** Electron 38 起 File.path 已移除，拖拽文件需要走 webUtils 拿到真实路径 */
    getPathForFile(file: File): string
    /** 从写前快照恢复文件（撤销一次文件修改） */
    restoreSnapshot(input: { sessionId: string; snapshotPath: string; targetPath: string }): Promise<Result<void>>
  }
  artifacts: {
    read(path: string): Promise<Result<{ content: string; size: number; kind: string; truncated: boolean }>>
    /** 为 HTML 产物登记一份沙箱预览文档，返回可放进 iframe 的 morrow-artifact:// URL */
    previewHtml(html: string): Promise<Result<{ url: string }>>
    openExternal(path: string): Promise<Result<void>>
    reveal(path: string): Promise<Result<void>>
    /** 把成品保存到工作区 artifacts/ 并回写 artifact.path */
    saveToWorkspace(sessionId: string, artifactId: string): Promise<Result<{ path: string; artifact: Artifact }>>
    /** 文本成品的历史版本（最新在前）；打开时会先把当前内容同步为基线。 */
    versions(sessionId: string, artifactId: string): Promise<Result<ArtifactVersionInfo[]>>
    readVersion(
      sessionId: string,
      artifactId: string,
      versionId: string
    ): Promise<Result<{ version: ArtifactVersionInfo; content: string }>>
    /** 恢复到历史版本，并记录一个 restore 版本 */
    restoreVersion(sessionId: string, artifactId: string, versionId: string): Promise<Result<Artifact>>
    /** 导出为不同格式，弹出系统保存框；取消返回 null */
    exportFile(
      sessionId: string,
      artifactId: string,
      format: ArtifactExportFormat
    ): Promise<Result<string | null>>
    /** 生成导出文本用于复制，不落盘（PDF 除外） */
    exportText(
      sessionId: string,
      artifactId: string,
      format: Exclude<ArtifactExportFormat, 'pdf' | 'original'>
    ): Promise<Result<string>>
  }
  tokenActivity: {
    get(): Promise<Result<TokenActivitySummary>>
  }
  /**
   * 手机配对（设置 → 手机配对）。
   *
   * 三条通道都对着**正在运行的** `PairingService`。远程通道没开时
   * 一律返回 `RELAY_DISABLED`，而不是悄悄启动一个只存在于内存里的服务 ——
   * 那会让用户配上之后永远连不上，且找不到原因。
   */
  relayPair: {
    /** 签发一张新票据。同一时间可以有多张在途（不同手机各扫各的）。 */
    issue(input: { deviceId: string; phonePubKey: string }): Promise<Result<PairIssueResult>>
    list(): Promise<Result<PairDeviceView[]>>
    /** 撤销设备。成功后下一次请求立即抛 DEVICE_REVOKED（同一请求内生效）。 */
    revoke(deviceId: string): Promise<Result<{ revoked: boolean }>>
    /**
     * 设备表变更（手机完成配对 / 设备被撤销）。
     *
     * 返回取消订阅函数。配对面板据此在手机配完的那一刻就刷新列表，
     * 而不是等用户重新打开设置。
     */
    onChanged(listener: (devices: PairDeviceView[]) => void): () => void
  }
  features: {
    /** 扩展功能统一入口；仅接受已注册的 feature:<name>:<action> 频道 */
    invoke<T = unknown>(channel: string, payload?: unknown): Promise<Result<T>>
    /** 扩展功能事件（仅接受 feature: 前缀）；返回取消订阅函数 */
    on(channel: string, listener: (payload: unknown) => void): () => void
  }
  app: {
    openExternal(url: string): Promise<Result<void>>
    /** 主题变化时同步窗口/托盘图标（深色/浅色两套品牌资产） */
    setTheme(theme: 'dark' | 'light'): Promise<Result<void>>
    openDataDir(): Promise<Result<void>>
    openLogs(): Promise<Result<void>>
    /** 选择并应用新的数据目录；迁移现有数据后重启 */
    changeDataDir(): Promise<Result<{ restarted: boolean; path?: string; canceled?: boolean; files?: number }>>
    /** 移除自定义目录并重启回默认目录（当前自定义目录不删除） */
    resetDataDir(): Promise<Result<{ restarted: boolean; canceled?: boolean }>>
    /** 系统通知点击：聚焦并切换到指定会话 */
    onFocusSession(listener: (sessionId: string) => void): () => void
    /** 冷启动由通知造成时，取走待聚焦的会话（没有则返回 null） */
    takeLaunchFocus(): Promise<Result<string | null>>
  }
}

/* ── 协作升级 T03：项目/任务/尝试编号与兼容转换 ───────────────── */

/** 纯 TS 的 64 位 FNV-1a：同一输入得到同一编号，不依赖 Node 内置模块。 */
export function stableCollaborationHash(value: string): string {
  let hash = 0xcbf29ce484222325n
  const prime = 0x100000001b3n
  for (let index = 0; index < value.length; index += 1) {
    hash ^= BigInt(value.charCodeAt(index))
    hash = BigInt.asUintN(64, hash * prime)
  }
  return hash.toString(16).padStart(16, '0')
}

function collaborationWorkspaceKey(workspace: string | null): string {
  if (!workspace) return ''
  return workspace.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase()
}

/** 固定项目编号：同一工作区跨会话一致；没有工作区时按会话编号。 */
export function collaborationProjectId(workspace: string | null, sessionId: string): string {
  const key = workspace ? `workspace:${collaborationWorkspaceKey(workspace)}` : `session:${sessionId}`
  return `project_${stableCollaborationHash(key).slice(0, 12)}`
}

/** 任务编号：项目 + 本轮 run + 分发层节点 id 决定，跨重试保持不变。 */
export function collaborationTaskId(projectId: string, runId: string, nodeId: string): string {
  return `task_${stableCollaborationHash(`${projectId}|${runId}|${nodeId}`).slice(0, 12)}`
}

/** 执行编号：同一任务每重试一次生成新的 attemptId。 */
export function collaborationAttemptId(taskId: string, attempt: number): string {
  const stem = taskId.replace(/^task_/, '').slice(0, 12)
  return `attempt_${stem}_a${Math.max(1, Math.round(attempt))}`
}

export function superTaskCollaborationStatus(status: SuperTaskStatus): CollaborationTaskStatus {
  switch (status) {
    case 'queued':
      return 'waiting'
    case 'running':
      return 'running'
    case 'completed':
      return 'delivered'
    case 'failed':
    case 'stalled':
      return 'failed'
    case 'blocked':
      return 'blocked'
    case 'cancelled':
      return 'cancelled'
    default:
      return 'waiting'
  }
}

function collaborationAttemptStatus(status: SuperTaskStatus): CollaborationAttemptStatus {
  switch (status) {
    case 'running':
      return 'running'
    case 'completed':
      return 'delivered'
    case 'failed':
    case 'stalled':
      return 'failed'
    case 'cancelled':
      return 'cancelled'
    case 'blocked':
      return 'failed'
    default:
      return 'running'
  }
}

function validAttempt(value: unknown): value is CollaborationAttempt {
  if (!value || typeof value !== 'object') return false
  const item = value as Record<string, unknown>
  return (
    typeof item.id === 'string' &&
    typeof item.taskId === 'string' &&
    typeof item.attempt === 'number' &&
    typeof item.status === 'string' &&
    typeof item.startedAt === 'number' &&
    typeof item.source === 'string'
  )
}

function validStatusChange(value: unknown): value is CollaborationStatusChange {
  if (!value || typeof value !== 'object') return false
  const item = value as Record<string, unknown>
  return (
    typeof item.id === 'string' &&
    typeof item.taskId === 'string' &&
    typeof item.to === 'string' &&
    typeof item.at === 'number' &&
    typeof item.source === 'string'
  )
}

function validArtifactUsage(value: unknown): value is import('./types').CollaborationArtifactUsage {
  if (!value || typeof value !== 'object') return false
  const item = value as Record<string, unknown>
  return (
    typeof item.id === 'string' &&
    typeof item.artifactId === 'string' &&
    typeof item.name === 'string' &&
    typeof item.version === 'number' &&
    typeof item.taskId === 'string' &&
    typeof item.attemptId === 'string' &&
    typeof item.readAt === 'number'
  )
}

function validArtifact(value: unknown): value is import('./types').CollaborationArtifact {
  if (!value || typeof value !== 'object') return false
  const item = value as Record<string, unknown>
  return (
    typeof item.id === 'string' &&
    typeof item.projectId === 'string' &&
    typeof item.name === 'string' &&
    typeof item.version === 'number' &&
    typeof item.path === 'string' &&
    (item.status === 'draft' || item.status === 'ready' || item.status === 'revoked') &&
    typeof item.hash === 'string' &&
    typeof item.snapshotPath === 'string' &&
    typeof item.publishedAt === 'number'
  )
}

/**
 * 旧会话兼容转换：补齐 projectId / taskId / attemptId / 尝试记录 / 状态来源。
 * 旧任务没有历史时按 attempts 次数生成 legacy 尝试，最后一次保留原状态；
 * 不把历史中的 running 自动当成新的工作，只把它标成 legacy 记录。
 */
const STUCK_TOOL_STATUSES = new Set<MemberOperation['status']>([  'running',
  'success',
  'error',
  'denied',
  'interrupted',
  'waiting'
])
const STUCK_RESOLUTIONS = new Set<NonNullable<StuckAlert['resolution']>>([
  'completed',
  'stopped',
  'failed',
  'waiting',
  'dismissed',
  'progress',
  'superseded'
])

function normalizeStuckEvidence(raw: unknown): MemberOperation[] | undefined {
  if (!Array.isArray(raw)) return undefined
  const evidence = raw.flatMap((entry) => {
    if (!entry || typeof entry !== 'object') return []
    const operation = entry as Record<string, unknown>
    if (
      typeof operation.id !== 'string' ||
      typeof operation.title !== 'string' ||
      typeof operation.status !== 'string' ||
      !STUCK_TOOL_STATUSES.has(operation.status as MemberOperation['status'])
    ) {
      return []
    }
    return [
      {
        id: operation.id.slice(0, 80),
        name: typeof operation.name === 'string' ? operation.name.slice(0, 80) : 'tool',
        title: operation.title.slice(0, 160),
        status: operation.status as MemberOperation['status'],
        ...(typeof operation.input === 'string' ? { input: operation.input.slice(0, 240) } : {}),
        ...(typeof operation.output === 'string' ? { output: operation.output.slice(0, 320) } : {}),
        ...(typeof operation.error === 'string' ? { error: operation.error.slice(0, 320) } : {}),
        ...(operation.effective === true ? { effective: true } : {}),
        ...(typeof operation.target === 'string' ? { target: operation.target.slice(0, 240) } : {}),
        ...(typeof operation.afterHash === 'string' ? { afterHash: operation.afterHash.slice(0, 128) } : {}),
        ...(typeof operation.startedAt === 'number' && Number.isFinite(operation.startedAt)
          ? { startedAt: operation.startedAt }
          : {}),
        ...(typeof operation.finishedAt === 'number' && Number.isFinite(operation.finishedAt)
          ? { finishedAt: operation.finishedAt }
          : {})
      } satisfies MemberOperation
    ]
  })
  return evidence.length > 0 ? evidence.slice(-5) : undefined
}

function stuckNumber(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0
}

/** 读取持久化的卡住提醒；字段不完整时丢弃，避免旧数据把驾驶舱卡在错误状态。 */
export function normalizeStuckAlert(raw: unknown): StuckAlert | null {
  if (!raw || typeof raw !== 'object') return null
  const item = raw as Record<string, unknown>
  if (
    typeof item.id !== 'string' ||
    !item.id.trim() ||
    typeof item.taskId !== 'string' ||
    !item.taskId.trim() ||
    typeof item.reason !== 'string' ||
    !item.reason.trim()
  ) {
    return null
  }
  const resolution =
    typeof item.resolution === 'string' && STUCK_RESOLUTIONS.has(item.resolution as NonNullable<StuckAlert['resolution']>)
      ? (item.resolution as NonNullable<StuckAlert['resolution']>)
      : undefined
  const resolved = item.status === 'resolved' || (resolution !== undefined && item.status !== 'open')
  const evidence = normalizeStuckEvidence(item.evidence)
  return {
    id: item.id.slice(0, 80),
    taskId: item.taskId.slice(0, 80),
    taskTitle: typeof item.taskTitle === 'string' ? item.taskTitle.slice(0, 160) : '',
    ...(typeof item.attemptId === 'string' && item.attemptId ? { attemptId: item.attemptId.slice(0, 80) } : {}),
    reason: item.reason.slice(0, 600),
    detectedAt: Math.max(0, Math.round(stuckNumber(item.detectedAt))),
    lastEffectiveAt: Math.max(0, Math.round(stuckNumber(item.lastEffectiveAt))),
    stepsSinceProgress: Math.max(0, Math.round(stuckNumber(item.stepsSinceProgress))),
    repeatedCount: Math.max(0, Math.round(stuckNumber(item.repeatedCount))),
    ...(typeof item.lastOperation === 'string' ? { lastOperation: item.lastOperation.slice(0, 240) } : {}),
    ...(evidence ? { evidence } : {}),
    status: resolved ? 'resolved' : 'open',
    ...(resolution ? { resolution } : {}),
    ...(typeof item.resolvedAt === 'number' && Number.isFinite(item.resolvedAt)
      ? { resolvedAt: item.resolvedAt }
      : {}),
    ...(typeof item.resolutionNote === 'string' ? { resolutionNote: item.resolutionNote.slice(0, 300) } : {})
  }
}

export function normalizeSuperAgentCollaboration(
  state: SuperAgentState,
  fallbackProjectId?: string
): SuperAgentState {
  const projectId = state.projectId?.trim() || fallbackProjectId || collaborationProjectId(null, state.runId)
  const revision = typeof state.revision === 'number' && Number.isFinite(state.revision) ? Math.max(0, state.revision) : 0
  const tasks = state.tasks.map((task, index) => {
    const nodeId = task.id || `t${index + 1}`
    const taskId = task.taskId?.trim() || collaborationTaskId(projectId, state.runId, nodeId)
    const attempts = Number.isFinite(task.attempts) ? Math.max(0, Math.round(task.attempts)) : 0
    const fallbackAttemptId = attempts > 0 ? collaborationAttemptId(taskId, attempts) : undefined
    const currentAttemptId = task.currentAttemptId?.trim() || fallbackAttemptId
    let attemptHistory = Array.isArray(task.attemptHistory) ? task.attemptHistory.filter(validAttempt) : []
    if (attemptHistory.length === 0 && attempts > 0) {
      const startedAt = task.startedAt ?? state.createdAt
      const finishedAt = task.finishedAt ?? task.lastActivityAt ?? state.updatedAt
      attemptHistory = Array.from({ length: attempts }, (_, offset) => {
        const attempt = offset + 1
        const isLast = attempt === attempts
        return {
          id: collaborationAttemptId(taskId, attempt),
          taskId,
          attempt,
          status: isLast ? collaborationAttemptStatus(task.status) : 'failed',
          startedAt,
          ...(isLast ? { finishedAt } : {}),
          source: 'legacy' as const,
          ...(isLast && task.summary ? { summary: task.summary } : {}),
          ...(isLast && task.error ? { error: task.error } : {})
        }
      })
    }
    let statusHistory = Array.isArray(task.statusHistory) ? task.statusHistory.filter(validStatusChange) : []
    if (statusHistory.length === 0) {
      const to = superTaskCollaborationStatus(task.status)
      statusHistory = [
        {
          id: `legacy:${taskId}:${to}`,
          taskId,
          ...(currentAttemptId ? { attemptId: currentAttemptId } : {}),
          to,
          at: task.finishedAt ?? task.lastActivityAt ?? state.updatedAt,
          source: 'legacy'
        }
      ]
    }
    const artifactUsage = Array.isArray(task.artifactUsage)
      ? task.artifactUsage.filter(validArtifactUsage).map((usage) => ({ ...usage }))
      : undefined
    const stuck = normalizeStuckAlert(task.stuck)
    return {
      ...task,
      taskId,
      planKey: task.planKey?.trim() || nodeId,
      ...(currentAttemptId ? { currentAttemptId } : {}),
      attemptHistory,
      statusHistory,
      ...(artifactUsage && artifactUsage.length > 0 ? { artifactUsage } : { artifactUsage: undefined }),
      ...(stuck ? { stuck } : { stuck: undefined }),
      ...(task.needsRetest === true ? { needsRetest: true } : { needsRetest: undefined }),
      ...(Array.isArray(task.staleArtifacts) && task.staleArtifacts.length > 0
        ? { staleArtifacts: task.staleArtifacts.filter((item): item is string => typeof item === 'string') }
        : { staleArtifacts: undefined }),
      ...(Array.isArray(task.earlyStartedBy) && task.earlyStartedBy.length > 0
        ? { earlyStartedBy: task.earlyStartedBy.filter((item): item is string => typeof item === 'string') }
        : { earlyStartedBy: undefined })
    }
  })
  const planRevision =
    typeof state.planRevision === 'number' && Number.isFinite(state.planRevision)
      ? Math.max(1, Math.round(state.planRevision))
      : 1
  const planHistory = Array.isArray(state.planHistory)
    ? state.planHistory
        .filter((entry) => entry && typeof entry === 'object' && typeof entry.revision === 'number')
        .slice(-5)
    : undefined
  const artifacts = Array.isArray(state.artifacts)
    ? state.artifacts.filter(validArtifact).map((artifact) => ({ ...artifact })).slice(-200)
    : undefined
  const stuckAlerts = Array.isArray(state.stuckAlerts)
    ? state.stuckAlerts
        .map(normalizeStuckAlert)
        .filter((alert): alert is StuckAlert => Boolean(alert))
        .slice(-50)
    : undefined
  return {
    ...state,
    projectId,
    revision,
    planRevision,
    ...(planHistory && planHistory.length > 0 ? { planHistory } : {}),
    ...(artifacts && artifacts.length > 0 ? { artifacts } : { artifacts: undefined }),
    ...(stuckAlerts && stuckAlerts.length > 0 ? { stuckAlerts } : { stuckAlerts: undefined }),
    tasks
  }
}

/**
 * 记录一次状态变化：同一个事件 id 只生效一次；旧尝试的晚到结果不能改写新尝试。
 * 返回 false 表示这次变化被忽略。
 */
export function recordCollaborationStatus(task: SuperTask, change: CollaborationStatusChange): boolean {
  if (task.taskId && change.taskId !== task.taskId) return false
  const history = task.statusHistory ?? []
  if (history.some((entry) => entry.id === change.id)) return false
  if (change.attemptId && task.currentAttemptId && change.attemptId !== task.currentAttemptId) return false
  const last = history[history.length - 1]
  if (
    last &&
    last.to === change.to &&
    last.taskId === change.taskId &&
    last.attemptId === change.attemptId &&
    last.source === change.source
  ) {
    return false
  }
  task.statusHistory = [...history, change].slice(-100)
  return true
}

/** 主进程/渲染层接收 super_updated 时统一使用：拒绝重复版本与晚到的旧 run。 */
export function shouldApplySuperAgentState(
  current: SuperAgentState | null | undefined,
  next: SuperAgentState | null | undefined
): boolean {
  if (!next) return true
  if (!current) return true
  if (next.runId !== current.runId) return next.createdAt >= current.createdAt
  const nextRevision = next.revision ?? 0
  const currentRevision = current.revision ?? 0
  if (nextRevision > 0 && currentRevision > 0) return nextRevision > currentRevision
  return next.updatedAt > current.updatedAt
}

/** 结束当前尝试并记录状态来源；旧尝试或重复事件返回 false。 */
export function finishCollaborationAttempt(
  task: SuperTask,
  attemptId: string,
  attemptStatus: CollaborationAttemptStatus,
  taskStatus: CollaborationTaskStatus,
  source: CollaborationStatusSource,
  detail: { summary?: string; error?: string } = {}
): boolean {
  const now = Date.now()
  if (Array.isArray(task.attemptHistory)) {
    task.attemptHistory = task.attemptHistory.map((attempt) =>
      attempt.id === attemptId
        ? {
            ...attempt,
            status: attemptStatus,
            finishedAt: now,
            ...(detail.summary ? { summary: detail.summary } : {}),
            ...(detail.error ? { error: detail.error } : {})
          }
        : attempt
    )
  }
  return recordCollaborationStatus(task, {
    id: `${attemptId}:${taskStatus}`,
    taskId: task.taskId ?? '',
    attemptId,
    from: superTaskCollaborationStatus(task.status),
    to: taskStatus,
    at: now,
    source,
    ...(detail.summary ? { reason: detail.summary } : {}),
    ...(detail.error ? { reason: detail.error } : {})
  })
}

/**
 * 应用重启后的统一收口：
 * - 已完成任务原样保留，不产生新 attempt；
 * - 排队但从未启动的任务保留为 queued，作为“有待办事项”的可恢复项；
 * - 执行中的任务没有实际执行者，本次 attempt 标为取消并提示人工核对；
 * - 等审批的状态一并清除，避免重开后仍显示“等待批准”。
 * 返回的 changed=false 表示状态已经收口过，调用方不应重复写盘。
 */
export function reconcileSuperAgentAfterRestart(
  state: SuperAgentState,
  at = Date.now()
): { changed: boolean; completed: number; cancelled: number; waiting: number } {
  let completed = 0
  let cancelled = 0
  let waiting = 0
  let changed = false
  for (const task of state.tasks) {
    if (task.stuck) {
      const previous = task.stuck
      const resolved: StuckAlert = {
        ...previous,
        status: 'resolved',
        resolution: task.status === 'completed' ? 'completed' : 'stopped',
        resolvedAt: at,
        resolutionNote: '应用已重启，旧提醒关闭'
      }
      delete task.stuck
      const alerts = Array.isArray(state.stuckAlerts) ? [...state.stuckAlerts] : []
      const index = alerts.findIndex((alert) => alert.id === previous.id)
      if (index >= 0) alerts[index] = resolved
      else alerts.push(resolved)
      state.stuckAlerts = alerts.slice(-50)
      changed = true
    }
    if (task.status === 'completed') {
      completed += 1
      continue
    }
    if (task.waitingForApproval) {
      delete task.waitingForApproval
      delete task.waitingApprovalSince
      changed = true
    }
    if (task.status === 'queued') {
      waiting += 1
      const taskId = task.taskId ?? task.id
      recordCollaborationStatus(task, {
        id: `${taskId}:restart-waiting:${at}`,
        taskId,
        from: superTaskCollaborationStatus(task.status),
        to: 'waiting',
        at,
        source: 'system',
        reason: '应用重启后待继续'
      })
      task.note = '应用重启后待继续'
      continue
    }
    if (task.status !== 'running') continue
    const reason = '应用重启，协作成员已停止；本次执行结果未确认，请核对后单独重试。'
    const taskId = task.taskId ?? task.id
    if (task.currentAttemptId) {
      finishCollaborationAttempt(task, task.currentAttemptId, 'cancelled', 'cancelled', 'system', {
        error: reason
      })
    } else {
      recordCollaborationStatus(task, {
        id: `${taskId}:restart-cancelled:${at}`,
        taskId,
        from: superTaskCollaborationStatus(task.status),
        to: 'cancelled',
        at,
        source: 'system',
        reason
      })
    }
    task.status = 'cancelled'
    task.error = reason
    task.finishedAt = at
    cancelled += 1
    changed = true
  }
  const nextStatus: SuperAgentState['status'] =
    state.tasks.length > 0 && completed === state.tasks.length
      ? 'completed'
      : completed > 0
        ? 'partial'
        : cancelled === state.tasks.length && state.tasks.length > 0
          ? 'cancelled'
          : 'failed'
  if (changed || state.status === 'running') {
    state.status = nextStatus
    state.revision = (state.revision ?? 0) + 1
    state.updatedAt = at
    state.finishedAt = at
    changed = true
  }
  return { changed, completed, cancelled, waiting }
}
