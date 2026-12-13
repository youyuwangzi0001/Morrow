import { type Envelope, makeEnvelope, SeqAllocator, ENVELOPE_VERSION, FRAME_REPLAYED, FRAME_TAMPERED, SecureChannel, newConnectionSalt, type TlsMaterial } from './relay'
import type { PhoneInvokeRequest, PhoneInvokeResult } from './relay-phone'
import { createServer as createHttpsServer, type Server as HttpsServer } from 'node:https'
import type { AddressInfo } from 'node:net'
import { WebSocketServer, type WebSocket } from 'ws'
import type { PairingService } from './relay'
export type Tier = 'lan' | 'relay' | 'push'
export const DEGRADE_WINDOW_MS = 5_000
export const DEFAULT_GRACE_MS = DEGRADE_WINDOW_MS
export const TIER_LABELS: Record<Tier, string> = {
  lan: '直连',
  relay: '中继',
  push: '仅推送'
}
export interface TierChannel {
  readonly tier: Tier
  probe(): Promise<boolean>
  connect(): Promise<void>
  disconnect(): Promise<void>
}
export interface ChannelSelectorOptions {
  direct: TierChannel
  relay: TierChannel
  push?: TierChannel
  now?: () => number
  graceMs?: number
}
export interface ChannelView {
  tier: Tier | null
  chip: string
  sessionRevision: number
  offline: boolean
}
export class ChannelSelector {
  private readonly direct: TierChannel
  private readonly relay: TierChannel
  private readonly push?: TierChannel
  private readonly now: () => number
  private readonly graceMs: number
  private current: Tier | null = null
  private sessionRevision = 0
  private directUpAt: number | null = null
  private readonly history: Array<{ at: number; from: Tier | null; to: Tier; reason: string }> = []
  constructor(options: ChannelSelectorOptions) {
    this.direct = options.direct
    this.relay = options.relay
    this.push = options.push
    this.now = options.now ?? Date.now
    this.graceMs = options.graceMs ?? DEFAULT_GRACE_MS
  }
  tier(): Tier | null {
    return this.current
  }
  chip(): string {
    return this.current ? TIER_LABELS[this.current] : '未连接'
  }
  view(): ChannelView {
    return {
      tier: this.current,
      chip: this.chip(),
      sessionRevision: this.sessionRevision,
      offline: this.current === null
    }
  }
  switchHistory(): ReadonlyArray<{ at: number; from: Tier | null; to: Tier; reason: string }> {
    return this.history
  }
  bumpSession(): void {
    this.sessionRevision += 1
  }
  async start(): Promise<Tier> {
    if (await this.safeProbe(this.direct)) {
      await this.safeConnect(this.direct)
      this.current = 'lan'
      this.directUpAt = this.now()
      this.history.push({ at: this.now(), from: null, to: 'lan', reason: '启动时直连可用' })
      return 'lan'
    }
    if (await this.safeProbe(this.relay)) {
      await this.safeConnect(this.relay)
      this.current = 'relay'
      this.history.push({ at: this.now(), from: null, to: 'relay', reason: '直连不可用，启动时走中继' })
      return 'relay'
    }
    this.current = 'push'
    this.history.push({ at: this.now(), from: null, to: 'push', reason: '直连与中继都不可用，退到推送' })
    return 'push'
  }
  async poll(): Promise<void> {
    if (this.current === null) return
    if (this.current === 'lan') {
      if (await this.safeProbe(this.direct)) {
        this.directUpAt = this.now()
        return
      }
      const downFor = this.directUpAt === null ? 0 : this.now() - this.directUpAt
      if (downFor < this.graceMs) {
        return
      }
      if (await this.safeProbe(this.relay)) {
        await this.safeDisconnect(this.direct)
        await this.safeConnect(this.relay)
        this.moveTo('relay', `直连持续不可达 ${downFor}ms（≥${this.graceMs}ms），降级到中继`)
      } else if (this.push) {
        await this.safeDisconnect(this.direct)
        await this.safeConnect(this.push)
        this.moveTo('push', `直连不可达 ${downFor}ms 且中继不可用，退到推送`)
      }
      return
    }
    if (this.current === 'relay') {
      if (await this.safeProbe(this.direct)) {
        await this.safeDisconnect(this.relay)
        await this.safeConnect(this.direct)
        this.directUpAt = this.now()
        this.moveTo('lan', '直连恢复，升回直连')
        return
      }
      if (!(await this.safeProbe(this.relay)) && this.push) {
        await this.safeDisconnect(this.relay)
        await this.safeConnect(this.push)
        this.moveTo('push', '中继也不可达，退到推送')
      }
      return
    }
    if (await this.safeProbe(this.direct)) {
      await this.safeConnect(this.direct)
      this.directUpAt = this.now()
      this.moveTo('lan', '直连恢复，从推送升回直连')
      return
    }
    if (await this.safeProbe(this.relay)) {
      await this.safeConnect(this.relay)
      this.moveTo('relay', '中继恢复，从推送升到中继')
    }
  }
  private moveTo(next: Tier, reason: string): void {
    const from = this.current
    if (from === next) return
    this.current = next
    this.history.push({ at: this.now(), from, to: next, reason })
  }
  private async safeProbe(ch: TierChannel): Promise<boolean> {
    try {
      return await ch.probe()
    } catch {
      return false
    }
  }
  private async safeConnect(ch: TierChannel): Promise<void> {
    try {
      await ch.connect()
    } catch {
    }
  }
  private async safeDisconnect(ch: TierChannel): Promise<void> {
    try {
      await ch.disconnect()
    } catch {
    }
  }
}
export function looksLikeCiphertext(bytes: Uint8Array): boolean {
  if (bytes.length === 0) return false
  if (bytes[0] === 0x7b || bytes[0] === 0x5b) return false
  const asText = tryDecodeUtf8(bytes)
  if (asText !== null) {
    const trimmed = asText.trim()
    if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
      return false
    }
    if (/^[A-Za-z0-9+/=\r\n]+$/.test(trimmed) && trimmed.length >= 8) {
      const inner = tryDecodeBase64(trimmed)
      if (inner !== null && looksLikePlainJson(inner)) return false
    }
    if (/^[0-9a-fA-F\r\n]+$/.test(trimmed) && trimmed.length >= 16) {
      const inner = tryDecodeHex(trimmed)
      if (inner !== null && looksLikePlainJson(inner)) return false
    }
  }
  return true
}
function tryDecodeUtf8(bytes: Uint8Array): string | null {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    return null
  }
}
function tryDecodeBase64(text: string): Uint8Array | null {
  try {
    const cleaned = text.replace(/\s+/g, '')
    const buf = Buffer.from(cleaned, 'base64')
    if (buf.length === 0) return null
    if (buf.toString('base64').replace(/=+$/, '') !== cleaned.replace(/=+$/, '')) return null
    return new Uint8Array(buf)
  } catch {
    return null
  }
}
function tryDecodeHex(text: string): Uint8Array | null {
  const cleaned = text.replace(/\s+/g, '')
  if (cleaned.length % 2 !== 0) return null
  try {
    const buf = Buffer.from(cleaned, 'hex')
    if (buf.length === 0) return null
    return new Uint8Array(buf)
  } catch {
    return null
  }
}
function looksLikePlainJson(bytes: Uint8Array): boolean {
  const text = tryDecodeUtf8(bytes)
  if (text === null) return false
  const trimmed = text.trim()
  if (!trimmed.startsWith('{') && !trimmed.startsWith('[')) return false
  try {
    JSON.parse(trimmed)
    return true
  } catch {
    return false
  }
}
export function requireCiphertext(bytes: Uint8Array, context = '中继负载'): void {
  if (!looksLikeCiphertext(bytes)) {
    throw new Error(`${context}必须是密文：检测到可解析的明文内容，拒绝发送到中继`)
  }
}
export function envelopeMeta(envelope: Envelope): { v: number; kind: string; seq: number; sessionId: string; at: number } {
  return {
    v: envelope.v,
    kind: envelope.kind,
    seq: envelope.seq,
    sessionId: envelope.sessionId,
    at: envelope.at
  }
}
export const DEFAULT_BUFFER_CAPACITY = 2000
export const SNAPSHOT_REQUIRED = 'snapshot_required'
export type ReplayResult =
  | { ok: true; events: Envelope[] }
  | { ok: false; reason: typeof SNAPSHOT_REQUIRED; message: string }
export interface ReplayBufferOptions {
  capacity?: number
}
export class ReplayBuffer {
  private readonly capacity: number
  private readonly slots: Array<Envelope | null>
  private head = 0
  private size = 0
  constructor(options: ReplayBufferOptions = {}) {
    const cap = options.capacity ?? DEFAULT_BUFFER_CAPACITY
    if (!Number.isInteger(cap) || cap < 1) {
      throw new Error('ReplayBuffer 容量必须是正整数')
    }
    this.capacity = cap
    this.slots = new Array<Envelope | null>(cap).fill(null)
  }
  length(): number {
    return this.size
  }
  limit(): number {
    return this.capacity
  }
  push(envelope: Envelope): void {
    this.slots[this.head] = envelope
    this.head = (this.head + 1) % this.capacity
    if (this.size < this.capacity) this.size++
  }
  oldestSeq(): number | null {
    if (this.size === 0) return null
    if (this.size < this.capacity) return this.slots[0]?.seq ?? null
    return this.slots[this.head]?.seq ?? null
  }
  newestSeq(): number | null {
    if (this.size === 0) return null
    const idx = (this.head - 1 + this.capacity) % this.capacity
    return this.slots[idx]?.seq ?? null
  }
  toArray(): Envelope[] {
    if (this.size === 0) return []
    const out: Envelope[] = []
    const start = this.size < this.capacity ? 0 : this.head
    for (let i = 0; i < this.size; i++) {
      const slot = this.slots[(start + i) % this.capacity]
      if (slot) out.push(slot)
    }
    return out
  }
  replay(lastSeq: number): ReplayResult {
    if (!Number.isInteger(lastSeq) || lastSeq < 0) {
      return { ok: false, reason: SNAPSHOT_REQUIRED, message: 'lastSeq 必须是非负整数' }
    }
    if (this.size === 0) {
      return { ok: false, reason: SNAPSHOT_REQUIRED, message: '缓冲为空，无法补齐' }
    }
    const newest = this.newestSeq() as number
    if (lastSeq >= newest) {
      return { ok: true, events: [] }
    }
    const oldest = this.oldestSeq() as number
    if (lastSeq < oldest - 1) {
      return {
        ok: false,
        reason: SNAPSHOT_REQUIRED,
        message: `lastSeq=${lastSeq} 早于缓冲起点 ${oldest}，需重新拉取快照`
      }
    }
    const events = this.toArray().filter((e) => e.seq > lastSeq)
    return { ok: true, events }
  }
  clear(): void {
    this.slots.fill(null)
    this.head = 0
    this.size = 0
  }
}
export class ReconnectTracker {
  private lastSeq: number
  constructor(initialSeq = 0) {
    this.lastSeq = initialSeq
  }
  current(): number {
    return this.lastSeq
  }
  receive(seq: number): { accept: true } | { accept: false; duplicate: true } | { accept: false; gap: number } {
    const expected = this.lastSeq + 1
    if (seq === expected) {
      this.lastSeq = seq
      return { accept: true }
    }
    if (seq < expected) return { accept: false, duplicate: true }
    return { accept: false, gap: seq - expected }
  }
  applyReplay(events: Array<{ seq: number }>): void {
    for (const e of events) {
      if (e.seq > this.lastSeq) this.lastSeq = e.seq
    }
  }
  resetTo(seq: number): void {
    this.lastSeq = seq
  }
}
export interface ChannelPollerOptions {
  selector: ChannelSelector
  intervalMs?: number
  onPoll?: (info: { at: number; tier: string | null; ms: number; error?: string }) => void
  now?: () => number
}
export class ChannelPoller {
  private readonly selector: ChannelSelector
  private readonly intervalMs: number
  private readonly onPoll?: (info: { at: number; tier: string | null; ms: number; error?: string }) => void
  private readonly now: () => number
  private timer: NodeJS.Timeout | null = null
  private running = false
  private generation = 0
  private pollCount = 0
  private lastError: string | null = null
  constructor(options: ChannelPollerOptions) {
    this.selector = options.selector
    this.intervalMs = options.intervalMs ?? 1_000
    this.onPoll = options.onPoll
    this.now = options.now ?? Date.now
    if (!Number.isFinite(this.intervalMs) || this.intervalMs < 1) {
      throw new Error('轮询间隔必须是正数')
    }
  }
  isRunning(): boolean {
    return this.running
  }
  pending(): boolean {
    return this.timer !== null
  }
  ticks(): number {
    return this.pollCount
  }
  error(): string | null {
    return this.lastError
  }
  start(): void {
    if (this.running) return
    this.running = true
    this.generation += 1
    this.schedule(this.generation)
  }
  stop(): void {
    if (!this.running && this.timer === null) return
    this.running = false
    this.generation += 1
    if (this.timer) {
      clearTimeout(this.timer)
      this.timer = null
    }
  }
  async tickNow(): Promise<void> {
    await this.runOnce(this.generation, true)
  }
  private schedule(gen: number): void {
    this.timer = setTimeout(() => {
      this.timer = null
      void this.runOnce(gen)
    }, this.intervalMs)
    this.timer.unref?.()
  }
  private async runOnce(gen: number, force = false): Promise<void> {
    if (gen !== this.generation) return
    if (!force && !this.running) return
    const startedAt = this.now()
    try {
      await this.selector.poll()
      this.lastError = null
    } catch (err) {
      this.lastError = (err as Error).message
    }
    this.pollCount += 1
    if (!force && gen === this.generation && this.running) {
      this.onPoll?.({
        at: startedAt,
        tier: this.selector.tier(),
        ms: this.now() - startedAt,
        ...(this.lastError ? { error: this.lastError } : {})
      })
      this.schedule(gen)
    }
  }
}
const HELLO_TIMEOUT_MS = 5_000
const MAX_CLIENTS = 48
const MAX_UNAUTH_CLIENTS = 16
const MAX_PREAUTH_FRAME_BYTES = 16 * 1024
export const CLOSE_UNAUTHORIZED = 4401
export const CLOSE_TAMPERED = 4402
export const CLOSE_REPLAYED = 4403
export const KIND_PAIR_CONFIRM = 'pair-confirm'
function asParams(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {}
}
export interface DirectChannelOptions {
  pairing: PairingService
  tls: TlsMaterial
  port?: number
  host?: string
  replayCapacity?: number
  now?: () => number
  snapshot?: () => unknown
  invoke?: (request: PhoneInvokeRequest) => PhoneInvokeResult | Promise<PhoneInvokeResult>
  onFrame?: (dir: 'in' | 'out', summary: string) => void
}
interface ClientState {
  socket: WebSocket
  deviceId: string | null
  helloTimer: NodeJS.Timeout | null
  channel: SecureChannel | null
  salt: string | null
}
export class DirectChannel implements TierChannel {
  readonly tier: Tier = 'lan'
  private readonly pairing: PairingService
  private readonly tls: TlsMaterial
  private readonly wantPort: number
  private readonly host: string
  private readonly now: () => number
  private readonly onFrame?: (dir: 'in' | 'out', summary: string) => void
  private readonly snapshot?: () => unknown
  private readonly invoke?: (request: PhoneInvokeRequest) => PhoneInvokeResult | Promise<PhoneInvokeResult>
  private readonly replay: ReplayBuffer
  private readonly seq = new SeqAllocator()
  private readonly clients = new Set<ClientState>()
  private server: HttpsServer | null = null
  private wss: WebSocketServer | null = null
  private actualPort: number | null = null
  private broken = false
  private lastError: string | null = null
  constructor(options: DirectChannelOptions) {
    this.pairing = options.pairing
    this.tls = options.tls
    this.wantPort = options.port ?? 0
    this.host = options.host ?? '0.0.0.0'
    this.now = options.now ?? Date.now
    this.onFrame = options.onFrame
    this.snapshot = options.snapshot
    this.invoke = options.invoke
    this.replay = new ReplayBuffer({ capacity: options.replayCapacity })
  }
  async probe(): Promise<boolean> {
    if (this.broken) return false
    if (!this.server?.listening) return false
    for (const c of this.clients) {
      if (c.deviceId !== null && c.socket.readyState === c.socket.OPEN) return true
    }
    return false
  }
  async connect(): Promise<void> {
    if (this.server?.listening) return
    if (this.broken) {
      this.broken = false
      this.lastError = null
    }
    await this.listen()
  }
  async disconnect(): Promise<void> {
    for (const c of this.clients) {
      if (c.helloTimer) clearTimeout(c.helloTimer)
      try {
        c.socket.close(1001, 'server shutting down')
      } catch {
      }
    }
    this.clients.clear()
    const wss = this.wss
    const server = this.server
    this.wss = null
    this.server = null
    this.actualPort = null
    await new Promise<void>((resolve) => {
      if (wss) {
        wss.close(() => {
          if (server) server.close(() => resolve())
          else resolve()
        })
      } else if (server) {
        server.close(() => resolve())
      } else resolve()
    })
  }
  disconnectDevice(deviceId: string): number {
    let closed = 0
    for (const c of [...this.clients]) {
      if (c.deviceId !== deviceId) continue
      if (c.helloTimer) {
        clearTimeout(c.helloTimer)
        c.helloTimer = null
      }
      try {
        c.socket.close(CLOSE_UNAUTHORIZED, 'device revoked')
      } catch {
      }
      this.clients.delete(c)
      closed += 1
    }
    return closed
  }
  port(): number | null {
    return this.actualPort
  }
  linkCount(): number {
    let n = 0
    for (const c of this.clients) if (c.deviceId !== null) n++
    return n
  }
  connectionCount(): number {
    return this.clients.size
  }
  fingerprint(): string {
    return this.tls.fingerprint
  }
  error(): string | null {
    return this.lastError
  }
  bufferLength(): number {
    return this.replay.length()
  }
  broadcast(kind: 'event' | 'result' | 'ack', body: unknown, meta: { runId?: string; sessionId?: string } = {}): Envelope {
    const envelope = makeEnvelope(this.seq, kind, { at: this.now(), ...meta }, body)
    this.replay.push(envelope)
    for (const c of this.clients) {
      if (c.deviceId === null || !c.channel) continue
      if (c.socket.readyState !== c.socket.OPEN) continue
      const frame = c.channel.seal('desktop-to-phone', JSON.stringify(envelope))
      this.onFrame?.('out', `seq=${envelope.seq} kind=${kind}`)
      c.socket.send(JSON.stringify(frame))
    }
    return envelope
  }
  private async listen(): Promise<void> {
    const server = createHttpsServer({ key: this.tls.key, cert: this.tls.cert })
    const wss = new WebSocketServer({ server, maxPayload: 8 * 1024 * 1024 })
    server.on('error', (err: Error) => {
      this.broken = true
      this.lastError = err.message
    })
    wss.on('connection', (socket: WebSocket) => this.accept(socket))
    await new Promise<void>((resolve, reject) => {
      const onError = (err: Error): void => {
        this.broken = true
        this.lastError = err.message
        server.removeListener('listening', onListening)
        reject(err)
      }
      const onListening = (): void => {
        server.removeListener('error', onError)
        resolve()
      }
      server.once('error', onError)
      server.once('listening', onListening)
      server.listen(this.wantPort, this.host)
    })
    const address = server.address() as AddressInfo | null
    this.actualPort = address?.port ?? null
    this.server = server
    this.wss = wss
  }
  private accept(socket: WebSocket): void {
    if (this.clients.size >= MAX_CLIENTS) {
      try {
        socket.close(1013, 'server busy')
      } catch {
      }
      return
    }
    let unauth = 0
    for (const c of this.clients) if (c.deviceId === null) unauth += 1
    if (unauth >= MAX_UNAUTH_CLIENTS) {
      try {
        socket.close(1013, 'too many unauthenticated connections')
      } catch {
      }
      return
    }
    const state: ClientState = { socket, deviceId: null, helloTimer: null, channel: null, salt: null }
    state.helloTimer = setTimeout(() => {
      if (state.deviceId === null) {
        try {
          socket.close(CLOSE_UNAUTHORIZED, 'hello timeout')
        } catch {
        }
      }
    }, HELLO_TIMEOUT_MS)
    state.helloTimer.unref()
    this.clients.add(state)
    socket.on('message', (raw: Buffer | string) => {
      const text = raw.toString()
      if (state.deviceId === null && Buffer.byteLength(text, 'utf8') > MAX_PREAUTH_FRAME_BYTES) {
        try {
          socket.close(CLOSE_UNAUTHORIZED, 'preauth frame too large')
        } catch {
        }
        return
      }
      try {
        this.handle(state, text)
      } catch (err) {
        this.onFrame?.('in', `handle failed: ${(err as Error).message}`)
      }
    })
    const drop = (): void => {
      if (state.helloTimer) clearTimeout(state.helloTimer)
      this.clients.delete(state)
    }
    socket.on('close', drop)
    socket.on('error', () => {
      drop()
    })
  }
  private handle(state: ClientState, text: string): void {
    let frame: Record<string, unknown>
    try {
      frame = JSON.parse(text) as Record<string, unknown>
    } catch {
      state.socket.close(CLOSE_UNAUTHORIZED, 'malformed frame')
      return
    }
    if (state.deviceId === null) {
      if (frame.kind === KIND_PAIR_CONFIRM) {
        this.handlePairConfirm(state, frame)
        return
      }
      this.handleHello(state, frame)
      return
    }
    const channel = state.channel
    if (!channel) {
      state.socket.close(CLOSE_UNAUTHORIZED, 'channel not ready')
      return
    }
    let plain: Buffer
    try {
      plain = channel.open('phone-to-desktop', frame)
    } catch (err) {
      const code = (err as { code?: string }).code ?? ''
      if (code === FRAME_TAMPERED || code === FRAME_REPLAYED) {
        this.onFrame?.('in', `frame rejected: ${code}`)
        state.socket.close(code === FRAME_REPLAYED ? CLOSE_REPLAYED : CLOSE_TAMPERED, code.toLowerCase())
        return
      }
      state.socket.close(CLOSE_UNAUTHORIZED, 'malformed secure frame')
      return
    }
    let inner: Record<string, unknown>
    try {
      inner = JSON.parse(plain.toString('utf8')) as Record<string, unknown>
    } catch {
      state.socket.close(CLOSE_UNAUTHORIZED, 'malformed payload')
      return
    }
    if (inner.kind === 'ack') {
      this.onFrame?.('in', `ack seq=${String(inner.seq)}`)
    } else if (inner.kind === 'invoke') {
      try {
        if (!state.deviceId) throw new Error('missing device')
        this.pairing.requirePaired(state.deviceId)
      } catch {
        this.disconnectDevice(state.deviceId ?? '')
        return
      }
      void this.handleInvoke(state, inner)
    }
  }
  private async handleInvoke(state: ClientState, inner: Record<string, unknown>): Promise<void> {
    const id = typeof inner.id === 'string' ? inner.id : ''
    const method = typeof inner.method === 'string' ? inner.method : ''
    this.onFrame?.('in', `invoke ${method || '?'} id=${id || '?'}`)
    if (!this.invoke) {
      this.sendResult(state, id, { ok: false, error: { code: 'unsupported', message: '桌面未提供上行处理' } })
      return
    }
    let result: PhoneInvokeResult
    try {
      result = await this.invoke({ id, method, params: asParams(inner.params) })
    } catch (err) {
      result = { ok: false, error: { code: 'failed', message: err instanceof Error ? err.message : String(err) } }
    }
    this.sendResult(state, id, result)
  }
  private sendResult(state: ClientState, id: string, result: PhoneInvokeResult): void {
    if (!state.channel) return
    const envelope = makeEnvelope(
      this.seq,
      'result',
      { at: this.now() },
      {
        id,
        ok: result.ok,
        ...(result.result !== undefined ? { result: result.result } : {}),
        ...(result.error ? { error: result.error } : {})
      }
    )
    const sealed = state.channel.seal('desktop-to-phone', JSON.stringify(envelope))
    try {
      state.socket.send(JSON.stringify(sealed))
    } catch {
      return
    }
    this.onFrame?.('out', `seq=${envelope.seq} result id=${id || '?'} ok=${result.ok}`)
  }
  private handlePairConfirm(state: ClientState, frame: Record<string, unknown>): void {
    const nonce = typeof frame.nonce === 'string' ? frame.nonce : ''
    const code = typeof frame.code === 'string' ? frame.code.trim() : ''
    if (!nonce || nonce.length > 128 || !/^\d{6}$/.test(code)) {
      this.onFrame?.('in', 'pair-confirm rejected: bad nonce or code')
      state.socket.close(CLOSE_UNAUTHORIZED, 'bad pair-confirm')
      return
    }
    try {
      this.pairing.confirmCode(nonce, code)
      const device = this.pairing.completePairingByNonce(nonce)
      state.socket.send(
        JSON.stringify({ v: ENVELOPE_VERSION, kind: 'pair-confirm-ok', deviceId: device.deviceId })
      )
      this.onFrame?.('in', `pair-confirm ok device=${device.deviceId}`)
    } catch (err) {
      this.onFrame?.('in', `pair-confirm rejected: ${(err as Error).message}`)
      state.socket.close(CLOSE_UNAUTHORIZED, 'pair-confirm rejected')
    }
  }
  private handleHello(state: ClientState, frame: Record<string, unknown>): void {
    if (frame.kind !== 'hello') {
      state.socket.close(CLOSE_UNAUTHORIZED, 'expect hello first')
      return
    }
    if (frame.v !== ENVELOPE_VERSION) {
      state.socket.close(CLOSE_UNAUTHORIZED, 'bad protocol version')
      return
    }
    const deviceId = typeof frame.deviceId === 'string' ? frame.deviceId : ''
    const ts = typeof frame.ts === 'string' ? frame.ts : ''
    const sig = typeof frame.sig === 'string' ? frame.sig : ''
    try {
      this.pairing.verifyRequest(deviceId, 'lan', ts, sig)
    } catch (err) {
      this.onFrame?.('in', `hello rejected: ${(err as Error).message}`)
      state.socket.close(CLOSE_UNAUTHORIZED, 'unauthorized')
      return
    }
    if (state.helloTimer) {
      clearTimeout(state.helloTimer)
      state.helloTimer = null
    }
    state.deviceId = deviceId
    const salt = newConnectionSalt()
    const device = this.pairing.requirePaired(deviceId)
    state.salt = salt
    state.channel = new SecureChannel({
      sessionKey: device.sessionKey,
      connectionSalt: salt,
      deviceId
    })
    const lastSeq = typeof frame.lastSeq === 'number' ? frame.lastSeq : 0
    const result = this.replay.replay(lastSeq)
    const welcome = {
      v: ENVELOPE_VERSION,
      kind: 'welcome',
      deviceId,
      fingerprint: this.tls.fingerprint,
      salt,
      newestSeq: this.replay.newestSeq() ?? 0,
      ...(result.ok ? { replayCount: result.events.length } : { snapshotRequired: SNAPSHOT_REQUIRED })
    }
    state.socket.send(JSON.stringify(welcome))
    this.onFrame?.(
      'out',
      result.ok ? `welcome ${deviceId} replay=${result.events.length}` : `welcome ${deviceId} snapshot_required`
    )
    if (result.ok) {
      for (const event of result.events) {
        const sealed = state.channel.seal('desktop-to-phone', JSON.stringify(event))
        state.socket.send(JSON.stringify(sealed))
      }
    }
    if (lastSeq === 0 || !result.ok) this.sendSnapshot(state, this.now())
  }
  private sendSnapshot(state: ClientState, at: number): void {
    if (!this.snapshot || !state.channel) return
    let snapshot: unknown
    try {
      snapshot = this.snapshot()
    } catch {
      return
    }
    if (!snapshot) return
    const envelope = makeEnvelope(
      this.seq,
      'event',
      { runId: 'snapshot', sessionId: '', at },
      { type: 'snapshot', at, snapshot }
    )
    const sealed = state.channel.seal('desktop-to-phone', JSON.stringify(envelope))
    state.socket.send(JSON.stringify(sealed))
    this.onFrame?.('out', `seq=${envelope.seq} snapshot -> ${state.deviceId ?? '?'}`)
  }
}
