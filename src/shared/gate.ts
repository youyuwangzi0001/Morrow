export type GateLevel = 'error' | 'warn' | 'info'
export interface GateItem {
  code: string
  level: GateLevel
  message: string
}
export interface GateReport {
  passed: boolean
  errors: number
  warns: number
  infos: number
  blockers: string[]
  summary: string
}
export function evaluateGate(items: GateItem[]): GateReport {
  const errors = items.filter((item) => item.level === 'error')
  const warns = items.filter((item) => item.level === 'warn')
  const infos = items.filter((item) => item.level === 'info')
  const uniqueBlockers: string[] = []
  const seen = new Set<string>()
  for (const item of errors) {
    if (seen.has(item.code)) continue
    seen.add(item.code)
    uniqueBlockers.push(item.message)
  }
  const passed = errors.length === 0
  return {
    passed,
    errors: errors.length,
    warns: warns.length,
    infos: infos.length,
    blockers: uniqueBlockers,
    summary: passed
      ? `门禁通过：0 error / ${warns.length} warn / ${infos.length} info，可以出包`
      : `出包被阻断：${errors.length} 个 error（${uniqueBlockers.length} 类问题）。修掉 error 后才能出包；warn 不影响出包但建议处理。`
  }
}
export function assertGatePassed(report: GateReport): void {
  if (report.passed) return
  const lines = [
    `出包被阻断：还有 ${report.errors} 个 error。`,
    ...report.blockers.slice(0, 6).map((message) => `· ${message}`)
  ]
  if (report.blockers.length > 6) lines.push(`· 还有 ${report.blockers.length - 6} 类问题未列出`)
  lines.push('这不是可以忽略的警告：修掉上面每一项再出包，或者先把那一镜从时间线移除。')
  throw new Error(lines.join('\n'))
}
export interface GateCheckSpec {
  code: string
  label: string
  source: string
  level: GateLevel
}
export const GATE_CHECKS: GateCheckSpec[] = [
  { code: 'frame-shortfall', label: '帧数不足（时间线已按实测重算，禁止补帧）', source: 'C-01', level: 'warn' },
  { code: 'no-visual', label: '有镜头没有画面', source: 'C-01', level: 'error' },
  { code: 'hardsub', label: '画面里有内嵌字幕', source: 'HR-01', level: 'error' },
  { code: 'seam-repeat', label: '接缝重复 / 静帧', source: 'C-06', level: 'error' },
  { code: 'still-frame', label: '镜头是静帧（画面不动）', source: 'C-06', level: 'error' },
  { code: 'silent-film', label: '成片整段近乎无声', source: 'C-04', level: 'warn' },
  { code: 'music-vocal', label: '配乐疑似有人声', source: 'C-08', level: 'error' },
  { code: 'music-declaration', label: '配乐缺纯器乐声明', source: 'C-08', level: 'warn' },
  { code: 'long-silence', label: '成片出现长段静音', source: 'C-04', level: 'warn' },
  { code: 'uniform-duration', label: '全片时长等长（催眠效应）', source: 'C-07', level: 'error' },
  { code: 'adjacent-same-duration', label: '相邻段时长相同（像节拍器）', source: 'C-07', level: 'warn' },
  { code: 'overlong-line', label: '台词单句超过 20 字（配音塞不进镜头）', source: 'C-07', level: 'warn' },
  { code: 'weak-opening', label: '首镜是远景空镜（前 5 秒定生死）', source: 'BATCH 2', level: 'error' },
  { code: 'adjacent-same-size', label: '相邻镜景别相同（像 PPT）', source: 'BATCH 2', level: 'warn' },
  { code: 'no-reaction-shot', label: '段落缺反应镜（动作-反应单元断裂）', source: 'BATCH 2', level: 'warn' },
  { code: 'subtitle-missing', label: '有对白但没有字幕', source: 'HR-01', level: 'warn' }
]
export function missingGateChecks(present: string[]): GateCheckSpec[] {
  const set = new Set(present)
  return GATE_CHECKS.filter((spec) => !set.has(spec.code))
}
export function groupGateItems(items: GateItem[]): { errors: GateItem[]; warns: GateItem[]; infos: GateItem[] } {
  return {
    errors: items.filter((item) => item.level === 'error'),
    warns: items.filter((item) => item.level === 'warn'),
    infos: items.filter((item) => item.level === 'info')
  }
}
