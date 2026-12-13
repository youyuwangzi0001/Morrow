import { loadPromptKit } from './prompt-kit'
export const VOICE_BAND_LOW_HZ = 300
export const VOICE_BAND_HIGH_HZ = 3400
export const VOCAL_DIFF_THRESHOLD_DB = 2
export const INSTRUMENTAL_DECLARATION = loadPromptKit().music.declaration
export const INSTRUMENT_PALETTE: Record<string, string[]> = loadPromptKit().music.palette
export interface VocalBandVerdict {
  fullDb: number | null
  bandDb: number | null
  diffDb: number | null
  verdict: 'vocal' | 'instrumental' | 'unknown'
  reason: string
}
export function judgeVocalBand(fullDb: number | null, bandDb: number | null): VocalBandVerdict {
  if (fullDb === null || bandDb === null || !Number.isFinite(fullDb) || !Number.isFinite(bandDb)) {
    return { fullDb, bandDb, diffDb: null, verdict: 'unknown', reason: '读不到响度，无法判定配乐里有没有人声' }
  }
  const diff = Math.round((fullDb - bandDb) * 10) / 10
  if (diff > VOCAL_DIFF_THRESHOLD_DB) {
    return {
      fullDb,
      bandDb,
      diffDb: diff,
      verdict: 'instrumental',
      reason: `全频 ${fullDb}dB / 语音频段 ${bandDb}dB，差 ${diff}dB > ${VOCAL_DIFF_THRESHOLD_DB}dB，判为纯器乐`
    }
  }
  return {
    fullDb,
    bandDb,
    diffDb: diff,
    verdict: 'vocal',
    reason: `全频 ${fullDb}dB / 语音频段 ${bandDb}dB，差 ${diff}dB ≤ ${VOCAL_DIFF_THRESHOLD_DB}dB，疑似有人声（配乐里出现人声会变成假语言）`
  }
}
export interface DeclarationCheck {
  ok: boolean
  missing: string[]
  reason: string
}
export function checkInstrumentalDeclaration(caption: string): DeclarationCheck {
  const text = caption.trim()
  const missing: string[] = []
  if (!text) {
    return { ok: false, missing: ['整段 caption 为空'], reason: '配乐提示词是空的，必须写明乐器编制与纯器乐声明' }
  }
  const hasDeclaration = /strictly instrumental/i.test(text) && /no vocals/i.test(text)
  if (!hasDeclaration) missing.push(`缺少声明句「${INSTRUMENTAL_DECLARATION}」`)
  const lower = text.toLowerCase()
  const instruments = Object.values(INSTRUMENT_PALETTE).flat()
  const hasInstrument = instruments.some((name) => lower.includes(name.toLowerCase()))
  if (!hasInstrument) missing.push('缺少正向乐器编制描述（如 felt piano / cello drone / brushed ride）')
  const onlyNegative = /无人声|no\s+vocals?/i.test(text) && !hasInstrument
  if (onlyNegative) missing.push('只有否定式约束，没有正向描述乐器编制')
  const ok = missing.length === 0
  return {
    ok,
    missing,
    reason: ok ? '纯器乐声明完整：有正向乐器编制与英文收尾句' : `纯器乐声明不完整：${missing.join('；')}`
  }
}
export function buildInstrumentalCaption(mood: string, extra?: string): string {
  const palette = INSTRUMENT_PALETTE[mood] ?? INSTRUMENT_PALETTE.warm
  const lead = palette.slice(0, 3).join(', ')
  const tail = palette.slice(3).join(', ')
  const body = `Sparse ${lead}${tail ? `, with ${tail}` : ''}`
  const custom = extra?.trim() ? ` ${extra.trim()}` : ''
  return `${body}.${custom} ${INSTRUMENTAL_DECLARATION}.`
}
export interface MusicAudit {
  declaration: DeclarationCheck
  band: VocalBandVerdict
  passed: boolean
  reason: string
}
export function auditMusicTrack(caption: string, fullDb: number | null, bandDb: number | null): MusicAudit {
  const declaration = checkInstrumentalDeclaration(caption)
  const band = judgeVocalBand(fullDb, bandDb)
  const passed = declaration.ok && band.verdict === 'instrumental'
  const problems: string[] = []
  if (!declaration.ok) problems.push(declaration.reason)
  if (band.verdict === 'vocal') problems.push(band.reason)
  if (band.verdict === 'unknown') problems.push(band.reason)
  return {
    declaration,
    band,
    passed,
    reason: passed
      ? `配乐通过：${declaration.reason}；${band.reason}`
      : problems.join('；')
  }
}
