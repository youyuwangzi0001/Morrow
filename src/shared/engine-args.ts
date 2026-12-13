export type EngineArgVerdict = 'unknown' | 'comfyui' | 'llama' | 'ollama' | 'lmstudio'
export interface EngineArgRule {
  flag: string
  engines?: EngineArgVerdict[]
  reason: string
  alternative: string
}
export const DANGEROUS_ENGINE_ARGS: EngineArgRule[] = [
  {
    flag: '--use-split-cross-attention',
    engines: ['comfyui'],
    reason: '在此版本显存估算失真：实测申请量达模型体积 13 倍（Requested 210.48 GiB / Device limit 15.89 GiB），一启动就 OOM。',
    alternative: '去掉这个参数直接启动。Morrow 已默认加 --reserve-vram 2.5 给系统留余量；显存仍然紧张时改用 --lowvram，或把分辨率降到 768×1344。'
  },
  {
    flag: '--use-pytorch-cross-attention',
    engines: ['comfyui'],
    reason: '强制 pytorch 注意力实现会在部分显卡上把峰值显存抬高，与 --reserve-vram 的估算叠加后容易 OOM。',
    alternative: '去掉这个参数，让 ComfyUI 自己选注意力实现；确实需要时再单独测试，不要和其他显存参数一起用。'
  },
  {
    flag: '--highvram',
    engines: ['comfyui'],
    reason: '强制把模型常驻显存，会挤掉 Morrow 生成视频所需的余量，在 16GB 卡上极易 OOM。',
    alternative: '换成 --normalvram（默认）或 --lowvram；确实需要常驻时，先把 --reserve-vram 调到 3.5 以上再试。'
  }
]
const ENGINE_MARKERS: Array<{ engine: EngineArgVerdict; patterns: RegExp[] }> = [
  { engine: 'comfyui', patterns: [/main\.py$/i, /comfyui/i] },
  { engine: 'llama', patterns: [/llama-server/i, /llama\.cpp/i] },
  { engine: 'ollama', patterns: [/\bollama\b/i] },
  { engine: 'lmstudio', patterns: [/lm[\s-]?studio/i] }
]
export function detectEngineKind(binary: string, args: string[] = []): EngineArgVerdict {
  const haystack = [binary, ...args].join(' ')
  for (const marker of ENGINE_MARKERS) {
    if (marker.patterns.some((pattern) => pattern.test(haystack))) return marker.engine
  }
  return 'unknown'
}
export interface EngineArgCheck {
  ok: boolean
  blocked: Array<{ flag: string; reason: string; alternative: string }>
  message: string
}
export function guardEngineArgs(input: {
  binary: string
  args: string[]
  engine?: EngineArgVerdict
}): EngineArgCheck {
  const engine = input.engine ?? detectEngineKind(input.binary, input.args)
  const names = input.args.map((arg) => {
    const at = arg.indexOf('=')
    return (at > 0 ? arg.slice(0, at) : arg).trim()
  })
  const blocked: EngineArgCheck['blocked'] = []
  for (const rule of DANGEROUS_ENGINE_ARGS) {
    if (rule.engines && engine !== 'unknown' && !rule.engines.includes(engine)) continue
    if (!names.includes(rule.flag)) continue
    blocked.push({ flag: rule.flag, reason: rule.reason, alternative: rule.alternative })
  }
  if (!blocked.length) return { ok: true, blocked: [], message: '' }
  const lines = blocked.map((item) => `· ${item.flag}：${item.reason}\n  改用：${item.alternative}`)
  return {
    ok: false,
    blocked,
    message: [
      `已阻止启动：参数里有 ${blocked.length} 个已知会让显存估算失真的开关。`,
      ...lines,
      '改完再点启动；Morrow 不会带着这些参数去启动引擎。'
    ].join('\n')
  }
}
