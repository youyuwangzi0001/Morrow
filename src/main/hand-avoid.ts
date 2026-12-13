import { loadPromptKit } from './prompt-kit'
export interface HandSemanticHit {
  text: string
  kind: 'body' | 'finger' | 'grip' | 'gesture'
  word: string
}
const BODY_WORDS = ['手', '手掌', '手背', '手腕', '双手', '一只手', '两手', '指缘', '袖口']
const FINGER_WORDS = ['手指', '拇指', '食指', '中指', '无名指', '小指', '指甲', '指腹', '指尖', '指节', '指根']
const GRIP_WORDS = ['握住', '握着', '握紧', '紧握', '握持', '抓起', '抓住', '攥', '捏住', '捏着', '托着', '端着', '拎着', '提着']
const GESTURE_WORDS = ['抬起', '抚摸', '擦拭', '抹开', '抹了', '推开', '递', '接过', '按下', '按压', '指着', '摆手', '招手', '摊开', '比划', '平放']
const PROP_WORDS = [
  '铅笔', '钢笔', '笔尖', '毛笔', '尺', '尺带', '卷尺', '照片', '相框', '信纸', '信封', '纸张', '书本', '书页',
  '杯子', '茶杯', '碗', '盘子', '刀', '剪刀', '钥匙', '门把手', '开关', '按钮', '屏幕', '手机', '相机',
  '伞', '伞柄', '雨伞', '灯笼', '烛台', '蜡烛', '绳子', '绳索', '布料', '窗帘', '被角', '衣角', '纸鹤', '折纸'
]
const IMPLICIT_HAND_ACTIONS = [
  '起身', '站起来', '坐下', '蹲下', '弯腰', '捡起', '捡', '拾起', '伸手', '掏', '翻找', '打开抽屉',
  '拉开', '关上', '拿起', '放下', '推动', '搬', '抱', '扶', '拉扯', '脱下', '穿上', '系上', '解开',
  '擦拭', '梳理', '端着', '递给', '接过', '握着', '握着伞'
]
const ALL_WORDS: Array<{ words: string[]; kind: HandSemanticHit['kind'] }> = [
  { words: FINGER_WORDS, kind: 'finger' },
  { words: GRIP_WORDS, kind: 'grip' },
  { words: GESTURE_WORDS, kind: 'gesture' },
  { words: BODY_WORDS, kind: 'body' },
  { words: IMPLICIT_HAND_ACTIONS, kind: 'gesture' }
]
export function detectHandSemantics(text: string): HandSemanticHit[] {
  if (!text) return []
  const hits: HandSemanticHit[] = []
  const taken = new Set<number>()
  const flattened = ALL_WORDS.flatMap((group) => group.words.map((word) => ({ word, kind: group.kind })))
    .sort((a, b) => b.word.length - a.word.length)
  for (const item of flattened) {
    let from = 0
    while (from < text.length) {
      const at = text.indexOf(item.word, from)
      if (at < 0) break
      from = at + item.word.length
      let overlap = false
      for (let index = at; index < at + item.word.length; index++) {
        if (taken.has(index)) {
          overlap = true
          break
        }
      }
      if (overlap) continue
      for (let index = at; index < at + item.word.length; index++) taken.add(index)
      hits.push({ text: item.word, kind: item.kind, word: item.word })
    }
  }
  return hits.sort((a, b) => text.indexOf(a.text) - text.indexOf(b.text))
}
export interface HandAvoidResult {
  rewritten: boolean
  original: string
  text: string
  hits: HandSemanticHit[]
  note: string
}
export function findProp(text: string): string | null {
  const normalize = (word: string): string => {
    if (/伞柄|伞骨|伞面/.test(word)) return '伞'
    if (/尺带|卷尺/.test(word)) return '尺'
    if (/笔尖|钢笔|毛笔/.test(word)) return '铅笔'
    if (/相框/.test(word)) return '照片'
    return word
  }
  for (const prop of PROP_WORDS) {
    if (text.includes(prop)) return normalize(prop)
  }
  return null
}
export function rewriteHandAction(text: string): HandAvoidResult {
  const hits = detectHandSemantics(text)
  if (!hits.length) {
    return { rewritten: false, original: text, text, hits: [], note: '没有手部语义，未改写' }
  }
  const topProp = findProp(text)
  const clauses = text
    .split(/[，。；、,;]/)
    .map((part) => part.trim())
    .filter(Boolean)
  const kept: string[] = []
  const objectMotions = new Map<string, string[]>()
  for (const clause of clauses) {
    const clauseHits = detectHandSemantics(clause)
    if (!clauseHits.length) {
      if (/^[他她它](把|将|拿|用)?$/.test(clause)) continue
      if (/^[他她它]把/.test(clause) && /抽|拿|取|翻|掏|端|托|递|接/.test(clause)) continue
      if (/^把/.test(clause) && /举|抬|递|接|按|压|推|拉|抹|擦/.test(clause)) continue
      if (/把/.test(clause) && /收|合|卷|展|开|转|放|拿|抽|拉/.test(clause)) {
        const prop = findProp(clause) ?? topProp
        if (prop) {
          const verbs = clause.match(/收|合|卷|展|开|转|放|抽|拉|推|压|贴|弹|滑/g) ?? []
          const bucket = objectMotions.get(prop) ?? []
          bucket.push(...verbs)
          objectMotions.set(prop, bucket)
        }
        continue
      }
      kept.push(clause)
      continue
    }
    const object = findProp(clause) ?? topProp
    if (!object) {
      continue
    }
    const motions = clauseHits
      .filter((hit) => hit.kind === 'grip' || hit.kind === 'gesture')
      .map((hit) => hit.word)
    const extraMotion = clause.match(/抽|拉|推|弹|滑|落|升|转|翻|飞|飘|滚|倾|倒|合|开|收|拢|展|延|贴|压|移/g) ?? []
    const bucket = objectMotions.get(object) ?? []
    bucket.push(...motions, ...extraMotion)
    objectMotions.set(object, bucket)
  }
  const replaced: string[] = []
  for (const [object, motions] of objectMotions) {
    replaced.push(describeObjectMotion(object, motions))
  }
  const body = [...kept, ...replaced].filter(Boolean).join('，').replace(/[。；，]+$/, '')
  const tail = loadPromptKit().hand.tail
  const next = body ? `${body}。${tail}。` : `${tail}。`
  const note = [
    `检出 ${hits.length} 处手部语义（${[...new Set(hits.map((hit) => hit.word))].join('、')}）`,
    topProp ? `已把动作转移给「${topProp}」本身` : '原句没有可依附的道具，已改为纯物体构图',
    '并追加「不出现手」的否定块'
  ].join('；')
  return { rewritten: true, original: text, text: next, hits, note }
}
function describeObjectMotion(object: string, motions: string[] = []): string {
  const joined = motions.join(' ')
  const { staticTemplate, defaultTemplate, templates } = loadPromptKit().hand
  if (!motions.length) return `${object}${staticTemplate}`
  const parts: string[] = []
  const add = (key: string): void => {
    const template = templates[key]
    if (template) parts.push(`${object}${template}`)
  }
  if (/抽|拉出|弹出/.test(joined)) add('抽|拉出|弹出')
  if (/抹|擦|涂/.test(joined)) add('抹|擦|涂')
  if (/推|挪|移/.test(joined)) add('推|挪|移')
  if (/按|压/.test(joined)) add('按|压')
  if (/递|接|交/.test(joined)) add('递|接|交')
  if (/抬|举|升/.test(joined)) add('抬|举|升')
  if (/平放|放/.test(joined)) add('平放|放')
  if (/收|合|卷/.test(joined)) add('收|合|卷')
  if (/展|开|弹/.test(joined)) add('展|开|弹')
  if (/飞|飘|滚|落/.test(joined)) add('飞|飘|滚|落')
  if (/握|抓|捏|托|端|拎|提/.test(joined)) {
    const alreadyDescribed = /收|合|卷|展|开|抽|拉|平放/.test(joined)
    if (!alreadyDescribed) add('握|抓|捏|托|端|拎|提')
  }
  if (!parts.length) parts.push(`${object}${defaultTemplate}`)
  return [...new Set(parts)].join('，')
}
export function avoidHandsInPrompt(prompt: string): {
  rewritten: boolean
  original: string
  text: string
  hits: HandSemanticHit[]
  changed: Array<{ from: string; to: string }>
} {
  const hits = detectHandSemantics(prompt)
  if (!hits.length) {
    return { rewritten: false, original: prompt, text: prompt, hits: [], changed: [] }
  }
  const segments = prompt.split(/(?<=[。！？\n])/)
  const changed: Array<{ from: string; to: string }> = []
  const text = segments
    .map((segment) => {
      if (!detectHandSemantics(segment).length) return segment
      const result = rewriteHandAction(segment.replace(/[。！？\n]+$/, ''))
      if (!result.rewritten) return segment
      changed.push({ from: segment.trim(), to: result.text })
      return result.text
    })
    .join('')
  return { rewritten: changed.length > 0, original: prompt, text, hits, changed }
}
