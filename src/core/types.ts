import type {
  AnswerStyleId,
  Artifact,
  AskUserAnswer,
  AskUserRequest,
  ChatMessage,
  Goal,
  ModelInfo,
  PermissionMode,
  RuntimeEvent,
  SessionPlan,
  StructuredOutputMode,
  StructuredResponseFormat,
  TodoItem,
  ToolCategory,
  TerminalProcessInfo,
  ToolRisk,
  ToolStatus,
  Usage,
  WebSearchResponse
} from '../shared/types'
export type {
  Artifact,
  AskUserAnswer,
  AskUserRequest,
  ChatMessage,
  Goal,
  GoalStatus,
  ModelInfo,
  ModelRef,
  PermissionDecision,
  PermissionMode,
  PermissionPreview,
  PermissionRequest,
  ProviderConfig,
  ProviderKind,
  ProviderTestResult,
  ResultError,
  RunFinishReason,
  RuntimeEvent,
  SessionPlan,
  StructuredOutputMode,
  StructuredResponseFormat,
  TodoItem,
  ToolCategory,
  ToolResult,
  TerminalProcessInfo,
  ToolRisk,
  ToolStatus,
  Usage,
  WebSearchResponse
} from '../shared/types'
export interface GoalPatch {
  status: 'active' | 'completed' | 'blocked'
  summary?: string
  nextStep?: string
  blockedReason?: string
  evidence?: string[]
}
type RuntimeEventBaseKeys = 'seq' | 'runId' | 'sessionId' | 'at'
type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never
export type RuntimeEventPayload = DistributiveOmit<RuntimeEvent, RuntimeEventBaseKeys>
export interface ToolDefinition {
  name: string
  description: string
  parameters: Record<string, unknown>
  category: ToolCategory
  risk: ToolRisk
  titleFor: (input: Record<string, unknown>) => string
}
export interface ProviderStreamRequest {
  system: string
  messages: ChatMessage[]
  tools: ToolDefinition[]
  signal: AbortSignal
  workspace?: string | null
  maxTokens?: number
  temperature?: number
  reasoning?: { effort: import('../shared/types').ReasoningEffort; style: 'effort' | 'thinking' }
  contextWindow?: number
  responseFormat?: StructuredResponseFormat
}
export type ProviderStreamEvent =
  | { type: 'text_delta'; text: string }
  | { type: 'thinking_delta'; text: string }
  | { type: 'tool_call_start'; index: number; id: string; name: string }
  | { type: 'tool_call_delta'; index: number; argsDelta: string }
  | { type: 'tool_call_end'; index: number; id: string; name: string; input: Record<string, unknown>; parseError?: string }
  | { type: 'usage'; usage: Usage }
  | { type: 'notice'; level: 'info' | 'warn' | 'success'; message: string; code?: 'max_tokens' | 'content_filter' | 'stream_resume' | 'structured_degraded'; structuredMode?: StructuredOutputMode }
  | { type: 'demo_step'; index: number; total: number; caption: string }
export interface Provider {
  stream(req: ProviderStreamRequest): AsyncIterable<ProviderStreamEvent>
}
export interface MemberRole {
  name: string
  title: string
  description: string
  systemPrompt: string
  source?: 'builtin' | 'project' | 'user'
}
export interface CollaborationTaskControl {
  projectId: string
  sessionId: string
  taskId: string
  attemptId: string
  stop: () => void
  dismissStuck?: () => void
  setWaiting?: (waiting: boolean) => void
}
export interface CollaborationRuntimePort {
  registerTask(control: CollaborationTaskControl): void
  unregisterTask(input: { projectId: string; taskId: string; attemptId: string }): void
  setTaskWaiting?(input: { projectId: string; taskId: string; attemptId: string; waiting: boolean }): void
  projectState?(projectId: string): import('../shared/types').SuperAgentState | null
  stopTask?(projectId: string, taskId: string): boolean
  dismissTaskStuck?(projectId: string, taskId: string): boolean
  waitForTaskStop?(projectId: string, taskId: string, timeoutMs?: number): Promise<boolean>
  drainTaskMessages?(input: { projectId: string; taskId: string; attemptId: string }): import('../shared/types').CollaborationMessage[]
  postTaskMessage?(input: {
    projectId: string
    taskId: string
    attemptId?: string
    text: string
    kind: 'note' | 'question'
    author?: string
  }): { message: import('../shared/types').CollaborationMessage; projection: import('../shared/types').CollaborationProjection }
  waitForTaskReply?(input: {
    projectId: string
    taskId: string
    questionId: string
    signal: AbortSignal
  }): Promise<{ text: string; messageId: string } | null>
  markTaskMessagesRead?(input: { projectId: string; messageIds: string[] }): void
  markTaskMessagesAdopted?(input: { projectId: string; messageIds: string[] }): void
}
export interface WorkspaceCopy {
  copyId: string
  projectId: string
  taskId: string
  attemptId: string
  sourceWorkspace: string
  path: string
  basePath: string
  baseVersion: string
  baselineHash: string
  mode: 'git-worktree' | 'copy'
  fileCount: number
  createdAt: number
  sharedDirs?: string[]
}
export interface WorkspaceMergeApplied {
  path: string
  action: 'created' | 'modified' | 'deleted'
  afterHash: string | null
  diffAdded?: number
  diffRemoved?: number
}
export interface WorkspaceMergeConflict {
  path: string
  currentPath: string
  incomingPath: string
  basePath?: string
  baseHash?: string
  currentHash?: string
  incomingHash: string
  reason: 'content' | 'delete' | 'create' | 'binary' | 'path-alias'
  currentPreview?: string
  incomingPreview?: string
}
export interface WorkspaceMergeResult {
  copy: WorkspaceCopy
  applied: WorkspaceMergeApplied[]
  conflicts: WorkspaceMergeConflict[]
}
export interface WorkspaceIsolationPort {
  prepare(input: {
    workspace: string
    projectId: string
    sessionId: string
    taskId: string
    attemptId: string
    label: string
  }): Promise<WorkspaceCopy>
  merge(input: {
    copy: WorkspaceCopy
    projectId: string
    taskId: string
    attemptId: string
    label: string
  }): Promise<WorkspaceMergeResult>
  discard?(copy: WorkspaceCopy): Promise<void>
  discardById?(projectId: string, copyId: string): Promise<void>
}
export type SharedResourceKind = 'desktop' | 'port'
export interface SharedResourceOwner {
  ownerId: string
  sessionId: string
  runId?: string
  taskId?: string
  attemptId?: string
  label: string
}
export interface SharedResourceLease {
  id: string
  kind: SharedResourceKind
  resource: string
  owner: SharedResourceOwner
  acquiredAt: number
  expiresAt: number
}
export interface SharedResourcePort {
  acquire(input: {
    kind: SharedResourceKind
    resource: string
    owner: SharedResourceOwner
    ttlMs?: number
    waitMs?: number
  }): Promise<{ ok: true; lease: SharedResourceLease } | { ok: false; holder?: SharedResourceLease; reason: string }>
  releaseOwner(input: { ownerId: string }): Promise<void> | void
  snapshot?(): SharedResourceLease[]
}
export interface CollaborationArtifactPublishInput {
  projectId: string
  taskId?: string
  attemptId?: string
  name: string
  path: string
  workspace: string
  version?: number
  status: 'draft' | 'ready'
  summary?: string
}
export interface CollaborationArtifactOutcome {
  state: import('../shared/types').SuperAgentState
  artifact: import('../shared/types').CollaborationArtifact
  staleTaskIds: string[]
  restoredTaskIds: string[]
}
export interface CollaborationArtifactReadResult {
  state: import('../shared/types').SuperAgentState
  artifact: import('../shared/types').CollaborationArtifact
  content: string
  usage?: import('../shared/types').CollaborationArtifactUsage
}
export interface CollaborationVerificationCandidate {
  version: string
  files: import('../shared/types').CollaborationVerificationFile[]
}
export interface CollaborationVerificationRun extends CollaborationVerificationCandidate {
  command?: import('../shared/types').CollaborationVerificationCommand
  candidateAfter: string
}
export interface CollaborationVerificationPort {
  candidate(input: {
    workspace: string
    files: string[]
    required: string[]
  }): CollaborationVerificationCandidate
  run(input: {
    sessionId: string
    projectId: string
    taskId: string
    workspace: string
    files: string[]
    required: string[]
    command?: string
    timeoutMs?: number
    attempt: number
  }): Promise<CollaborationVerificationRun>
}
export interface CollaborationLimits {
  maxWorkers: number
  hostLimit: number
  auto: boolean
  stuckAlerts?: boolean
  stuckIdleMs?: number
  stuckRepeats?: number
  stuckSteps?: number
}
export interface WorkerSlotLease {
  release(): void
}
export interface WorkerSlotPort {
  acquire(input: { ownerId: string; signal?: AbortSignal }): Promise<WorkerSlotLease | null>
  snapshot?(): { active: number; waiting: number; limit: number }
}
export interface CollaborationArtifactPort {
  list(projectId: string, name?: string): import('../shared/types').CollaborationArtifact[]
  publish(input: CollaborationArtifactPublishInput): Promise<CollaborationArtifactOutcome>
  read(input: {
    projectId: string
    taskId?: string
    attemptId?: string
    name: string
    version?: number
  }): Promise<CollaborationArtifactReadResult>
  revoke(input: {
    projectId: string
    name: string
    version: number
    reason?: string
  }): Promise<CollaborationArtifactOutcome>
}
export interface MemberRunRequest {
  description: string
  prompt: string
  context?: string
  role?: MemberRole
  memberTask?: { index: number; title: string; agent: string }
  projectId?: string
  taskId?: string
  attemptId?: string
  history?: import('../shared/types').WorkerHistoryEntry[]
  instruction?: string
  workspace?: string
  signal?: AbortSignal
  onProgress?: (
    note: string,
    stepCount?: number,
    operations?: import('../shared/types').MemberOperation[],
    workerTodos?: import('../shared/types').WorkerTodo[]
  ) => void
}
export type MemberRunStatus = 'completed' | 'failed' | 'cancelled' | 'exhausted'
export interface MemberRunResult {
  status: MemberRunStatus
  summary: string
  role?: string
  steps: number
  usage: Usage
  error?: string
  failedTools?: string[]
  changedFiles?: Array<Record<string, unknown>>
  operations?: import('../shared/types').MemberOperation[]
  workerTodos?: import('../shared/types').WorkerTodo[]
  history?: import('../shared/types').WorkerHistoryEntry[]
}
export interface PdfOcrRequest {
  path: string
  pages: number[]
  signal?: AbortSignal
}
export interface PdfOcrPage {
  page: number
  text: string
  error?: string
}
export interface PdfOcrResult {
  totalPages: number
  language: string
  engine: string
  pages: PdfOcrPage[]
}
export type PdfOcrHandler = (request: PdfOcrRequest) => Promise<PdfOcrResult>
export interface CommandShell {
  id: string
  label: string
  file: string
}
export interface ToolContext {
  sessionId: string
  runId: string
  messageId: string
  toolUseId: string
  workspace: string | null
  permissionMode: PermissionMode
  snapshotDir: string
  signal: AbortSignal
  depth: number
  readOnly: boolean
  escapeApproved: boolean
  sandbox?: { image: string }
  workerTodos?: {
    get(): import('../shared/types').WorkerTodo[]
    set(todos: import('../shared/types').WorkerTodo[]): void
  }
  attachedFiles?: readonly string[]
  demo: boolean
  goal: Goal | null
  planMode: boolean
  collaborationRuntime?: CollaborationRuntimePort
  taskId?: string
  attemptId?: string
  projectId?: string
  resourceOwnerId?: string
  workspaceIsolation?: WorkspaceIsolationPort
  sharedResources?: SharedResourcePort
  collaborationArtifacts?: CollaborationArtifactPort
  verification?: CollaborationVerificationPort
  workerSlots?: WorkerSlotPort
  collaborationLimits?: CollaborationLimits
  resumeMemberTask?: import('../shared/types').SuperTaskRetryRequest
  superAgentState?: import('../shared/types').SuperAgentState
  getPlan(): SessionPlan | null
  proposePlan(plan: SessionPlan): SessionPlan
  emit: (event: RuntimeEventPayload) => void
  updateGoal: (patch: GoalPatch) => Goal | null
  getTodos(): TodoItem[]
  setTodos(todos: TodoItem[]): void
  getArtifacts(): Artifact[]
  addArtifact(artifact: Artifact): void
  askUser(request: AskUserRequest): Promise<AskUserAnswer>
  progress(note: string, opts?: { title?: string; status?: ToolStatus; percent?: number; memberTask?: import('../shared/types').MemberTaskProgress }): void
  remember?: (input: {
    text: string
    scope: 'project' | 'global'
    tags?: string[]
  }) => Promise<{ scope: 'project' | 'global'; text: string }>
  runMemberTask(req: MemberRunRequest): Promise<MemberRunResult>
  agents?: MemberRole[]
  searchWeb?: (input: { query: string; maxResults?: number; signal: AbortSignal }) => Promise<WebSearchResponse>
  ocrPdf?: PdfOcrHandler
  terminal?: TerminalToolHandler
  media?: MediaToolHandler
  studio?: StudioToolHandler
  vision?: { provider: Provider; model: ModelInfo }
  commandShell?: CommandShell
}
export interface StudioToolRequest {
  action: string
  projectId?: string
  [key: string]: unknown
}
export interface StudioToolResponse {
  summary: string
  data?: unknown
}
export type StudioToolHandler = (input: StudioToolRequest) => Promise<StudioToolResponse>
export interface TerminalToolInput {
  action: 'list' | 'start' | 'run' | 'read' | 'write' | 'stop' | 'close' | 'restart'
  id?: string
  command?: string
  title?: string
  data?: string
  tail?: number
  timeoutMs?: number
  cwd?: string | null
}
export interface TerminalToolResponse {
  ok: boolean
  summary: string
  process?: TerminalProcessInfo
  processes?: TerminalProcessInfo[]
  output?: string
  exitCode?: number
  error?: string
  hint?: string
  waitedMs?: number
}
export type TerminalToolHandler = (input: TerminalToolInput) => Promise<TerminalToolResponse>
export type WebSearchHandler = (input: {
  query: string
  maxResults?: number
  signal: AbortSignal
}) => Promise<WebSearchResponse>
export interface MediaProgressUpdate {
  stage: string
  percent?: number
}
export interface MediaGenerateImageInput {
  workspace: string
  prompt: string
  referencePath?: string
  width: number
  height: number
  seed?: number
  signal: AbortSignal
  onProgress: (update: MediaProgressUpdate) => void
  onPromptId?: (promptId: string) => void
}
export interface MediaGenerateVideoInput {
  workspace: string
  prompt: string
  referencePaths: string[]
  lastFramePath?: string
  mode?: 'reference' | 'first-only' | 'first-last'
  width: number
  height: number
  seconds: number
  seed?: number
  signal: AbortSignal
  onProgress: (update: MediaProgressUpdate) => void
  onPromptId?: (promptId: string) => void
}
export interface MediaFilmShot {
  prompt: string
  imagePrompt?: string
  seconds: number
  lastFramePath?: string
  continuePrevious?: boolean
}
export interface MediaGenerateFilmInput {
  workspace: string
  shots: MediaFilmShot[]
  style: string
  width: number
  height: number
  seed?: number
  signal: AbortSignal
  onProgress: (update: MediaProgressUpdate) => void
}
export interface MediaFilmResult extends MediaArtifactResult {
  shots: MediaArtifactResult[]
  coverPath?: string
}
export interface MediaEditInput {
  workspace: string
  inputPath: string
  inputPaths?: string[]
  outputPath?: string
  operation: 'trim' | 'crop' | 'resize' | 'rotate' | 'flip' | 'speed' | 'mute' | 'volume' | 'extract_audio' | 'extract_frame' | 'gif' | 'convert' | 'concat'
  startSeconds?: number
  endSeconds?: number
  fromEnd?: boolean
  atSeconds?: number
  width?: number
  height?: number
  x?: number
  y?: number
  angle?: number
  flip?: 'horizontal' | 'vertical'
  speed?: number
  volume?: number
  format?: string
  fps?: number
  signal: AbortSignal
  onProgress: (update: MediaProgressUpdate) => void
}
export interface MediaArtifactResult {
  path: string
  mediaKind?: 'image' | 'video' | 'audio'
  width?: number
  height?: number
  durationSec?: number
  bytes: number
  seed?: number
  model: string
  engine: string
  elapsedMs: number
  thumbnailDataUrl?: string
  referencePath?: string
}
export interface MediaDescribeInput {
  workspace: string
  path: string
  question?: string
  frames?: number
  signal: AbortSignal
  onProgress: (update: MediaProgressUpdate) => void
  visionProvider?: { provider: Provider; model: ModelInfo }
}
export interface MediaDescribeResult {
  text: string
  model: string
  frameCount: number
  elapsedMs: number
  fallback?: boolean
}
export interface MediaProbeResult {
  kind: 'image' | 'video' | 'audio' | 'unknown'
  width?: number
  height?: number
  durationSec?: number
  fps?: number
  codec?: string
  hasVideo?: boolean
  hasAudio?: boolean
  bytes: number
}
export interface MediaRunWorkflowInput {
  workspace: string
  modelId: string
  modelLabel: string
  workflow: import('../shared/studio').MediaWorkflowSpec
  prompt: string
  negativePrompt?: string
  referencePaths: string[]
  width: number
  height: number
  seconds?: number
  seed?: number
  signal: AbortSignal
  onProgress: (update: MediaProgressUpdate) => void
}
export interface MediaRenderAnimationInput {
  workspace: string
  htmlPath: string
  outputPath?: string
  durationSec: number
  fps: number
  width: number
  height: number
  timeUnit?: 'seconds' | 'milliseconds'
  signal: AbortSignal
  onProgress: (update: MediaProgressUpdate) => void
}
export interface MediaCatalogHandler {
  status(): Promise<import('../shared/studio').MediaCatalogStatus>
  manifest(id: string): Promise<import('../shared/studio').MediaModelManifest>
  installModel(
    id: string,
    onProgress: (update: MediaProgressUpdate) => void,
    signal: AbortSignal
  ): Promise<import('../shared/studio').MediaCatalogStatus>
  uninstallModel(id: string): Promise<import('../shared/studio').MediaCatalogStatus>
  installEngine(id: string): Promise<import('../shared/studio').MediaCatalogStatus>
  startEngine(id: string): Promise<import('../shared/studio').MediaCatalogStatus>
  stopEngine(id: string): Promise<import('../shared/studio').MediaCatalogStatus>
  registerModel(manifest: Record<string, unknown>): Promise<import('../shared/studio').MediaCatalogStatus>
  removeModel(id: string): Promise<import('../shared/studio').MediaCatalogStatus>
  registerEngine(manifest: Record<string, unknown>): Promise<import('../shared/studio').MediaCatalogStatus>
  removeEngine(id: string): Promise<import('../shared/studio').MediaCatalogStatus>
}
export interface MediaToolHandler {
  status(): Promise<import('../shared/types').MediaEngineStatus>
  catalog?: MediaCatalogHandler
  generateImage(input: MediaGenerateImageInput): Promise<MediaArtifactResult>
  generateVideo(input: MediaGenerateVideoInput): Promise<MediaArtifactResult>
  generateFilm(input: MediaGenerateFilmInput): Promise<MediaFilmResult>
  runWorkflow(input: MediaRunWorkflowInput): Promise<MediaArtifactResult>
  renderAnimation(input: MediaRenderAnimationInput): Promise<MediaArtifactResult>
  editMedia(input: MediaEditInput): Promise<MediaArtifactResult>
  probeMedia(input: { workspace: string; path: string }): Promise<MediaProbeResult>
  describeMedia(input: MediaDescribeInput): Promise<MediaDescribeResult>
}
export interface BuildSystemPromptOptions {
  workspace?: string | null
  permissionMode?: PermissionMode
  projectMemory?: string
  projectContext?: string
  platform?: NodeJS.Platform | string
  modelLabel?: string
  date?: Date
  demo?: boolean
  todos?: TodoItem[]
  tools?: ToolDefinition[]
  goal?: Goal | null
  planMode?: boolean
  webSearchAvailable?: boolean
  agents?: MemberRole[]
  answerStyle?: AnswerStyleId
  answerStyleCustom?: string
  terminalShell?: { id: string; label: string }
  superAgentState?: import('../shared/types').SuperAgentState
}
export type ConnectionTestOptions = {
  timeoutMs?: number
}
