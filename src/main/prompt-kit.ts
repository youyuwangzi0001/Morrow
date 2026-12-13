import { gunzipSync } from 'node:zlib'
import { PROMPTS_BUNDLE } from '../generated/prompts.bundle'
export interface PromptKit {
  systemPrompts: {
    BLUEPRINT_SYSTEM: string
    LONG_BLUEPRINT_TOP_SYSTEM: string
    LONG_BLUEPRINT_CAST_SYSTEM: string
    LONG_BLUEPRINT_UNITS_SYSTEM: string
    OUTLINE_SYSTEM: string
    STORYBOARD_SYSTEM: string
    PROSE_SYSTEM: string
  }
  v4: {
    audioLines: { soundscapeSuffix: string; music: string; noSubtitles: string }
    lines: Record<string, string>
  }
  adapter: {
    shotSizes: string[]
    cameraMoves: string[]
    cues: string[]
    fallbacks: Record<string, string>
  }
  hand: {
    tail: string
    templates: Record<string, string>
    staticTemplate: string
    defaultTemplate: string
  }
  music: {
    declaration: string
    palette: Record<string, string[]>
    captionBody: string
  }
}
export interface CreativeMastersBundle {
  version: number
  masters: Record<string, { skill: string; methodology: Record<string, string> }>
}
interface PromptBundle extends CreativeMastersBundle {
  kit: PromptKit
}
function decodeBundle(): PromptBundle {
  const raw = Buffer.from(PROMPTS_BUNDLE, 'base64').reverse()
  for (let index = 0; index < raw.length; index++) raw[index] ^= 0x5a
  return JSON.parse(gunzipSync(raw).toString('utf8')) as PromptBundle
}
let decoded: PromptBundle | null = null
function bundle(): PromptBundle {
  if (!decoded) decoded = decodeBundle()
  return decoded
}
export function loadPromptKit(): PromptKit {
  return bundle().kit
}
export function loadCreativeMasters(): CreativeMastersBundle {
  return { version: bundle().version, masters: bundle().masters }
}
