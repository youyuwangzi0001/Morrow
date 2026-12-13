import type { Artifact, ChatMessage, PermissionRequest, RuntimeEvent, StuckAlert, SuperAgentState, ToolResult, ToolUseBlock } from '../shared/types'
import { messagePlainText } from '../shared/types'
import type { StudioCheck, StudioDelivery, StudioJob, StudioProjectSummary } from '../shared/studio'
export interface PhoneEvent {
  type: string
  runId: string
  sessionId: string
  at: number
  [key: string]: unknown
}
type Publisher = (event: PhoneEvent) => void
type SnapshotProvider = () => unknown
export const STUDIO_JOB_EVENT = 'studio_job'
export interface StudioJobPhoneEvent {
  projectId: string
  jobId: string
  kind: string
  status: string
  progress?: number
  label: string
  message?: string
  stage?: string
  at: number
}
export function phoneStudioJob(job: StudioJob, projectId: string): StudioJobPhoneEvent {
  const progress =
    typeof job.progress === 'number' && Number.isFinite(job.progress)
      ? Math.max(0, Math.min(100, Math.round(job.progress)))
      : undefined
  return {
    projectId,
    jobId: job.id,
    kind: job.kind,
    status: job.status,
    ...(progress !== undefined ? { progress } : {}),
    label: clamp(job.label, 200),
    ...(job.message ? { message: clamp(job.message, 400) } : {}),
    ...(job.stage ? { stage: job.stage } : {}),
    at: Date.now()
  }
}
let publisher: Publisher | null = null
let snapshotProvider: SnapshotProvider | null = null
export function setPhonePublisher(next: Publisher | null): void {
  publisher = next
}
export function setPhoneSnapshotProvider(next: SnapshotProvider | null): void {
  snapshotProvider = next
}
export function publishPhoneEvent(event: PhoneEvent): void {
  if (!publisher) return
  try {
    publisher(event)
  } catch {
  }
}
export function buildPhoneSnapshot(): unknown | null {
  if (!snapshotProvider) return null
  try {
    return snapshotProvider()
  } catch {
    return null
  }
}
const MAX_MESSAGE_TEXT = 20_000
export const SNAPSHOT_MESSAGES_PER_SESSION = 40
const MAX_REPLACED_MESSAGES = 120
export const MAX_PHONE_WORKSPACE_FILES = 400
export function phoneWorkspaceFilesFrom(
  store: { get: () => { lastWorkspace?: string | null } },
  search: (root: string, query: string, limit: number) =>
    Array<{ path: string; name: string; dir: string }>
): Array<{ path: string; name: string; dir: string }> | null {
  let root: string | null = null
  try {
    root = store.get().lastWorkspace ?? null
  } catch {
    return null
  }
  if (!root) return null
  try {
    return search(root, '', MAX_PHONE_WORKSPACE_FILES).map((item) => ({
      path: item.path,
      name: item.name,
      dir: item.dir
    }))
  } catch {
    return null
  }
}
export interface PhoneSnapshot {
  at: number
  activeSessionId: string | null
  sessions: Array<{
    id: string
    title: string
    liveMessageId: string | null
    messages: Array<Record<string, unknown>>
    artifacts: Array<Record<string, unknown>>
    superAgent: Record<string, unknown> | null
  }>
  runs: Array<{ sessionId: string; runId: string; startedAtMillis: number; stepCount: number }>
  approvals: Array<Record<string, unknown>>
  artifacts: Array<Record<string, unknown>>
  artifactsSessionId: string | null
  members: Record<string, unknown> | null
  workspaceFiles: Array<{ path: string; name: string; dir: string }> | null
}
const clamp = (value: string, max = 2_000): string => (value.length > max ? value.slice(0, max) : value)
const MAX_BLOCK_CHARS = 8_000
const MAX_BLOCKS = 60
export type PhoneBlock =
  | { type: 'text'; text: string }
  | { type: 'thinking'; text: string }
  | {
      type: 'tool'
      id: string
      name?: string
      title?: string
      category?: string
      status: string
      result?: Record<string, unknown>
      diff?: string
      startedAt?: number
      finishedAt?: number
    }
  | { type: 'error'; message: string; code?: string }
const MAX_TOOL_DIFF_CHARS = 16_000
export function phoneToolBlock(block: ToolUseBlock): Record<string, unknown> {
  const meta = (block.result?.meta ?? {}) as Record<string, unknown>
  const patch = typeof meta.diff === 'string' ? meta.diff : ''
  const preview = block.result ? phoneToolResult(block.result) : undefined
  return {
    type: 'tool',
    id: block.id,
    ...(block.name ? { name: clamp(block.name, 80) } : {}),
    ...(block.title ? { title: clamp(block.title, 200) } : {}),
    ...(block.category ? { category: block.category } : {}),
    status: block.status,
    ...(preview ? { result: preview } : {}),
    ...(patch && block.category === 'write' ? { diff: clamp(patch, MAX_TOOL_DIFF_CHARS) } : {}),
    ...(typeof block.startedAt === 'number' ? { startedAt: block.startedAt } : {}),
    ...(typeof block.finishedAt === 'number' ? { finishedAt: block.finishedAt } : {})
  }
}
export function phoneMessage(message: ChatMessage): Record<string, unknown> {
  const blocks: PhoneBlock[] = []
  for (const block of message.content) {
    if (blocks.length > MAX_BLOCKS) {
      const rest = message.content.length - blocks.length
      blocks.push({ type: 'text', text: `…还有 ${rest} 块内容未同步到手机` })
      break
    }
    switch (block.type) {
      case 'text':
        if (block.text.trim()) blocks.push({ type: 'text', text: clamp(block.text, MAX_BLOCK_CHARS) })
        break
      case 'thinking':
        if (block.text.trim()) blocks.push({ type: 'thinking', text: clamp(block.text, MAX_BLOCK_CHARS) })
        break
      case 'tool_use':
        blocks.push(phoneToolBlock(block) as unknown as PhoneBlock)
        break
      case 'error':
        blocks.push({ type: 'error', message: clamp(block.message, 600), ...(block.code ? { code: block.code } : {}) })
        break
      default: {
        const unexpected: never = block
        void unexpected
      }
    }
  }
  return {
    id: message.id,
    role: message.role,
    text: clamp(messagePlainText(message), MAX_MESSAGE_TEXT),
    blocks,
    createdAt: message.createdAt,
    ...(typeof message.usage?.inputTokens === 'number' || typeof message.usage?.outputTokens === 'number'
      ? {
          tokensUsed:
            Math.max(0, Math.round(Number(message.usage?.inputTokens) || 0)) +
            Math.max(0, Math.round(Number(message.usage?.outputTokens) || 0))
        }
      : {}),
    ...(message.interrupted ? { interrupted: true } : {}),
    ...(message.error ? { error: { code: message.error.code, message: clamp(message.error.message, 600) } } : {})
  }
}
export function phoneArtifact(artifact: Artifact): Record<string, unknown> {
  return {
    title: artifact.title,
    ...(artifact.path ? { path: artifact.path } : {}),
    kind: artifact.kind,
    ...(artifact.language ? { language: artifact.language } : {}),
    createdAt: artifact.createdAt,
    updatedAt: artifact.updatedAt
  }
}
export function phoneToolSummary(
  block: { name?: string; title?: string; category?: string }
): Record<string, unknown> {
  return {
    ...(block.name ? { name: clamp(block.name, 80) } : {}),
    ...(block.title ? { title: clamp(block.title, 200) } : {}),
    ...(block.category ? { category: block.category } : {})
  }
}
export function phoneToolResult(result: ToolResult | undefined): Record<string, unknown> | undefined {
  if (!result) return undefined
  const meta = (result.meta ?? {}) as Record<string, unknown>
  const int = (key: string): number | undefined => {
    const value = meta[key]
    return typeof value === 'number' && Number.isFinite(value) ? value : undefined
  }
  const summary: Record<string, unknown> = { ok: result.ok === true }
  const added = int('diffAdded')
  const removed = int('diffRemoved')
  if (added !== undefined) summary.diffAdded = added
  if (removed !== undefined) summary.diffRemoved = removed
  if (typeof result.durationMs === 'number' && Number.isFinite(result.durationMs)) {
    summary.durationMs = Math.max(0, Math.round(result.durationMs))
  }
  if (meta.created === true) summary.created = true
  if (meta.deleted === true) summary.deleted = true
  const exitCode = int('exitCode')
  if (exitCode !== undefined) summary.exitCode = exitCode
  if (meta.timedOut === true) summary.timedOut = true
  if (!result.ok && result.error) summary.failed = true
  return summary
}
export function phoneToolDiff(result: ToolResult | undefined): string | undefined {
  if (!result?.ok) return undefined
  const meta = (result.meta ?? {}) as Record<string, unknown>
  const patch = meta.diff
  if (typeof patch !== 'string' || !patch.trim()) return undefined
  if (patch.length > MAX_TOOL_DIFF_CHARS) return undefined
  return patch
}
export function phonePermission(request: PermissionRequest): Record<string, unknown> {
  return {
    id: request.id,
    toolName: request.toolName,
    title: clamp(request.title, 200),
    summary: clamp(request.summary, 600),
    category: request.category,
    risk: request.risk,
    ...(typeof request.allowAlways === 'boolean' ? { allowAlways: request.allowAlways } : {}),
    createdAt: request.createdAt
  }
}
function phoneStuck(stuck: StuckAlert | undefined): Record<string, unknown> | undefined {
  if (!stuck) return undefined
  if (stuck.status === 'resolved') return undefined
  const lastEvidence = stuck.evidence?.[stuck.evidence.length - 1]
  const lastOperation =
    stuck.lastOperation ?? lastEvidence?.title ?? lastEvidence?.output ?? lastEvidence?.name
  return {
    reason: clamp(stuck.reason, 400),
    ...(typeof stuck.stepsSinceProgress === 'number'
      ? { stepsSinceProgress: stuck.stepsSinceProgress }
      : {}),
    ...(lastOperation ? { lastOperation: clamp(lastOperation, 200) } : {}),
    ...(typeof stuck.detectedAt === 'number' ? { detectedAt: stuck.detectedAt } : {})
  }
}
export function phoneSuperState(
  state: SuperAgentState | null | undefined,
  sessionId?: string
): Record<string, unknown> | null {
  if (!state) return null
  return {
    status: state.status,
    ...(sessionId ? { sessionId } : {}),
    ...(state.projectId ? { projectId: state.projectId } : {}),
    goal: clamp(state.goal, 800),
    tasks: state.tasks.slice(0, 20).map((task) => ({
      index: task.index,
      ...(task.taskId ?? task.id ? { taskId: task.taskId ?? task.id } : {}),
      title: clamp(task.title, 200),
      agent: 'general',
      ...(task.roleTitle ? { agentTitle: clamp(task.roleTitle, 120) } : {}),
      status: task.status,
      ...(typeof task.stepCount === 'number' ? { stepCount: task.stepCount } : {}),
      ...(task.note ? { note: clamp(task.note, 400) } : {}),
      ...(task.summary ? { summary: clamp(task.summary, 800) } : {}),
      ...(task.error ? { error: clamp(task.error, 600) } : {}),
      ...(() => {
        const stuck = phoneStuck(task.stuck)
        return stuck ? { stuck } : {}
      })()
    }))
  }
}
export function toPhoneEvent(event: RuntimeEvent): PhoneEvent | null {
  const base = {
    type: event.type,
    runId: event.runId,
    sessionId: event.sessionId,
    at: event.at
  }
  switch (event.type) {
    case 'run_started':
      return { ...base, userMessage: phoneMessage(event.userMessage), assistantMessageId: event.assistantMessageId }
    case 'run_finished':
      return { ...base, reason: event.reason }
    case 'message_started':
      return { ...base, messageId: event.messageId, role: event.role }
    case 'message_delta':
      return {
        ...base,
        messageId: event.messageId,
        ...(event.textDelta !== undefined ? { textDelta: clamp(event.textDelta, MAX_MESSAGE_TEXT) } : {}),
        ...(event.thinkingDelta !== undefined ? { thinkingDelta: clamp(event.thinkingDelta, MAX_MESSAGE_TEXT) } : {})
      }
    case 'message_completed':
      return { ...base, messageId: event.messageId, message: phoneMessage(event.message) }
    case 'messages_replaced':
      return {
        ...base,
        messages: event.messages.slice(-MAX_REPLACED_MESSAGES).map(phoneMessage)
      }
    case 'session_updated':
      return { ...base, title: event.title ?? event.meta.title }
    case 'permission_requested':
      return { ...base, request: phonePermission(event.request) }
    case 'permission_resolved':
      return { ...base, requestId: event.requestId, decision: event.decision }
    case 'tool_started':
      return { ...base, messageId: event.messageId, toolUseId: event.block.id, tool: phoneToolSummary(event.block) }
    case 'tool_progress':
      return {
        ...base,
        messageId: event.messageId,
        toolUseId: event.toolUseId,
        ...(event.status ? { status: event.status } : {}),
        ...(event.title ? { title: clamp(event.title, 200) } : {}),
        ...(event.note ? { note: clamp(event.note, 400) } : {}),
        ...(typeof event.percent === 'number' ? { percent: event.percent } : {}),
        ...(typeof event.stepCount === 'number' ? { stepCount: event.stepCount } : {}),
        ...(event.memberTask ? { memberTask: event.memberTask } : {})
      }
    case 'tool_finished':
      return {
        ...base,
        messageId: event.messageId,
        toolUseId: event.toolUseId,
        ...(event.result ? { toolResult: phoneToolResult(event.result) } : {}),
        ...(phoneToolDiff(event.result) ? { toolDiff: phoneToolDiff(event.result) } : {}),
        ...(event.interrupted ? { interrupted: true } : {}),
        ...(event.denied ? { denied: true } : {})
      }
    case 'usage_updated':
      return {
        ...base,
        usage: {
          ...(typeof event.usage.inputTokens === 'number' ? { inputTokens: event.usage.inputTokens } : {}),
          ...(typeof event.usage.outputTokens === 'number' ? { outputTokens: event.usage.outputTokens } : {})
        }
      }
    case 'artifacts_updated':
      return {
        ...base,
        artifacts: event.artifacts.slice(-40).map(phoneArtifact),
        ...(event.artifactId ? { artifactId: event.artifactId } : {})
      }
    case 'todos_updated':
      return {
        ...base,
        todos: event.todos.map((todo) => ({ id: todo.id, text: clamp(todo.text, 200), status: todo.status }))
      }
    case 'super_updated':
      return { ...base, state: phoneSuperState(event.state, event.sessionId) }
    case 'goal_updated':
      return {
        ...base,
        goal: event.goal
          ? {
              status: event.goal.status,
              round: event.goal.round,
              maxRounds: event.goal.maxRounds,
              ...(typeof event.goal.stopReason === 'string' ? { stopReason: clamp(event.goal.stopReason, 200) } : {})
            }
          : null
      }
    case 'plan_updated':
      return {
        ...base,
        planMode: event.planMode,
        plan: event.plan
          ? {
              title: clamp(event.plan.title, 200),
              ...(event.plan.summary ? { summary: clamp(event.plan.summary, 600) } : {}),
              status: event.plan.status,
              steps: event.plan.steps.slice(0, 40).map((step) => ({
                id: step.id,
                text: clamp(step.text, 300)
              })),
              ...(event.plan.risks ? { risks: clamp(event.plan.risks, 600) } : {})
            }
          : null
      }
    case 'research_updated':
      return { ...base, research: event.research ? { status: event.research.status } : null }
    case 'queue_updated':
      return { ...base, queue: event.queue.slice(0, 20).map((item) => ({ id: item.id, text: clamp(item.text, 500) })) }
    case 'compaction':
      return {
        ...base,
        phase: event.phase,
        ...(typeof event.savedTokens === 'number' ? { savedTokens: event.savedTokens } : {})
      }
    case 'notice':
      return { ...base, level: event.level, message: clamp(event.message, 600), ...(event.code ? { code: event.code } : {}) }
    case 'error':
      return { ...base, error: { code: event.error.code, message: clamp(event.error.message, 600) } }
    case 'question_asked':
    case 'question_answered':
    case 'collaboration_updated':
    case 'episodes_captured':
    case 'demo_step':
      return null
    default: {
      const unexpected: never = event
      void unexpected
      return null
    }
  }
}
export interface PhoneInvokeRequest {
  id: string
  method: string
  params: Record<string, unknown>
}
export interface PhoneInvokeError {
  code: string
  message: string
}
export interface PhoneInvokeResult {
  ok: boolean
  result?: unknown
  error?: PhoneInvokeError
}
export type PhoneInvokeHandler = (request: PhoneInvokeRequest) => PhoneInvokeResult | Promise<PhoneInvokeResult>
export const PHONE_METHODS = ['approval.decide', 'run.stop', 'snapshot.get', 'message.send', 'works.get', 'works.preview', 'swarm.stopMember', 'swarm.retryMember', 'swarm.instruction', 'ping'] as const
const MAX_ID = 120
const MAX_METHOD = 80
const MAX_REQUEST_ID = 200
let handler: PhoneInvokeHandler | null = null
let handled = 0
let rejected = 0
export function setPhoneInvokeHandler(next: PhoneInvokeHandler | null): void {
  handler = next
}
export function phoneInvokeStats(): { hasHandler: boolean; handled: number; rejected: number } {
  return { hasHandler: handler !== null, handled, rejected }
}
const fail = (code: string, message: string): PhoneInvokeResult => ({ ok: false, error: { code, message } })
export async function dispatchPhoneInvoke(raw: unknown): Promise<PhoneInvokeResult> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    rejected++
    return fail('bad_request', 'invoke 必须是对象')
  }
  const frame = raw as Record<string, unknown>
  const id = typeof frame.id === 'string' ? frame.id : ''
  const method = typeof frame.method === 'string' ? frame.method : ''
  if (!id || id.length > MAX_ID) {
    rejected++
    return fail('bad_request', '缺 id 或 id 过长')
  }
  if (!method || method.length > MAX_METHOD) {
    rejected++
    return fail('bad_request', '缺 method 或 method 过长')
  }
  if (!(PHONE_METHODS as readonly string[]).includes(method)) {
    rejected++
    return fail('unsupported', `不支持的方法：${method}`)
  }
  const rawParams = frame.params
  const params =
    rawParams && typeof rawParams === 'object' && !Array.isArray(rawParams)
      ? (rawParams as Record<string, unknown>)
      : {}
  if (rawParams !== undefined && (rawParams === null || typeof rawParams !== 'object' || Array.isArray(rawParams))) {
    rejected++
    return fail('bad_request', 'params 必须是对象')
  }
  if (method === 'approval.decide') {
    const requestId = params.requestId
    if (typeof requestId !== 'string' || !requestId || requestId.length > MAX_REQUEST_ID) {
      rejected++
      return fail('bad_request', '缺 requestId')
    }
    if (params.decision !== 'once' && params.decision !== 'deny') {
      rejected++
      return fail('forbidden', '手机端只允许 once / deny')
    }
  }
  if (method === 'run.stop') {
    if (typeof params.runId !== 'string' || !params.runId || params.runId.length > MAX_ID) {
      rejected++
      return fail('bad_request', '缺 runId')
    }
  }
  if (method === 'message.send') {
    if (typeof params.sessionId !== 'string' || !params.sessionId || params.sessionId.length > MAX_REQUEST_ID) {
      rejected++
      return fail('bad_request', '缺 sessionId')
    }
    if (typeof params.text !== 'string' || !params.text.trim()) {
      rejected++
      return fail('bad_request', '消息不能为空')
    }
    if (params.text.length > 20_000) {
      rejected++
      return fail('bad_request', '消息超过 20000 字符')
    }
  }
  if (method === 'works.preview') {
    for (const key of ['workId', 'productId'] as const) {
      const value = params[key]
      if (typeof value !== 'string' || !value || value.length > MAX_REQUEST_ID) {
        rejected++
        return fail('bad_request', `缺 ${key}`)
      }
    }
  }
  if (method === 'swarm.stopMember' || method === 'swarm.retryMember' || method === 'swarm.instruction') {
    for (const key of ['projectId', 'taskId'] as const) {
      const value = params[key]
      if (typeof value !== 'string' || !value || value.length > MAX_REQUEST_ID) {
        rejected++
        return fail('bad_request', `缺 ${key}`)
      }
    }
    if (method !== 'swarm.stopMember') {
      const sessionId = params.sessionId
      if (typeof sessionId !== 'string' || !sessionId || sessionId.length > MAX_REQUEST_ID) {
        rejected++
        return fail('bad_request', '缺 sessionId')
      }
    }
    if (method === 'swarm.instruction') {
      const text = params.text
      if (typeof text !== 'string' || !text.trim()) {
        rejected++
        return fail('bad_request', '指令不能为空')
      }
      if (text.length > 4_000) {
        rejected++
        return fail('bad_request', '指令超过 4000 字符')
      }
    }
  }
  if (!handler) {
    rejected++
    return fail('unavailable', '桌面尚未注册上行处理器')
  }
  handled++
  try {
    const result = await handler({ id, method, params })
    if (!result || typeof result !== 'object') return fail('bad_response', '处理器返回了非法结果')
    return result
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    return fail('failed', message)
  }
}
export interface PhoneWorkProduct {
  id: string
  label: string
  kind: string
  bytes: number
  createdAtMillis: number
}
export interface PhoneWork {
  id: string
  title: string
  kind: string
  logline: string
  updatedAtMillis: number
  stage: string
  progress: number
  chapters: number
  shots: number
  assets: number
  words: number
  products: PhoneWorkProduct[]
  blockingChecks?: number
  stageStatuses?: Record<string, Record<string, unknown>>
}
export const MAX_PHONE_CHECKS = 20
export interface PhoneCheck {
  kind: string
  title: string
  detail: string
}
const MAX_WORKS = 40
export const MAX_PHONE_PREVIEW_BYTES = 4 * 1024 * 1024
export type PhoneDeliveryPreview =
  | { tooLarge: true; bytes: number; mime: string; label: string; kind: string }
  | { tooLarge: false; bytes: number; mime: string; label: string; kind: string; dataBase64: string }
export function deliveryMime(kind: string): string {
  switch (kind) {
    case 'png':
      return 'image/png'
    case 'cover':
      return 'image/jpeg'
    case 'pdf':
      return 'application/pdf'
    case 'mp4':
      return 'video/mp4'
    case 'mov':
      return 'video/quicktime'
    case 'mkv':
      return 'video/x-matroska'
    case 'webm':
      return 'video/webm'
    case 'wav':
      return 'audio/wav'
    case 'mp3':
      return 'audio/mpeg'
    case 'm4a':
      return 'audio/mp4'
    case 'flac':
      return 'audio/flac'
    case 'srt':
      return 'application/x-subrip'
    case 'ass':
      return 'text/x-ssa'
    case 'epub':
      return 'application/epub+zip'
    case 'docx':
      return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    case 'txt':
      return 'text/plain; charset=utf-8'
    case 'md':
      return 'text/markdown; charset=utf-8'
    default:
      return 'application/octet-stream'
  }
}
export function phoneProducts(deliveries: StudioDelivery[]): PhoneWorkProduct[] {
  return [...deliveries]
    .sort((a, b) => b.createdAt - a.createdAt)
    .map((delivery) => ({
      id: delivery.id,
      label: delivery.label || delivery.kind,
      kind: delivery.kind,
      bytes: Number.isFinite(delivery.bytes) ? Math.max(0, Math.round(delivery.bytes)) : 0,
      createdAtMillis: delivery.createdAt
    }))
}
export function phoneStageStatuses(
  stages: Record<string, { status?: string; progress?: number; message?: string }> | undefined
): Record<string, Record<string, unknown>> | undefined {
  if (!stages) return undefined
  const out: Record<string, Record<string, unknown>> = {}
  for (const [id, state] of Object.entries(stages)) {
    if (!state || typeof state !== 'object') continue
    out[id] = {
      status: typeof state.status === 'string' ? state.status : 'waiting',
      ...(typeof state.progress === 'number' && Number.isFinite(state.progress)
        ? { progress: Math.max(0, Math.min(100, Math.round(state.progress))) }
        : {}),
      ...(state.message ? { message: clamp(state.message, 300) } : {})
    }
  }
  return Object.keys(out).length ? out : undefined
}
export function phoneWorks(
  projects: StudioProjectSummary[],
  productsFor: (projectId: string) => PhoneWorkProduct[] = () => [],
  stagesFor: (projectId: string) => Record<string, Record<string, unknown>> | undefined = () => undefined
): PhoneWork[] {
  return [...projects]
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .slice(0, MAX_WORKS)
    .map((project) => ({
      id: project.id,
      title: project.title,
      kind: project.kind,
      logline: project.logline,
      updatedAtMillis: project.updatedAt,
      stage: project.stage,
      progress: Number.isFinite(project.progress) ? Math.max(0, Math.min(100, Math.round(project.progress))) : 0,
      chapters: project.chapters,
      shots: project.shots,
      assets: project.assets,
      words: project.words,
      products: productsFor(project.id),
      ...(typeof project.blockingChecks === 'number' && project.blockingChecks > 0
        ? { blockingChecks: project.blockingChecks }
        : {}),
      ...(() => {
        const stages = stagesFor(project.id)
        return stages ? { stageStatuses: stages } : {}
      })()
    }))
}
export function phoneChecks(checks: StudioCheck[]): PhoneCheck[] {
  return checks
    .filter((check) => !check.resolved && check.level === 'error')
    .slice(0, MAX_PHONE_CHECKS)
    .map((check) => ({
      kind: check.kind,
      title: clamp(check.title, 120),
      detail: clamp(check.detail, 300)
    }))
}
