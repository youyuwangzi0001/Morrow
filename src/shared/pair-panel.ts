import type { PairDeviceView, PairIssueResult } from './types'
export const PAIR_WARN_SECONDS = 15
export const PAIR_TTL_MS = 90_000
export type PairPanelPhase =
  | 'idle'
  | 'live'
  | 'expired'
export interface PairPanelView {
  phase: PairPanelPhase
  remainingSeconds: number
  remainingRatio: number
  urgent: boolean
  fingerprintMissing: boolean
  hint: string
}
export function pairPanelView(ticket: PairIssueResult | null, now: number): PairPanelView {
  if (!ticket) {
    return {
      phase: 'idle',
      remainingSeconds: 0,
      remainingRatio: 0,
      urgent: false,
      fingerprintMissing: false,
      hint: ''
    }
  }
  const remainingMs = Math.max(0, ticket.expiresAt - now)
  const remainingSeconds = Math.ceil(remainingMs / 1000)
  const remainingRatio = Math.min(1, Math.max(0, remainingMs / PAIR_TTL_MS))
  const expired = remainingMs <= 0
  return {
    phase: expired ? 'expired' : 'live',
    remainingSeconds: expired ? 0 : remainingSeconds,
    remainingRatio: expired ? 0 : remainingRatio,
    urgent: !expired && remainingSeconds <= PAIR_WARN_SECONDS,
    fingerprintMissing: !ticket.hasFingerprint,
    hint: expired
      ? '这张配对码已经失效。在下面重新生成一张，手机上用新的那张。'
      : ticket.hasFingerprint
        ? ''
        : '局域网直连没有起来，配对码里缺证书指纹。手机侧会拒绝完成配对 —— 先检查网络与端口占用，再重新生成。'
  }
}
export type DeviceListPhase = 'loading' | 'error' | 'empty' | 'ready'
export function deviceListPhase(input: {
  loading: boolean
  error: string | null
  devices: PairDeviceView[]
}): DeviceListPhase {
  if (input.loading) return 'loading'
  if (input.error) return 'error'
  if (input.devices.length === 0) return 'empty'
  return 'ready'
}
export function deviceLabel(device: PairDeviceView): string {
  if (device.name && device.name.trim().length > 0) return device.name.trim()
  return device.deviceId
}
export function formatPairedAt(at: number): string {
  if (!Number.isFinite(at) || at <= 0) return '时间未知'
  const d = new Date(at)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`
}
export function revokeConfirmText(device: PairDeviceView): string {
  const label = deviceLabel(device)
  return `撤销「${label}」？\n这台手机下一次请求会立刻被拒绝，需要重新配对才能再用。`
}
export const PAIR_REQUEST_PREFIX = 'MORROWPAIR1.'
export function parsePairRequest(
  raw: string
): { ok: true; pubKey: string; deviceId: string | null } | { ok: false; reason: string } {
  const text = raw.trim()
  if (text.length === 0) return { ok: false, reason: '先粘贴手机上的配对请求。' }
  if (!text.startsWith(PAIR_REQUEST_PREFIX)) {
    if (text.startsWith('eyJ')) {
      return { ok: false, reason: '这是一张配对码，不是配对请求。配对码要粘到手机上，方向反了。' }
    }
    const decoded = tryDecodeBase64(text)
    if (decoded && decoded.length === 65 && decoded[0] === 0x04) {
      return { ok: true, pubKey: text, deviceId: null }
    }
    return { ok: false, reason: `配对请求应以 ${PAIR_REQUEST_PREFIX} 开头（或直接粘贴手机公钥）。` }
  }
  const payload = text.slice(PAIR_REQUEST_PREFIX.length)
  const json = tryDecodeUtf8(payload)
  if (!json) return { ok: false, reason: '配对请求的内容解不开（可能复制不完整）。' }
  let parsed: unknown
  try {
    parsed = JSON.parse(json)
  } catch {
    return { ok: false, reason: '配对请求的内容不是合法格式（可能复制时漏了一段）。' }
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { ok: false, reason: '配对请求的内容不是合法格式。' }
  }
  const obj = parsed as Record<string, unknown>
  const pubKey = obj.pubKey
  if (typeof pubKey !== 'string' || pubKey.length === 0) {
    return { ok: false, reason: '配对请求里没有公钥。让手机重新复制一次。' }
  }
  const bytes = tryDecodeBase64(pubKey)
  if (!bytes || bytes.length !== 65 || bytes[0] !== 0x04) {
    return { ok: false, reason: '公钥格式不对（应为 65 字节未压缩点）。让手机重新生成后复制。' }
  }
  if (!isP256Point(bytes)) {
    return { ok: false, reason: '这个公钥不在 P-256 曲线上（可能复制时缺了一段）。让手机重新复制一次。' }
  }
  const deviceId = typeof obj.deviceId === 'string' && obj.deviceId.length > 0 ? obj.deviceId : null
  return { ok: true, pubKey, deviceId }
}
export function isP256Point(raw: Uint8Array): boolean {
  if (raw.length !== 65 || raw[0] !== 0x04) return false
  const x = bytesToBigInt(raw.subarray(1, 33))
  const y = bytesToBigInt(raw.subarray(33, 65))
  const p = P256_P
  if (x >= p || y >= p) return false
  const left = (y * y) % p
  const right = mod(x * x * x - 3n * x + P256_B, p)
  return left === right
}
const P256_P = 0xffffffff00000001000000000000000000000000ffffffffffffffffffffffffn
const P256_B = 0x5ac635d8aa3a93e7b3ebbd55769886bc651d06b0cc53b0f63bce3c3e27d2604bn
function bytesToBigInt(bytes: Uint8Array): bigint {
  let out = 0n
  for (const b of bytes) out = (out << 8n) | BigInt(b)
  return out
}
function mod(a: bigint, m: bigint): bigint {
  const r = a % m
  return r < 0n ? r + m : r
}
function tryDecodeBase64(text: string): Uint8Array | null {
  if (!/^[A-Za-z0-9+/=_-]+$/.test(text)) return null
  const std = text.replace(/-/g, '+').replace(/_/g, '/')
  const padded = std + '='.repeat((4 - (std.length % 4)) % 4)
  try {
    const bin = atob(padded)
    const out = new Uint8Array(bin.length)
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
    return out
  } catch {
    return null
  }
}
function tryDecodeUtf8(base64url: string): string | null {
  const bytes = tryDecodeBase64(base64url)
  if (!bytes) return null
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    return null
  }
}
