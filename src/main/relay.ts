import {
  createCipheriv,
  createDecipheriv,
  createECDH,
  createHash,
  createHmac,
  hkdfSync,
  randomBytes,
  timingSafeEqual
} from 'node:crypto'
import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs'
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { networkInterfaces } from 'node:os'
import { dirname, join } from 'node:path'
import { app, safeStorage } from 'electron'
import type { PairDeviceView, PairIssueResult, Result } from '../shared/types'
import { log } from './logger'
import { getSettingsStore } from './settings'
import { ChannelSelector, type ChannelView, type TierChannel, DirectChannel, ChannelPoller } from './relay-channel'
import {
  buildPhoneSnapshot,
  dispatchPhoneInvoke,
  publishPhoneEvent,
  setPhonePublisher,
  STUDIO_JOB_EVENT,
  type StudioJobPhoneEvent
} from './relay-phone'
export const ENVELOPE_VERSION = 1
export type EnvelopeKind = 'event' | 'invoke' | 'result' | 'ack'
const KINDS: readonly EnvelopeKind[] = ['event', 'invoke', 'result', 'ack']
export interface Envelope<T = unknown> {
  v: typeof ENVELOPE_VERSION
  kind: EnvelopeKind
  seq: number
  runId: string
  sessionId: string
  at: number
  body: T
}
export const ENVELOPE_INVALID = 'ENVELOPE_INVALID'
export class EnvelopeError extends Error {
  readonly code: string
  constructor(code: string, message: string) {
    super(message)
    this.code = code
    this.name = 'EnvelopeError'
  }
}
export function isValidEnvelope(value: unknown): value is Envelope {
  if (value === null || typeof value !== 'object') return false
  const e = value as Record<string, unknown>
  if (e.v !== ENVELOPE_VERSION) return false
  if (typeof e.kind !== 'string' || !KINDS.includes(e.kind as EnvelopeKind)) return false
  if (typeof e.seq !== 'number' || !Number.isInteger(e.seq) || e.seq < 1) return false
  if (typeof e.runId !== 'string') return false
  if (typeof e.sessionId !== 'string') return false
  if (typeof e.at !== 'number' || !Number.isFinite(e.at)) return false
  if (!('body' in e)) return false
  return true
}
export function requireEnvelope(value: unknown): Envelope {
  if (!isValidEnvelope(value)) {
    throw new EnvelopeError(ENVELOPE_INVALID, '信封结构不合法')
  }
  return value
}
export class SeqAllocator {
  private next = 1
  take(): number {
    return this.next++
  }
  peek(): number {
    return this.next
  }
  reset(): void {
    this.next = 1
  }
}
export function makeEnvelope<T>(alloc: SeqAllocator, kind: EnvelopeKind, init: { runId?: string; sessionId?: string; at: number }, body: T): Envelope<T> {
  return {
    v: ENVELOPE_VERSION,
    kind,
    seq: alloc.take(),
    runId: init.runId ?? '',
    sessionId: init.sessionId ?? '',
    at: init.at,
    body
  }
}
export function checkSeq(expected: number, received: number): { ok: true } | { ok: false; duplicate: true } | { ok: false; gap: number } {
  if (received === expected) return { ok: true }
  if (received < expected) return { ok: false, duplicate: true }
  return { ok: false, gap: received - expected }
}
export const FRAME_TAMPERED = 'FRAME_TAMPERED'
export const FRAME_REPLAYED = 'FRAME_REPLAYED'
export const FRAME_MALFORMED = 'FRAME_MALFORMED'
export class FrameError extends Error {
  readonly code: string
  constructor(code: string, message: string) {
    super(message)
    this.code = code
    this.name = 'FrameError'
  }
}
export type Direction = 'phone-to-desktop' | 'desktop-to-phone'
export interface SealedFrame {
  n: string
  c: string
}
export interface SecureChannelOptions {
  sessionKey: string
  connectionSalt: string
  deviceId: string
}
const KEY_BYTES = 32
const NONCE_BYTES = 12
const TAG_BYTES = 16
export class SecureChannel {
  private readonly keys: Record<Direction, Buffer>
  private readonly aadPrefix: Record<Direction, Buffer>
  private readonly sendCounter: Record<Direction, number> = { 'phone-to-desktop': 0, 'desktop-to-phone': 0 }
  private readonly recvCounter: Record<Direction, number> = { 'phone-to-desktop': -1, 'desktop-to-phone': -1 }
  private readonly salt: Buffer
  constructor(options: SecureChannelOptions) {
    const ikm = Buffer.from(options.sessionKey, 'base64')
    if (ikm.length === 0) throw new FrameError(FRAME_MALFORMED, 'sessionKey 不能为空')
    this.salt = Buffer.from(options.connectionSalt, 'base64')
    if (this.salt.length !== 16) {
      throw new FrameError(FRAME_MALFORMED, 'connectionSalt 必须是 16 字节（防止 nonce 重用）')
    }
    const derive = (direction: Direction): Buffer =>
      Buffer.from(
        hkdfSync('sha256', ikm, this.salt, Buffer.from(`morrow-frame:v1:${direction}:${options.deviceId}`), KEY_BYTES)
      )
    this.keys = {
      'phone-to-desktop': derive('phone-to-desktop'),
      'desktop-to-phone': derive('desktop-to-phone')
    }
    this.aadPrefix = {
      'phone-to-desktop': Buffer.from(`morrow-frame:v1|${options.deviceId}|${direction2tag('phone-to-desktop')}|`, 'utf8'),
      'desktop-to-phone': Buffer.from(`morrow-frame:v1|${options.deviceId}|${direction2tag('desktop-to-phone')}|`, 'utf8')
    }
  }
  seal(direction: Direction, plaintext: Uint8Array | string): SealedFrame {
    const counter = this.sendCounter[direction]
    this.sendCounter[direction] = counter + 1
    const nonce = nonceFor(counter)
    const key = this.keys[direction]
    const cipher = createCipheriv('aes-256-gcm', key, nonce)
    cipher.setAAD(aadFor(this.aadPrefix[direction], counter))
    const body = typeof plaintext === 'string' ? Buffer.from(plaintext, 'utf8') : Buffer.from(plaintext)
    const ct = Buffer.concat([cipher.update(body), cipher.final()])
    const tag = cipher.getAuthTag()
    return {
      n: String(counter),
      c: Buffer.concat([ct, tag]).toString('base64url')
    }
  }
  open(direction: Direction, frame: unknown): Buffer {
    if (frame === null || typeof frame !== 'object') {
      throw new FrameError(FRAME_MALFORMED, '帧不是对象')
    }
    const f = frame as Record<string, unknown>
    if (typeof f.n !== 'string' || typeof f.c !== 'string') {
      throw new FrameError(FRAME_MALFORMED, '帧缺少 n 或 c')
    }
    if (!/^\d+$/.test(f.n)) throw new FrameError(FRAME_MALFORMED, '计数不是非负整数')
    const counter = Number(f.n)
    if (!Number.isSafeInteger(counter) || counter < 0) {
      throw new FrameError(FRAME_MALFORMED, '计数超出安全范围')
    }
    if (counter <= this.recvCounter[direction]) {
      throw new FrameError(FRAME_REPLAYED, `计数 ${counter} 不新于已见 ${this.recvCounter[direction]}，拒绝重放`)
    }
    let payload: Buffer
    try {
      payload = Buffer.from(f.c, 'base64url')
    } catch {
      throw new FrameError(FRAME_MALFORMED, '密文不是合法 base64url')
    }
    if (payload.length < TAG_BYTES) {
      throw new FrameError(FRAME_MALFORMED, '密文短于 GCM tag 长度')
    }
    const ct = payload.subarray(0, payload.length - TAG_BYTES)
    const tag = payload.subarray(payload.length - TAG_BYTES)
    const decipher = createDecipheriv('aes-256-gcm', this.keys[direction], nonceFor(counter))
    decipher.setAAD(aadFor(this.aadPrefix[direction], counter))
    decipher.setAuthTag(tag)
    let plain: Buffer
    try {
      plain = Buffer.concat([decipher.update(ct), decipher.final()])
    } catch {
      throw new FrameError(FRAME_TAMPERED, 'GCM 认证失败：密文、AAD 或密钥不匹配')
    }
    this.recvCounter[direction] = counter
    return plain
  }
  sentCount(direction: Direction): number {
    return this.sendCounter[direction]
  }
  acceptedCount(direction: Direction): number {
    return this.recvCounter[direction]
  }
}
export function newConnectionSalt(): string {
  return randomBytes(16).toString('base64')
}
function direction2tag(direction: Direction): string {
  return direction === 'phone-to-desktop' ? 'p2d' : 'd2p'
}
function nonceFor(counter: number): Buffer {
  const nonce = Buffer.alloc(NONCE_BYTES)
  nonce.writeUInt32BE(0, 0)
  nonce.writeBigUInt64BE(BigInt(counter), 4)
  return nonce
}
function aadFor(prefix: Buffer, counter: number): Buffer {
  const suffix = Buffer.alloc(8)
  suffix.writeBigUInt64BE(BigInt(counter), 0)
  return Buffer.concat([prefix, suffix])
}
export function sameBytes(a: Buffer | Uint8Array, b: Buffer | Uint8Array): boolean {
  if (a.length !== b.length) return false
  return timingSafeEqual(Buffer.from(a), Buffer.from(b))
}
export interface TlsMaterial {
  key: string
  cert: string
  fingerprint: string
}
export interface SafeStorageLike {
  isEncryptionAvailable(): boolean
  encryptString(plainText: string): Buffer
  decryptString(encrypted: Buffer): string
}
export interface TlsStoreOptions {
  dataDir: string
  safeStorage: SafeStorageLike
  days?: number
  generate?: () => Promise<{ private: string; cert: string }>
}
export function certPathIn(dataDir: string): string {
  return join(dataDir, 'relay', 'tls.crt')
}
export function tlsKeyPathIn(dataDir: string): string {
  return join(dataDir, 'relay', 'tls-key.bin')
}
export function certFingerprint(certPem: string): string {
  const body = certPem
    .replace(/-----BEGIN CERTIFICATE-----/, '')
    .replace(/-----END CERTIFICATE-----/, '')
    .replace(/\s+/g, '')
  const der = Buffer.from(body, 'base64')
  return createHash('sha256').update(der).digest('base64url')
}
export async function loadOrCreateTls(options: TlsStoreOptions): Promise<TlsMaterial> {
  const certPath = certPathIn(options.dataDir)
  const keyPath = tlsKeyPathIn(options.dataDir)
  if (existsSync(certPath) && existsSync(keyPath)) {
    try {
      if (!options.safeStorage.isEncryptionAvailable()) {
        return generateEphemeral(options)
      }
      const cert = readFileSync(certPath, 'utf8')
      const key = options.safeStorage.decryptString(readFileSync(keyPath))
      if (!cert.includes('BEGIN CERTIFICATE') || !key.includes('PRIVATE KEY')) {
        return generateEphemeral(options)
      }
      return { key, cert, fingerprint: certFingerprint(cert) }
    } catch {
      return generateEphemeral(options)
    }
  }
  const fresh = await runGenerator(options)
  const material: TlsMaterial = {
    key: fresh.private,
    cert: fresh.cert,
    fingerprint: certFingerprint(fresh.cert)
  }
  if (!options.safeStorage.isEncryptionAvailable()) return material
  try {
    const dir = dirname(certPath)
    if (!existsSync(dir)) mkdirSync(dir, { recursive: true })
    writeFileSync(certPath, material.cert, 'utf8')
    const tmp = `${keyPath}.${randomBytes(4).toString('hex')}.tmp`
    writeFileSync(tmp, options.safeStorage.encryptString(material.key), { mode: 0o600 })
    renameSync(tmp, keyPath)
  } catch {
  }
  return material
}
async function generateEphemeral(options: TlsStoreOptions): Promise<TlsMaterial> {
  const fresh = await runGenerator(options)
  return { key: fresh.private, cert: fresh.cert, fingerprint: certFingerprint(fresh.cert) }
}
async function runGenerator(options: TlsStoreOptions): Promise<{ private: string; cert: string }> {
  if (options.generate) return options.generate()
  const mod = (await import('selfsigned')) as unknown as {
    generate: (
      attrs: Array<{ name: string; value: string }>,
      opts: Record<string, unknown>
    ) => Promise<{ private: string; cert: string }>
  }
  return mod.generate([{ name: 'commonName', value: 'morrow-lan' }], {
    days: options.days ?? 3650,
    keySize: 2048,
    algorithm: 'sha256',
    extensions: [
      {
        name: 'subjectAltName',
        altNames: [
          { type: 2, value: 'localhost' },
          { type: 7, ip: '127.0.0.1' },
          { type: 2, value: 'morrow.local' }
        ]
      }
    ]
  })
}
export const TICKET_EXPIRED = 'TICKET_EXPIRED'
export const TICKET_USED = 'TICKET_USED'
export const CODE_MISMATCH = 'CODE_MISMATCH'
export const DEVICE_REVOKED = 'DEVICE_REVOKED'
export const TICKET_INVALID = 'TICKET_INVALID'
export const CODE_ATTEMPTS_EXCEEDED = 'CODE_ATTEMPTS_EXCEEDED'
export const PAIR_PERSIST_FAILED = 'PAIR_PERSIST_FAILED'
export const TICKET_TTL_MS = 90_000
export const MAX_CODE_ATTEMPTS = 3
const PAIRING_NONCE_BYTES = 16
export type PairingErrorCode =
  | typeof TICKET_EXPIRED
  | typeof TICKET_USED
  | typeof TICKET_INVALID
  | typeof CODE_MISMATCH
  | typeof CODE_ATTEMPTS_EXCEEDED
  | typeof DEVICE_REVOKED
  | typeof PAIR_PERSIST_FAILED
export class PairingError extends Error {
  readonly code: PairingErrorCode
  constructor(code: PairingErrorCode, message: string) {
    super(message)
    this.code = code
    this.name = 'PairingError'
  }
}
export interface PairTicket {
  deviceId: string
  pubKey: string
  desktopPub: string
  nonce: string
  exp: number
  relayHint?: string
  fingerprint?: string
}
export interface PairedDevice {
  deviceId: string
  pubKey: string
  sessionKey: string
  pairedAt: number
  name?: string
}
export interface PairingStoreOptions {
  secret: Buffer
  now?: () => number
  tlsFingerprint?: string
  privateKey?: string
  devices?: {
    load: () => PairedDevice[]
    save: (devices: PairedDevice[]) => boolean | void
  }
  onDevicesChanged?: (devices: Array<{ deviceId: string; pairedAt: number; name?: string }>) => void
}
interface LiveTicket extends PairTicket {
  used: boolean
  failedAttempts: number
  code: string
}
export function derivePairingCode(sharedSecret: Buffer, nonce: string): string {
  const mac = createHmac('sha256', sharedSecret).update(`pair-code:${nonce}`).digest()
  const n = mac.readUInt32BE(0) % 1_000_000
  return n.toString().padStart(6, '0')
}
function toBase64(buf: Buffer): string {
  return buf.toString('base64')
}
function fromBase64(text: string): Buffer {
  return Buffer.from(text, 'base64')
}
function safeEqual(a: string, b: string): boolean {
  const ba = Buffer.from(a, 'utf8')
  const bb = Buffer.from(b, 'utf8')
  if (ba.length !== bb.length) return false
  return timingSafeEqual(ba, bb)
}
export function isWellFormedDevice(d: unknown): d is PairedDevice {
  if (d === null || typeof d !== 'object') return false
  const r = d as Record<string, unknown>
  return (
    typeof r.deviceId === 'string' &&
    r.deviceId.length > 0 &&
    typeof r.pubKey === 'string' &&
    typeof r.sessionKey === 'string' &&
    typeof r.pairedAt === 'number' &&
    Number.isFinite(r.pairedAt)
  )
}
export class PairingService {
  private readonly now: () => number
  private readonly tickets = new Map<string, LiveTicket>()
  private readonly devices = new Map<string, PairedDevice>()
  private readonly ecdh = createECDH('prime256v1')
  private readonly publicKey: string
  private tlsFingerprint: string | null
  private readonly store?: { load: () => PairedDevice[]; save: (devices: PairedDevice[]) => boolean | void }
  private readonly onDevicesChanged?: (
    devices: Array<{ deviceId: string; pairedAt: number; name?: string }>
  ) => void
  constructor(options: PairingStoreOptions) {
    if (!Buffer.isBuffer(options.secret) || options.secret.length < 16) {
      throw new Error('配对 HMAC 密钥至少 16 字节')
    }
    this.now = options.now ?? Date.now
    if (options.privateKey) {
      try {
        this.ecdh.setPrivateKey(Buffer.from(options.privateKey, 'base64'))
      } catch {
        this.ecdh.generateKeys()
      }
    } else {
      this.ecdh.generateKeys()
    }
    this.publicKey = toBase64(this.ecdh.getPublicKey())
    this.tlsFingerprint = options.tlsFingerprint ?? null
    this.store = options.devices
    this.onDevicesChanged = options.onDevicesChanged
    if (this.store) {
      try {
        for (const d of this.store.load()) {
          if (isWellFormedDevice(d)) this.devices.set(d.deviceId, d)
        }
      } catch {
      }
    }
  }
  desktopPublicKey(): string {
    return this.publicKey
  }
  setTlsFingerprint(fingerprint: string | null): void {
    this.tlsFingerprint = fingerprint && fingerprint.length > 0 ? fingerprint : null
  }
  hasTlsFingerprint(): boolean {
    return this.tlsFingerprint !== null
  }
  issueTicket(deviceId: string, phonePubKey: string, relayHint?: string): { ticket: PairTicket; code: string; qr: string } {
    if (!deviceId) throw new PairingError(TICKET_INVALID, 'deviceId 不能为空')
    if (!phonePubKey) throw new PairingError(TICKET_INVALID, '手机公钥不能为空')
    const nonce = randomBytes(PAIRING_NONCE_BYTES).toString('hex')
    const exp = this.now() + TICKET_TTL_MS
    const ticket: PairTicket = {
      deviceId,
      pubKey: phonePubKey,
      desktopPub: this.publicKey,
      nonce,
      exp,
      ...(relayHint ? { relayHint } : {}),
      ...(this.tlsFingerprint ? { fingerprint: this.tlsFingerprint } : {})
    }
    const shared = this.ecdh.computeSecret(fromBase64(phonePubKey))
    const code = derivePairingCode(shared, nonce)
    this.tickets.set(nonce, { ...ticket, used: false, failedAttempts: 0, code })
    const qr = Buffer.from(JSON.stringify(ticket), 'utf8').toString('base64url')
    return { ticket, code, qr }
  }
  static parseTicket(qr: string): PairTicket {
    try {
      const json = Buffer.from(qr, 'base64url').toString('utf8')
      const obj = JSON.parse(json) as Partial<PairTicket>
      if (
        !obj ||
        typeof obj.deviceId !== 'string' ||
        typeof obj.pubKey !== 'string' ||
        typeof obj.desktopPub !== 'string' ||
        typeof obj.nonce !== 'string' ||
        typeof obj.exp !== 'number'
      ) {
        throw new Error('字段缺失')
      }
      if (obj.fingerprint !== undefined && typeof obj.fingerprint !== 'string') {
        throw new Error('fingerprint 必须是字符串')
      }
      return obj as PairTicket
    } catch {
      throw new PairingError(TICKET_INVALID, '二维码内容不是合法票据')
    }
  }
  private requireUsable(nonce: string): LiveTicket {
    const t = this.tickets.get(nonce)
    if (!t) throw new PairingError(TICKET_INVALID, '票据不存在')
    if (t.used) throw new PairingError(TICKET_USED, '票据已使用，重放被拒绝')
    if (this.now() > t.exp) {
      this.tickets.delete(nonce)
      throw new PairingError(TICKET_EXPIRED, '票据已过期')
    }
    this.sweepExpired()
    return t
  }
  private sweepExpired(): void {
    const now = this.now()
    for (const [nonce, t] of this.tickets) {
      if (now > t.exp) this.tickets.delete(nonce)
    }
  }
  verifyEcho(nonceEcho: string): { deviceId: string; code: string } {
    const t = this.requireUsable(nonceEcho)
    if (!safeEqual(t.nonce, nonceEcho)) throw new PairingError(TICKET_INVALID, 'nonce 不匹配')
    return { deviceId: t.deviceId, code: t.code }
  }
  confirmCode(nonce: string, input: string): { deviceId: string } {
    const t = this.requireUsable(nonce)
    if (!safeEqual(t.code, input)) {
      t.failedAttempts += 1
      if (t.failedAttempts >= MAX_CODE_ATTEMPTS) {
        t.used = true
        throw new PairingError(CODE_ATTEMPTS_EXCEEDED, `六位码错误 ${MAX_CODE_ATTEMPTS} 次，票据已作废`)
      }
      throw new PairingError(CODE_MISMATCH, `六位码不匹配（第 ${t.failedAttempts} 次）`)
    }
    return { deviceId: t.deviceId }
  }
  completePairing(nonce: string, phonePubKey: string, name?: string): PairedDevice {
    const t = this.requireUsable(nonce)
    if (!safeEqual(t.pubKey, phonePubKey)) {
      throw new PairingError(TICKET_INVALID, '手机公钥与票据不一致')
    }
    let sessionKey: string
    try {
      sessionKey = toBase64(this.ecdh.computeSecret(fromBase64(phonePubKey)))
    } catch {
      throw new PairingError(TICKET_INVALID, '公钥格式不合法')
    }
    t.used = true
    const device: PairedDevice = {
      deviceId: t.deviceId,
      pubKey: t.pubKey,
      sessionKey,
      pairedAt: this.now(),
      ...(name ? { name } : {})
    }
    this.devices.set(t.deviceId, device)
    if (!this.persist()) {
      this.devices.delete(t.deviceId)
      t.used = false
      throw new PairingError(PAIR_PERSIST_FAILED, '配对结果无法安全保存，请检查磁盘后重试')
    }
    this.notifyChanged()
    return device
  }
  completePairingByNonce(nonce: string, name?: string): PairedDevice {
    const t = this.requireUsable(nonce)
    return this.completePairing(nonce, t.pubKey, name)
  }
  private persist(): boolean {
    if (!this.store) return true
    try {
      return this.store.save([...this.devices.values()]) !== false
    } catch {
      return false
    }
  }
  private notifyChanged(): void {
    try {
      this.onDevicesChanged?.(this.listDevices())
    } catch {
    }
  }
  requirePaired(deviceId: string): PairedDevice {
    const d = this.devices.get(deviceId)
    if (!d) throw new PairingError(DEVICE_REVOKED, '设备未配对或已被撤销')
    return d
  }
  verifyRequest(deviceId: string, channel: string, timestamp: string, signature: string, toleranceMs = 60_000): PairedDevice {
    const device = this.requirePaired(deviceId)
    const ts = Number(timestamp)
    if (!Number.isFinite(ts)) throw new PairingError(DEVICE_REVOKED, '请求缺少有效时间戳')
    if (Math.abs(this.now() - ts) > toleranceMs) {
      throw new PairingError(DEVICE_REVOKED, '请求时间戳超出允许窗口')
    }
    const expected = createHmac('sha256', fromBase64(device.sessionKey))
      .update(`${deviceId}\n${channel}\n${timestamp}`)
      .digest('base64url')
    if (!safeEqual(expected, signature)) {
      throw new PairingError(DEVICE_REVOKED, '请求签名不匹配')
    }
    return device
  }
  static signRequest(sessionKeyBase64: string, deviceId: string, channel: string, timestamp: string): string {
    return createHmac('sha256', Buffer.from(sessionKeyBase64, 'base64'))
      .update(`${deviceId}\n${channel}\n${timestamp}`)
      .digest('base64url')
  }
  revokeDevice(deviceId: string): boolean {
    const previous = this.devices.get(deviceId)
    const existed = this.devices.delete(deviceId)
    if (!existed) return false
    for (const [nonce, ticket] of this.tickets) {
      if (ticket.deviceId === deviceId) this.tickets.delete(nonce)
    }
    if (!this.persist()) {
      if (previous) this.devices.set(deviceId, previous)
      throw new PairingError(PAIR_PERSIST_FAILED, '撤销结果无法保存，设备仍在列表中，请检查磁盘后重试')
    }
    this.notifyChanged()
    return true
  }
  listDevices(): Array<{ deviceId: string; pairedAt: number; name?: string }> {
    return [...this.devices.values()].map((d) => ({
      deviceId: d.deviceId,
      pairedAt: d.pairedAt,
      ...(d.name ? { name: d.name } : {})
    }))
  }
  clearTickets(): void {
    this.tickets.clear()
  }
  liveTicketCount(): number {
    return this.tickets.size
  }
}
export interface KeyStoreOptions {
  dataDir: string
  safeStorage: SafeStorageLike
}
export interface LoadedKey {
  privateKey: string
  publicKey: string
  restored: boolean
}
export function keyPathIn(dataDir: string): string {
  return join(dataDir, 'relay', 'desktop-key.bin')
}
function publicFromPrivate(privateKeyBase64: string): string {
  const ecdh = createECDH('prime256v1')
  ecdh.setPrivateKey(Buffer.from(privateKeyBase64, 'base64'))
  return ecdh.getPublicKey().toString('base64')
}
export function loadOrCreateKey(options: KeyStoreOptions): LoadedKey {
  const path = keyPathIn(options.dataDir)
  if (existsSync(path)) {
    try {
      const encrypted = readFileSync(path)
      if (!options.safeStorage.isEncryptionAvailable()) {
        return generateTemporary()
      }
      const privateKey = options.safeStorage.decryptString(encrypted)
      if (!/^[A-Za-z0-9+/=]+$/.test(privateKey)) return generateTemporary()
      const publicKey = publicFromPrivate(privateKey)
      return { privateKey, publicKey, restored: true }
    } catch {
      return generateTemporary()
    }
  }
  const ecdh = createECDH('prime256v1')
  ecdh.generateKeys()
  const privateKey = ecdh.getPrivateKey().toString('base64')
  const publicKey = ecdh.getPublicKey().toString('base64')
  const created: LoadedKey = { privateKey, publicKey, restored: false }
  if (!options.safeStorage.isEncryptionAvailable()) return created
  try {
    const dir = dirname(path)
    if (!existsSync(dir)) mkdirSync(dir, { recursive: true })
    const encrypted = options.safeStorage.encryptString(privateKey)
    const tmp = `${path}.${randomBytes(4).toString('hex')}.tmp`
    writeFileSync(tmp, encrypted, { mode: 0o600 })
    renameSync(tmp, path)
  } catch {
    return created
  }
  return created
}
function generateTemporary(): LoadedKey {
  const ecdh = createECDH('prime256v1')
  ecdh.generateKeys()
  return {
    privateKey: ecdh.getPrivateKey().toString('base64'),
    publicKey: ecdh.getPublicKey().toString('base64'),
    restored: false
  }
}
export function deleteKey(dataDir: string): boolean {
  const path = keyPathIn(dataDir)
  if (!existsSync(path)) return false
  try {
    unlinkSync(path)
    return true
  } catch {
    return false
  }
}
const STORE_VERSION = 1
interface StoreFile {
  v: number
  devices: PairedDevice[]
}
export function devicesPathIn(dataDir: string): string {
  return join(dataDir, 'relay', 'devices.bin')
}
export interface DeviceStoreOptions {
  dataDir: string
  safeStorage: SafeStorageLike
}
export function loadDevices(options: DeviceStoreOptions): PairedDevice[] {
  const path = devicesPathIn(options.dataDir)
  if (!existsSync(path)) return []
  if (!options.safeStorage.isEncryptionAvailable()) return []
  try {
    const encrypted = readFileSync(path)
    const json = options.safeStorage.decryptString(encrypted)
    const parsed = JSON.parse(json) as Partial<StoreFile>
    if (parsed?.v !== STORE_VERSION || !Array.isArray(parsed.devices)) return []
    return parsed.devices.filter(isWellFormedDevice)
  } catch {
    return []
  }
}
export function saveDevices(options: DeviceStoreOptions, devices: PairedDevice[]): boolean {
  if (!options.safeStorage.isEncryptionAvailable()) return false
  const path = devicesPathIn(options.dataDir)
  try {
    const dir = dirname(path)
    if (!existsSync(dir)) mkdirSync(dir, { recursive: true })
    const payload: StoreFile = { v: STORE_VERSION, devices }
    const encrypted = options.safeStorage.encryptString(JSON.stringify(payload))
    const tmp = `${path}.${randomBytes(4).toString('hex')}.tmp`
    writeFileSync(tmp, encrypted, { mode: 0o600 })
    renameSync(tmp, path)
    return true
  } catch {
    return false
  }
}
export function clearDevices(options: DeviceStoreOptions): boolean {
  const path = devicesPathIn(options.dataDir)
  if (!existsSync(path)) return true
  try {
    unlinkSync(path)
    return true
  } catch {
    return false
  }
}
export const RELAY_DISABLED = 'RELAY_DISABLED'
function toResultError(err: unknown): { code: string; message: string } {
  if (err instanceof PairingError) {
    return { code: err.code, message: err.message }
  }
  return { code: 'PAIR_FAILED', message: err instanceof Error ? err.message : '配对操作失败' }
}
export function issuePairTicket(
  pairing: PairingService | null,
  input: { deviceId: string; phonePubKey: string; relayHint?: string }
): Result<PairIssueResult> {
  if (!pairing) {
    return {
      ok: false,
      error: { code: RELAY_DISABLED, message: '远程通道没有开启。先在「远程通道」里打开它，再生成配对码。' }
    }
  }
  try {
    const { ticket, code, qr } = pairing.issueTicket(input.deviceId, input.phonePubKey, input.relayHint)
    return {
      ok: true,
      data: {
        qr,
        code,
        expiresAt: ticket.exp,
        nonce: ticket.nonce,
        hasFingerprint: typeof ticket.fingerprint === 'string' && ticket.fingerprint.length > 0,
        ...(typeof ticket.relayHint === 'string' && ticket.relayHint.length > 0
          ? { relayHint: ticket.relayHint }
          : {})
      }
    }
  } catch (err) {
    return { ok: false, error: toResultError(err) }
  }
}
export function listPairDevices(pairing: PairingService | null): Result<PairDeviceView[]> {
  if (!pairing) {
    return {
      ok: false,
      error: { code: RELAY_DISABLED, message: '远程通道没有开启。' }
    }
  }
  try {
    return { ok: true, data: pairing.listDevices() }
  } catch (err) {
    return { ok: false, error: toResultError(err) }
  }
}
export function revokePairDevice(
  pairing: PairingService | null,
  deviceId: string
): Result<{ revoked: boolean }> {
  if (!pairing) {
    return {
      ok: false,
      error: { code: RELAY_DISABLED, message: '远程通道没有开启。' }
    }
  }
  if (!deviceId || typeof deviceId !== 'string') {
    return { ok: false, error: { code: 'INVALID_DEVICE_ID', message: '设备标识为空' } }
  }
  try {
    const revoked = pairing.revokeDevice(deviceId)
    if (revoked) directChannel?.disconnectDevice(deviceId)
    return { ok: true, data: { revoked } }
  } catch (err) {
    return { ok: false, error: toResultError(err) }
  }
}
export function remainingMs(expiresAt: number, now = Date.now()): number {
  return Math.max(0, expiresAt - now)
}
export function isExpired(expiresAt: number, now = Date.now()): boolean {
  return now > expiresAt
}
export const PAIR_TTL_SECONDS = Math.round(TICKET_TTL_MS / 1000)
export type RelayHandler = (payload: unknown) => Promise<unknown>
export interface RelayResult<T = unknown> {
  ok: boolean
  data?: T
  error?: { code: string; message: string; hint?: string }
}
const bound = new Map<string, RelayHandler>()
export function bindChannel(channel: string, handler: RelayHandler): void {
  if (bound.has(channel)) throw new Error(`relay 通道重复绑定：${channel}`)
  bound.set(channel, handler)
}
export function resetBindings(): void {
  bound.clear()
}
export function boundChannels(): readonly string[] {
  return [...bound.keys()]
}
export function unboundAllowed(allowed: readonly string[]): readonly string[] {
  return allowed.filter((c) => !bound.has(c))
}
export async function dispatch(channel: string, payload: unknown): Promise<RelayResult> {
  const handler = bound.get(channel)
  if (!handler) {
    return {
      ok: false,
      error: { code: 'NOT_BOUND', message: `通道未绑定实现：${channel}` }
    }
  }
  try {
    const data = await handler(payload)
    return { ok: true, data }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    const code = (err as { code?: string })?.code ?? 'RELAY_ERROR'
    return { ok: false, error: { code, message } }
  }
}
interface AllowEntry {
  readonly channel: string
  readonly why: string
}
const ENTRIES: readonly AllowEntry[] = [
  { channel: 'app:bootstrap', why: '冷启动取全量状态，工位页首屏依赖它' },
  { channel: 'session:list', why: '工位页会话列表（只读）' },
  { channel: 'session:load', why: '对话页加载单个会话（只读）' },
  { channel: 'session:rename', why: '会话重命名：可从标题识别，误操作可改回' },
  { channel: 'chat:send', why: '手机发新指令（核心能力）' },
  { channel: 'chat:cancel', why: '停止正在运行的回合，避免失控消耗' },
  { channel: 'chat:regenerate', why: '重新生成上一条回答（蓝图白名单原文）' },
  { channel: 'permission:respond', why: '审批通过/拒绝（蓝图称手机端最重要功能）' },
  { channel: 'question:respond', why: '回答 Agent 的提问，否则任务会一直等' },
  { channel: 'collaboration:projection', why: '成员卡与总目标卡的数据来源（只读）' },
  { channel: 'collaboration:send-message', why: '给某个成员补充要求，继续跑' },
  { channel: 'collaboration:stop-task', why: '停掉某个跑偏的任务' },
  { channel: 'collaboration:retry-task', why: '重试失败任务' },
  { channel: 'collaboration:reactivate', why: '重新激活已结束的成员（蓝图白名单中风险写）' },
  { channel: 'artifact:read', why: '作品页读成品内容（只读）' },
  { channel: 'artifact:versions', why: '版本列表（只读）' },
  { channel: 'artifact:export', why: '导出工程包：蓝图 J3 旅程明确要求' },
  { channel: 'plan:approve', why: '批准执行计划：手机上可做这个决策' },
  { channel: 'plan:reject', why: '打回计划并说明原因，避免桌面空等' },
  { channel: 'plan:revise', why: '要求修改计划（蓝图白名单低风险写）' },
  { channel: 'goal:pause', why: '暂停长任务，避免无人看管时持续消耗' },
  { channel: 'goal:resume', why: '恢复被暂停的任务' },
  { channel: 'goal:stop', why: '终止长任务，停止消耗' },
  { channel: 'session:create', why: '手机上新建会话（蓝图低风险写，无需审批）' },
  { channel: 'session:set-mode', why: '切换会话模式（蓝图低风险写）' },
  { channel: 'session:set-permission-mode', why: '切换权限档位（蓝图列低风险写；每次执行仍需桌面审批）' },
  { channel: 'feature:studio:action', why: '创作台只读子集：payload.type 仅允许 read / preview（蓝图原文限制）' },
]
const ALLOWED_EXTERNAL_SCHEMES = ['morrow:']
export function checkPayload(channel: string, payload: unknown): { ok: true } | { ok: false; message: string } {
  const p = (payload ?? {}) as Record<string, unknown>
  if (channel === 'app:open-external') {
    const url = typeof p.url === 'string' ? p.url : ''
    if (!url) return { ok: false, message: 'app:open-external 需要 url' }
    if (/[\u0000-\u001f\u007f]/.test(url)) {
      return { ok: false, message: 'app:open-external 的 url 不允许包含控制字符' }
    }
    const scheme = url.slice(0, url.indexOf(':') + 1).toLowerCase()
    if (!ALLOWED_EXTERNAL_SCHEMES.includes(scheme)) {
      return { ok: false, message: `app:open-external 只允许 ${ALLOWED_EXTERNAL_SCHEMES.join('/')} 深链` }
    }
    if (url.length > 2048) {
      return { ok: false, message: 'app:open-external 的 url 过长' }
    }
    return { ok: true }
  }
  if (channel === 'feature:studio:action') {
    const type = typeof p.type === 'string' ? p.type : ''
    if (type !== 'read' && type !== 'preview') {
      return { ok: false, message: '创作台只允许 read / preview 两种 type' }
    }
    return { ok: true }
  }
  return { ok: true }
}
const ALLOWED = new Map<string, string>(ENTRIES.map((e) => [e.channel, e.why]))
export const CHANNEL_DENIED = 'CHANNEL_DENIED'
export interface DeniedResult {
  ok: false
  error: { code: typeof CHANNEL_DENIED; message: string }
}
export type AllowDecision = { allowed: true; why: string } | { allowed: false; result: DeniedResult }
export function checkChannel(channel: unknown): AllowDecision {
  if (typeof channel !== 'string' || channel.length === 0) {
    return {
      allowed: false,
      result: {
        ok: false,
        error: { code: CHANNEL_DENIED, message: '通道名必须是非空字符串' }
      }
    }
  }
  const why = ALLOWED.get(channel)
  if (why === undefined) {
    return {
      allowed: false,
      result: {
        ok: false,
        error: { code: CHANNEL_DENIED, message: `非白名单通道：${channel}` }
      }
    }
  }
  return { allowed: true, why }
}
export function allowedChannels(): readonly string[] {
  return ENTRIES.map((e) => e.channel)
}
export function allowReason(channel: string): string | undefined {
  return ALLOWED.get(channel)
}
export interface AuditEntry {
  at: string
  channel: string
  outcome: 'ok' | 'denied' | 'error'
  code?: string
  ms: number
  shape?: Record<string, string>
}
export function describeShape(payload: unknown, maxKeys = 12): Record<string, string> | undefined {
  if (payload === null || payload === undefined) return undefined
  if (typeof payload !== 'object') return { $self: typeof payload }
  if (Array.isArray(payload)) return { $self: `array(${payload.length})` }
  const out: Record<string, string> = {}
  const keys = Object.keys(payload as Record<string, unknown>)
  for (const key of keys.slice(0, maxKeys)) {
    const v = (payload as Record<string, unknown>)[key]
    if (v === null) out[key] = 'null'
    else if (Array.isArray(v)) out[key] = `array(${v.length})`
    else if (typeof v === 'string') out[key] = `string(${v.length})`
    else if (typeof v === 'object') out[key] = 'object'
    else out[key] = typeof v
  }
  if (keys.length > maxKeys) out.$more = `${keys.length - maxKeys}`
  return out
}
export function appendAudit(auditPath: string, entry: AuditEntry): void {
  const dir = dirname(auditPath)
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true })
  appendFileSync(auditPath, JSON.stringify(entry) + '\n', 'utf8')
}
export function readAudit(auditPath: string): AuditEntry[] {
  if (!existsSync(auditPath)) return []
  return readFileSync(auditPath, 'utf8')
    .split('\n')
    .filter((line) => line.trim().length > 0)
    .map((line) => JSON.parse(line) as AuditEntry)
}
export function auditPathIn(dataDir: string): string {
  return join(dataDir, 'relay', 'audit.jsonl')
}
export interface RelayConfig {
  enabled: boolean
  dataDir: string
  port?: number
  host?: string
  pairing?: PairingService
  allowUnauthenticated?: boolean
}
export interface RelayHandle {
  port: number | null
  listening: boolean
  stop: () => Promise<void>
}
const MAX_BODY_BYTES = 2 * 1024 * 1024
function readBody(req: IncomingMessage): Promise<unknown> {
  return new Promise((resolve, reject) => {
    let size = 0
    const chunks: Buffer[] = []
    req.on('data', (chunk: Buffer) => {
      size += chunk.length
      if (size > MAX_BODY_BYTES) {
        reject(Object.assign(new Error('请求体超过 2MB 上限'), { code: 'BODY_TOO_LARGE' }))
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8')
      if (raw.length === 0) return resolve(undefined)
      try {
        resolve(JSON.parse(raw))
      } catch {
        reject(Object.assign(new Error('请求体不是合法 JSON'), { code: 'BAD_JSON' }))
      }
    })
    req.on('error', reject)
  })
}
function sendJson(res: ServerResponse, status: number, body: unknown): void {
  const text = JSON.stringify(body)
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(text),
    // 明确禁止缓存：这些响应里可能含会话内容
    'cache-control': 'no-store'
  })
  res.end(text)
}
export async function startRelay(config: RelayConfig): Promise<RelayHandle> {
  const auditPath = auditPathIn(config.dataDir)
  const pairing = config.pairing
  if (!pairing && config.allowUnauthenticated !== true) {
    throw Object.assign(
      new Error('relay 拒绝启动：未提供 pairing。若确实需要无鉴权模式（仅测试），请显式传 allowUnauthenticated: true'),
      { code: 'PAIRING_REQUIRED' }
    )
  }
  if (!config.enabled) {
    return { port: null, listening: false, stop: async () => undefined }
  }
  const unbound = unboundAllowed(allowedChannels())
  if (unbound.length > 0) {
    appendAudit(auditPath, {
      at: new Date().toISOString(),
      channel: '$startup',
      outcome: 'ok',
      ms: 0,
      shape: { unbound: `array(${unbound.length})`, bound: `array(${boundChannels().length})` }
    })
  }
  const server: Server = createServer(async (req, res) => {
    const started = Date.now()
    const match = /^\/relay\/([^/?]+)$/.exec(req.url ?? '')
    if (!match) {
      sendJson(res, 404, { ok: false, error: { code: 'NOT_FOUND', message: '未知路由' } })
      return
    }
    const channel = decodeURIComponent(match[1])
    const decision = checkChannel(channel)
    if (!decision.allowed) {
      appendAudit(auditPath, {
        at: new Date().toISOString(),
        channel,
        outcome: 'denied',
        code: 'CHANNEL_DENIED',
        ms: Date.now() - started
      })
      sendJson(res, 403, decision.result)
      return
    }
    if (pairing) {
      const header = (name: string): string => {
        const raw = req.headers[name]
        return typeof raw === 'string' ? raw : ''
      }
      const id = header('x-morrow-device')
      const ts = header('x-morrow-timestamp')
      const sig = header('x-morrow-signature')
      try {
        pairing.verifyRequest(id, channel, ts, sig)
      } catch (err) {
        const code = (err as { code?: string })?.code ?? DEVICE_REVOKED
        appendAudit(auditPath, {
          at: new Date().toISOString(),
          channel,
          outcome: 'denied',
          code,
          ms: Date.now() - started,
          shape: { reason: `string(${String((err as Error).message).length})` }
        })
        sendJson(res, 403, { ok: false, error: { code, message: (err as Error).message } })
        return
      }
    }
    let payload: unknown
    try {
      payload = await readBody(req)
    } catch (err) {
      const code = (err as { code?: string })?.code ?? 'BAD_REQUEST'
      appendAudit(auditPath, {
        at: new Date().toISOString(),
        channel,
        outcome: 'error',
        code,
        ms: Date.now() - started
      })
      sendJson(res, 400, { ok: false, error: { code, message: (err as Error).message } })
      return
    }
    const payloadCheck = checkPayload(channel, payload)
    if (!payloadCheck.ok) {
      appendAudit(auditPath, {
        at: new Date().toISOString(),
        channel,
        outcome: 'denied',
        code: 'PAYLOAD_DENIED',
        ms: Date.now() - started
      })
      sendJson(res, 403, { ok: false, error: { code: 'PAYLOAD_DENIED', message: payloadCheck.message } })
      return
    }
    const result = await dispatch(channel, payload)
    appendAudit(auditPath, {
      at: new Date().toISOString(),
      channel,
      outcome: result.ok ? 'ok' : 'error',
      ...(result.error ? { code: result.error.code } : {}),
      ms: Date.now() - started,
      shape: describeShape(payload)
    })
    sendJson(res, result.ok ? 200 : 500, result)
  })
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(config.port ?? 0, config.host ?? '127.0.0.1', () => resolve())
  })
  const address = server.address() as AddressInfo
  return {
    port: address.port,
    listening: true,
    stop: () =>
      new Promise<void>((resolve) => {
        server.close(() => resolve())
      })
  }
}
let handle: RelayHandle | null = null
let directChannel: DirectChannel | null = null
let channelSelector: ChannelSelector | null = null
let channelPoller: ChannelPoller | null = null
let pairing: PairingService | null = null
setPhonePublisher((event) => {
  directChannel?.broadcast('event', event, { runId: event.runId, sessionId: event.sessionId })
})
export function publishStudioJobEvent(payload: StudioJobPhoneEvent): void {
  publishPhoneEvent({
    type: STUDIO_JOB_EVENT,
    runId: '',
    sessionId: payload.projectId,
    at: payload.at,
    job: payload
  })
}
export function currentPairing(): PairingService | null {
  return pairing
}
let pairDevicesListener: ((devices: PairDeviceView[]) => void) | null = null
export function onPairDevicesChanged(listener: ((devices: PairDeviceView[]) => void) | null): void {
  pairDevicesListener = listener
}
function emitPairDevicesChanged(devices: PairDeviceView[]): void {
  const listener = pairDevicesListener
  if (!listener) return
  try {
    listener(devices)
  } catch (err) {
    log.warn('pair devices listener failed', { error: (err as Error).message })
  }
}
export function bindDesktopChannel(channel: string, handler: (payload: unknown) => Promise<unknown>): void {
  const decision = checkChannel(channel)
  if (!decision.allowed) {
    throw new Error(`relay 拒绝绑定非白名单通道：${channel}`)
  }
  bindChannel(channel, handler)
}
export function relayStatus(): { listening: boolean; port: number | null; channels: readonly string[] } {
  return {
    listening: handle?.listening ?? false,
    port: handle?.port ?? null,
    channels: allowedChannels()
  }
}
let relayApplyQueue: Promise<void> = Promise.resolve()
export function applyRelaySettings(): Promise<{ listening: boolean; port: number | null }> {
  const next = relayApplyQueue.then(() => applyRelaySettingsUnsafe())
  relayApplyQueue = next.then(
    () => undefined,
    () => undefined
  )
  return next
}
async function applyRelaySettingsUnsafe(): Promise<{ listening: boolean; port: number | null }> {
  await stopLanStack()
  if (handle) {
    await handle.stop()
    handle = null
  }
  pairing = null
  const settings = getSettingsStore().get()
  if (!settings.relayEnabled) {
    log.info('relay disabled by settings')
    return { listening: false, port: null }
  }
  const dataDir = app.getPath('userData')
  const key = loadOrCreateKey({ dataDir, safeStorage })
  if (!key.restored) {
    log.info('relay desktop key created (devices will need pairing)', { available: safeStorage.isEncryptionAvailable() })
  }
  const deviceStore = {
    load: () => loadDevices({ dataDir, safeStorage }),
    save: (devices: Parameters<typeof saveDevices>[1]) => saveDevices({ dataDir, safeStorage }, devices)
  }
  const service = new PairingService({
    secret: pairingSecret(key),
    privateKey: key.privateKey,
    devices: deviceStore,
    onDevicesChanged: emitPairDevicesChanged
  })
  pairing = service
  const restored = service.listDevices().length
  if (restored > 0) log.info('relay devices restored', { count: restored })
  handle = await startRelay({
    enabled: true,
    dataDir,
    port: settings.relayPort,
    pairing: service
  })
  log.info('relay listening', { port: handle.port, loopbackOnly: true })
  await startLanStack(service, dataDir)
  return { listening: handle.listening, port: handle.port }
}
async function startLanStack(service: PairingService, dataDir: string): Promise<void> {
  try {
    const tls = await loadOrCreateTls({ dataDir, safeStorage })
    service.setTlsFingerprint(tls.fingerprint)
    const direct = new DirectChannel({
      pairing: service,
      tls,
      snapshot: () => buildPhoneSnapshot(),
      invoke: (request) => dispatchPhoneInvoke(request)
    })
    await direct.connect()
    log.info('lan direct listening', { port: direct.port(), fingerprint: tls.fingerprint.slice(0, 12) })
    const relayTier: TierChannel = {
      tier: 'relay',
      probe: async () => handle?.listening === true,
      connect: async () => {},
      disconnect: async () => {}
    }
    const selector = new ChannelSelector({ direct, relay: relayTier })
    await selector.start()
    const poller = new ChannelPoller({
      selector,
      intervalMs: 1_000,
      onPoll: (info) => {
        if (info.error) log.warn('channel poll failed', { error: info.error })
      }
    })
    poller.start()
    directChannel = direct
    channelSelector = selector
    channelPoller = poller
  } catch (err) {
    log.warn('lan direct failed to start; falling back to relay only', { error: (err as Error).message })
    service.setTlsFingerprint(null)
    directChannel = null
    channelSelector = null
    channelPoller = null
  }
}
async function stopLanStack(): Promise<void> {
  if (channelPoller) {
    channelPoller.stop()
    channelPoller = null
  }
  if (channelSelector) {
    channelSelector = null
  }
  if (directChannel) {
    await directChannel.disconnect()
    directChannel = null
  }
}
export function channelView(): ChannelView | null {
  return channelSelector ? channelSelector.view() : null
}
export function lanPort(): number | null {
  return directChannel?.port() ?? null
}
const VIRTUAL_ADAPTER = /vEthernet|Virtual|VMware|VirtualBox|Hyper-?V|WSL|Docker|Tailscale|ZeroTier|Bluetooth|Npcap|VPN/i
const PHYSICAL_ADAPTER = /Wi-?Fi|WLAN|Wireless|Ethernet|以太网|无线|本地连接/i
export function firstLanIpv4(): string | null {
  const candidates: { ip: string; score: number }[] = []
  for (const [name, list] of Object.entries(networkInterfaces())) {
    for (const net of list ?? []) {
      if (net.family !== 'IPv4' || net.internal) continue
      if (net.address.startsWith('169.254.')) continue
      const rank = net.address.startsWith('192.168.')
        ? 0
        : net.address.startsWith('10.')
          ? 1
          : /^172\.(1[6-9]|2\d|3[01])\./.test(net.address)
            ? 2
            : 3
      const virtual = VIRTUAL_ADAPTER.test(name) ? 1 : 0
      const unnamed = PHYSICAL_ADAPTER.test(name) ? 0 : 1
      candidates.push({ ip: net.address, score: virtual * 100 + unnamed * 10 + rank })
    }
  }
  candidates.sort((a, b) => a.score - b.score)
  return candidates[0]?.ip ?? null
}
export function lanHint(): string | null {
  const port = lanPort()
  if (!port) return null
  const host = firstLanIpv4()
  return host ? `${host}:${port}` : null
}
function pairingSecret(key: LoadedKey): Buffer {
  return Buffer.from(
    createHash('sha256').update(`morrow-relay-pairing:${key.privateKey}`).digest()
  )
}
export async function shutdownRelay(): Promise<void> {
  await stopLanStack()
  if (handle) {
    await handle.stop()
    handle = null
  }
  pairing = null
  resetBindings()
}
export async function resetRelayForTests(): Promise<void> {
  await shutdownRelay()
}
