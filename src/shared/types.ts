import { diffArrays, diffChars } from 'diff'
import type { StudioKind } from './studio'
import type { ShortcutMap } from './shortcuts'
import type { CloudMediaCapability, CloudMediaProvider } from './media-cloud'
export interface ResultError {
  code: string
  message: string
  hint?: string
  retryable?: boolean
}
export type Result<T> = { ok: true; data: T } | { ok: false; error: ResultError }
export type Platform = 'win32' | 'darwin' | 'linux'
export type PermissionMode = 'read-only' | 'ask' | 'auto'
export type CloseAction = 'ask' | 'minimize' | 'quit'
export type SessionMode = 'work' | 'chat' | 'research'
export type ResearchDepth = 'quick' | 'standard' | 'deep'
export type ResearchStatus = 'idle' | 'planning' | 'ready' | 'searching' | 'completed' | 'stopped' | 'error'
export interface ResearchState {
  topic: string
  depth: ResearchDepth
  status: ResearchStatus
  round: number
  maxRounds: number
  minSources: number
  sourceCount: number
  startedAt: number
  updatedAt: number
  plan?: string
  steer?: string
  steers?: Array<{ id: string; text: string; at: number; consumedAt?: number }>
  gap?: string
  artifactId?: string
}
export type PlanStatus = 'pending' | 'executing' | 'completed' | 'rejected'
export interface PlanStep {
  id: string
  text: string
}
export interface SessionPlan {
  id: string
  title: string
  summary: string
  steps: PlanStep[]
  risks?: string
  status: PlanStatus
  feedback?: string
  createdAt: number
  updatedAt: number
  approvedAt?: number
  completedAt?: number
  artifactId?: string
}
export interface CheckpointFile {
  path: string
  existed: boolean
  beforeHash: string | null
  afterHash: string | null
  snapshotPath?: string
}
export interface TurnCheckpoint {
  id: string
  sessionId: string
  messageId: string
  messageIndex: number
  label: string
  kind?: 'turn' | 'stage'
  keepMessage?: boolean
  createdAt: number
  files: CheckpointFile[]
  todos: TodoItem[]
  artifactIds: string[]
  plan: SessionPlan | null
  planMode?: boolean
}
export type RewindScope = 'both' | 'code' | 'conversation'
export interface CheckpointReplayStep {
  toolUseId: string
  name: string
  title: string
  action: 'skip' | 'rerun' | 'denied' | 'conflict' | 'needs_review'
  reason: string
  absolutePath?: string
  afterHash?: string
}
export interface CheckpointReplayPreview {
  checkpointId: string
  assistantMessageId: string | null
  steps: CheckpointReplayStep[]
  skip: number
  rerun: number
  denied: number
  needsReview: number
  conflicts: RewindConflict[]
  messageFound: boolean
}
export interface CheckpointResume {
  assistantMessageId: string
  toolUseIds: string[]
}
export interface RewindConflict {
  path: string
  reason: string
}
export interface RewindFilePreview {
  path: string
  existed: boolean
  conflict: boolean
}
export interface RewindPreview {
  checkpoint: TurnCheckpoint
  files: RewindFilePreview[]
  conflicts: RewindConflict[]
  messageFound: boolean
  fileCount: number
  removableMessages: number
}
export interface RewindResult {
  checkpointId: string
  kind?: 'turn' | 'stage'
  scope: RewindScope
  restoredFiles: number
  removedFiles: number
  removedMessages: number
}
export type ThemeMode = 'dark' | 'light'
export type CodeFontId = 'ibm-plex' | 'jetbrains' | 'system'
export type ProviderKind = 'openai-compat' | 'anthropic' | 'demo'
export type StructuredOutputMode = 'json_schema' | 'json_object' | 'forced_tool' | 'prompt'
export interface StructuredOutputStatus {
  mode: StructuredOutputMode
  degraded: boolean
  reason?: string
}
export interface StructuredResponseFormat {
  name: string
  schema: Record<string, unknown>
  strict?: boolean
}
export type ReasoningEffort = 'auto' | 'off' | 'low' | 'medium' | 'high' | 'xhigh' | 'max'
export interface ProviderRetryPolicy {
  maxRetries: number
  delays: number[]
}
export interface ModelPricing {
  inputPerMTok: number
  outputPerMTok: number
  cacheReadPerMTok?: number
}
export interface ModelInfo {
  id: string
  label: string
  contextWindow: number
  maxOutput?: number
  maxOutputEdited?: boolean
  supportsTools: boolean
  supportsReasoning?: boolean
  supportsVision?: boolean
  reasoningStyle?: 'effort' | 'thinking'
  reasoningEfforts?: ReasoningEffort[]
  defaultContextWindow?: number
  contextOptions?: number[]
  contextEdited?: boolean
  pricing?: ModelPricing
  note?: string
}
export type ProviderCategory = 'cn' | 'global' | 'local' | 'custom'
export interface ProviderConfig {
  id: string
  kind: ProviderKind
  name: string
  baseUrl: string
  models: ModelInfo[]
  category?: ProviderCategory
  apiKeyStored: boolean
  enabled: boolean
  headers?: Record<string, string>
  retry?: ProviderRetryPolicy
  isBuiltin?: boolean
  managedBySubscription?: boolean
  modelsSyncedAt?: number
}
export interface ModelRef {
  providerId: string
  modelId: string
  contextWindow?: number
}
export interface ProviderTestResult {
  ok: boolean
  latencyMs: number
  modelCount?: number
  message: string
}
export interface SaveCloudMediaProviderInput {
  id: string
  baseUrl?: string
  model?: string
  voice?: string
  enabled?: boolean
  apiKey?: string
}
export type ChatRole = 'user' | 'assistant' | 'system'
export type ToolCategory = 'read' | 'write' | 'exec' | 'meta'
export type ToolRisk = 'low' | 'medium' | 'high'
export type ToolStatus = 'running' | 'success' | 'error' | 'denied' | 'interrupted' | 'waiting'
export interface ToolResult {
  ok: boolean
  output: string
  error?: string
  hint?: string
  durationMs?: number
  meta?: Record<string, unknown>
}
export interface TextBlock {
  type: 'text'
  text: string
}
export interface ThinkingBlock {
  type: 'thinking'
  text: string
  durationMs?: number
}
export interface ToolUseBlock {
  type: 'tool_use'
  id: string
  name: string
  title: string
  category: ToolCategory
  input: Record<string, unknown>
  status: ToolStatus
  result?: ToolResult
  startedAt?: number
  finishedAt?: number
  progressPercent?: number
  parallelGroup?: string
  memberTasks?: MemberTaskProgress[]
}
export type MemberProgressStatus = 'queued' | 'running' | 'completed' | 'failed' | 'cancelled' | 'exhausted'
export interface StuckAlert {
  id: string
  taskId: string
  taskTitle: string
  attemptId?: string
  reason: string
  detectedAt: number
  lastEffectiveAt: number
  stepsSinceProgress: number
  repeatedCount: number
  lastOperation?: string
  evidence?: MemberOperation[]
  status?: 'open' | 'resolved'
  resolution?: 'completed' | 'stopped' | 'failed' | 'waiting' | 'dismissed' | 'progress' | 'superseded'
  resolvedAt?: number
  resolutionNote?: string
}
export interface MemberOperation {
  id: string
  name: string
  title: string
  status: ToolStatus
  input?: string
  output?: string
  error?: string
  effective?: boolean
  target?: string
  afterHash?: string
  diffPreview?: string
  startedAt?: number
  finishedAt?: number
}
export interface MemberTaskProgress {
  index: number
  title: string
  agent: string
  agentTitle?: string
  status: MemberProgressStatus
  stepCount?: number
  note?: string
  summary?: string
  error?: string
  operations?: MemberOperation[]
}
export const SUPER_AGENT_TOOL = 'super_agent'
const LEGACY_SUPER_AGENT_TOOLS: ReadonlySet<string> = new Set(['swarm'])
export function isSuperAgentTool(name: string | undefined): boolean {
  return name === SUPER_AGENT_TOOL || (name !== undefined && LEGACY_SUPER_AGENT_TOOLS.has(name))
}
export type SuperTaskStatus = 'queued' | 'running' | 'completed' | 'failed' | 'cancelled' | 'stalled' | 'blocked'
export type CollaborationTaskStatus = 'waiting' | 'running' | 'delivered' | 'verified' | 'failed' | 'blocked' | 'cancelled'
export type CollaborationStatusSource = 'router' | 'worker' | 'verifier' | 'user' | 'system' | 'legacy'
export type CollaborationAttemptStatus = 'running' | 'delivered' | 'verified' | 'failed' | 'cancelled' | 'superseded'
export interface CollaborationAttempt {
  id: string
  taskId: string
  attempt: number
  status: CollaborationAttemptStatus
  startedAt: number
  finishedAt?: number
  source: CollaborationStatusSource
  summary?: string
  error?: string
}
export type CollaborationMessageStatus = 'pending' | 'delivered' | 'read' | 'adopted' | 'cancelled' | 'failed'
export type CollaborationMessageDirection = 'main' | 'worker'
export type CollaborationMessageKind = 'directive' | 'note' | 'question' | 'answer'
export interface CollaborationMessage {
  id: string
  projectId: string
  taskId?: string
  attemptId?: string
  text: string
  status: CollaborationMessageStatus
  direction: CollaborationMessageDirection
  kind: CollaborationMessageKind
  replyTo?: string
  author?: string
  createdAt: number
  updatedAt: number
  deliveredAt?: number
  readAt?: number
  adoptedAt?: number
  cancelledAt?: number
  failedAt?: number
  error?: string
  idempotencyKey: string
  informational: true
}
export type CollaborationActionKind = 'execute_attempt' | 'verify' | 'apply_write' | 'notify' | 'resume'
export type CollaborationActionStatus = 'pending' | 'running' | 'executed' | 'done' | 'uncertain' | 'cancelled' | 'failed'
export interface CollaborationAction {
  id: string
  projectId: string
  taskId?: string
  attemptId?: string
  kind: CollaborationActionKind
  label: string
  status: CollaborationActionStatus
  idempotencyKey: string
  createdAt: number
  updatedAt: number
  startedAt?: number
  executedAt?: number
  confirmedAt?: number
  confirmedBy?: 'user' | 'system' | 'verifier' | 'router' | 'worker'
  requiresReview?: boolean
  result?: string
  error?: string
}
export interface CollaborationProjection {
  projectId: string
  title: string
  revision: number
  updatedAt: number
  pending: CollaborationAction[]
  uncertain: CollaborationAction[]
  messages: CollaborationMessage[]
  nextAction: CollaborationAction | null
  readOnly?: boolean
  readOnlyReason?: string
}
export interface CollaborationStatusChange {
  id: string
  taskId: string
  attemptId?: string
  from?: CollaborationTaskStatus
  to: CollaborationTaskStatus
  at: number
  source: CollaborationStatusSource
  reason?: string
}
export interface PlanNeed {
  taskId: string
  result: string
  artifact?: string
  artifactVersion?: number
}
export type CollaborationArtifactStatus = 'draft' | 'ready' | 'revoked'
export interface CollaborationArtifact {
  id: string
  projectId: string
  name: string
  version: number
  path: string
  status: CollaborationArtifactStatus
  taskId?: string
  attemptId?: string
  summary?: string
  hash: string
  size: number
  snapshotPath: string
  publishedAt: number
  revokedAt?: number
  revokeReason?: string
}
export type CollaborationArtifactUsageStatus = 'current' | 'outdated'
export type CollaborationVerificationStatus = 'pending' | 'passed' | 'failed' | 'stale' | 'review'
export interface PlanVerification {
  files: string[]
  command?: string
  maxReworks?: number
  timeoutMs?: number
}
export interface CollaborationVerificationFile {
  path: string
  required: boolean
  exists: boolean
  hash?: string
  size?: number
}
export interface CollaborationVerificationCommand {
  command: string
  exitCode: number | null
  output: string
  timedOut: boolean
  durationMs: number
}
export interface CollaborationVerification {
  id: string
  projectId: string
  taskId: string
  verifies: string[]
  candidateVersion: string
  files: CollaborationVerificationFile[]
  command?: CollaborationVerificationCommand
  status: CollaborationVerificationStatus
  checkedAt: number
  attempt: number
  reworkCount: number
  maxReworks: number
  staleChecks?: number
  error?: string
}
export interface MemberTaskUsage {
  inputTokens: number
  outputTokens: number
  totalTokens: number
}
export interface CollaborationUsageTotals {
  inputTokens: number
  outputTokens: number
  totalTokens: number
  acceptedTasks: number
  failedAttempts: number
  updatedAt: number
}
export interface CollaborationArtifactUsage {
  id: string
  artifactId: string
  name: string
  version: number
  taskId: string
  attemptId: string
  readAt: number
  status: CollaborationArtifactUsageStatus
}
export type CollaborationConflictStatus = 'open' | 'resolved'
export type CollaborationConflictReason = 'content' | 'delete' | 'create' | 'binary' | 'path-alias'
export interface CollaborationConflict {
  id: string
  projectId: string
  taskId?: string
  attemptId?: string
  path: string
  currentPath: string
  incomingPath: string
  basePath?: string
  baseHash?: string
  currentHash?: string
  incomingHash: string
  reason: CollaborationConflictReason
  currentPreview?: string
  incomingPreview?: string
  status: CollaborationConflictStatus
  createdAt: number
  updatedAt: number
  resolvedAt?: number
  resolution?: 'current' | 'incoming'
  error?: string
}
export interface WorkspaceCopyInfo {
  copyId: string
  path: string
  baseVersion: string
  baselineHash: string
  mode: 'git-worktree' | 'copy'
  fileCount: number
  createdAt: number
  sharedCount?: number
}
export interface SharedResourceView {
  id: string
  kind: 'desktop' | 'port'
  resource: string
  ownerLabel: string
  ownerId: string
  sessionId: string
  taskId?: string
  acquiredAt: number
  expiresAt: number
}
export interface PlanRevisionTask {
  key: string
  title: string
  deliverable: string
  files: string[]
  dependsOn: string[]
  needs: PlanNeed[]
  waitReason?: string
  verify?: PlanVerification
  verifies?: string[]
}
export interface PlanRevisionSnapshot {
  revision: number
  at: number
  goal: string
  tasks: PlanRevisionTask[]
}
export interface WorkerTodo {
  id: string
  text: string
  status: 'pending' | 'in_progress' | 'completed'
}
export interface WorkerHistoryEntry {
  role: 'user' | 'assistant'
  text: string
  at: number
}
export interface SuperTask {  id: string
  taskId?: string
  planKey?: string
  index: number
  title: string
  prompt: string
  promptFull?: string
  deliverable?: string
  files?: string[]
  needs?: PlanNeed[]
  waitReason?: string
  planRemoved?: boolean
  workspaceCopy?: WorkspaceCopyInfo
  conflictCount?: number
  artifactUsage?: CollaborationArtifactUsage[]
  needsRetest?: boolean
  staleArtifacts?: string[]
  earlyStartedBy?: string[]
  verify?: PlanVerification
  verifies?: string[]
  verification?: CollaborationVerification
  verificationHistory?: CollaborationVerification[]
  reworkFeedback?: string
  reworkCount?: number
  usage?: MemberTaskUsage
  stuck?: StuckAlert
  role: string
  roleTitle?: string
  status: SuperTaskStatus
  dependsOn: string[]
  note?: string
  summary?: string
  error?: string
  stepCount?: number
  attempts: number
  currentAttemptId?: string
  attemptHistory?: CollaborationAttempt[]
  statusHistory?: CollaborationStatusChange[]
  startedAt?: number
  finishedAt?: number
  lastActivityAt?: number
  waitingForApproval?: boolean
  waitingApprovalSince?: number
  operations?: MemberOperation[]
  workerTodos?: WorkerTodo[]
  workerHistory?: WorkerHistoryEntry[]
}
export interface SuperTaskRetryRequest {
  projectId: string
  runId: string
  goal: string
  task: SuperTask
  instruction?: string
}
export interface SuperAgentState {
  runId: string
  toolUseId?: string
  projectId?: string
  revision?: number
  planRevision?: number
  planHistory?: PlanRevisionSnapshot[]
  conflicts?: CollaborationConflict[]
  artifacts?: CollaborationArtifact[]
  usage?: CollaborationUsageTotals
  stuckAlerts?: StuckAlert[]
  goal: string
  status: 'running' | 'completed' | 'partial' | 'failed' | 'cancelled'
  tasks: SuperTask[]
  createdAt: number
  updatedAt: number
  finishedAt?: number
}
export interface ContentBlockError {
  type: 'error'
  message: string
  code?: string
}
export type ContentBlock = TextBlock | ThinkingBlock | ToolUseBlock | ContentBlockError
export interface Usage {
  inputTokens: number
  outputTokens: number
  contextUsed?: number
  contextLimit?: number
  cacheReadTokens?: number
  contextUsedSource?: 'api' | 'estimate'
  costUsd?: number
}
export interface TokenActivityDay {
  date: string
  inputTokens: number
  outputTokens: number
  cacheReadTokens: number
  estimatedTokens: number
  totalTokens: number
  requests: number
}
export interface TokenActivitySummary {
  days: TokenActivityDay[]
  today: number
  week: number
  yearTotal: number
  total: number
  activeDays: number
  estimatedTokens: number
  generatedAt: number
}
export interface PairIssueResult {
  qr: string
  code: string
  expiresAt: number
  nonce: string
  relayHint?: string
  hasFingerprint: boolean
}
export interface PairDeviceView {
  deviceId: string
  pairedAt: number
  name?: string
}
export interface ChatImage {
  mediaType: string
  dataBase64: string
  name?: string
}
export interface MessageAttachment {
  name: string
  path?: string
  size: number
  kind: 'text' | 'image' | 'file'
  mediaType?: string
  note?: string
  truncated?: boolean
}
export interface ChatMessage {
  id: string
  role: ChatRole
  content: ContentBlock[]
  createdAt: number
  model?: string
  usage?: Usage
  displayText?: string
  attachments?: MessageAttachment[]
  images?: ChatImage[]
  hidden?: boolean
  interrupted?: boolean
  error?: ResultError
  stageBoundary?: { checkpointId: string; label: string }
  preservedMessageIds?: string[]
  modelTrimChars?: number
  modelTrimThroughId?: string
}
export type GoalStatus = 'active' | 'paused' | 'completed' | 'blocked' | 'cancelled'
export type GoalStopReason =
  | 'user_paused'
  | 'user_stopped'
  | 'app_restarted'
  | 'error'
  | 'budget_rounds'
  | 'budget_tool_calls'
  | 'budget_time'
  | 'no_progress'
  | 'blocked'
export interface Goal {
  id: string
  objective: string
  status: GoalStatus
  round: number
  maxRounds: number
  maxRoundsAuto?: boolean
  summary?: string
  nextStep?: string
  blockedReason?: string
  stopReason?: GoalStopReason
  evidence?: string[]
  toolCalls?: number
  activeMs?: number
  noProgressRounds?: number
  progressKeys?: string[]
  maxActiveMs?: number
  maxNoProgressRounds?: number
  createdAt: number
  updatedAt: number
  completedAt?: number
  cancelledAt?: number
}
export type TodoStatus = 'pending' | 'in_progress' | 'completed'
export interface TodoItem {
  id: string
  text: string
  status: TodoStatus
}
export type ArtifactKind = 'html' | 'markdown' | 'code' | 'svg' | 'text' | 'file'
export interface Artifact {
  id: string
  title: string
  kind: ArtifactKind
  path?: string
  content?: string
  language?: string
  createdAt: number
  updatedAt: number
}
export type ArtifactVersionSource = 'baseline' | 'agent' | 'restore' | 'manual'
export interface ArtifactVersionInfo {
  id: string
  artifactId: string
  title: string
  kind: ArtifactKind
  language?: string
  createdAt: number
  source: ArtifactVersionSource
  size: number
  hash: string
  restorable: boolean
}
export type ArtifactExportFormat = 'original' | 'markdown' | 'html' | 'text' | 'pdf'
export interface SessionMeta {
  id: string
  title: string
  workspace: string | null
  model: ModelRef
  permissionMode: PermissionMode
  mode?: SessionMode
  reasoningEffort?: ReasoningEffort
  planMode?: boolean
  plan?: SessionPlan | null
  research?: ResearchState | null
  superProgress?: { total: number; running: number; completed: number; failed: number; retest?: number }
  superRunId?: string
  superRevision?: number
  superCreatedAt?: number
  createdAt: number
  updatedAt: number
  messageCount: number
  preview?: string
  todoProgress?: { completed: number; total: number }
  pinned?: boolean
  archived?: boolean
  demo?: boolean
  temporary?: boolean
}
export interface Session extends SessionMeta {
  messages: ChatMessage[]
  todos: TodoItem[]
  artifacts: Artifact[]
  usage: Usage
  goal?: Goal | null
  superAgent?: SuperAgentState | null
  collaboration?: CollaborationProjection
  liveMessageId?: string
}
export interface Project {
  id: string
  name: string
  path: string
  lastOpenedAt: number
}
export type PermissionDecision = 'once' | 'always' | 'deny'
export interface PermissionResponse {
  decision: PermissionDecision
  sandbox?: boolean
}
export interface CommandSandboxStatus {
  available: boolean
  kind: 'docker'
  image: string
  reason: string
  checkedAt: number
}
export interface PermissionSandboxOption {
  available: boolean
  image: string
  reason?: string
  suggested?: boolean
}
export type PermissionRuleKind = 'tool' | 'prefix' | 'path'
export type PermissionRuleDecision = 'allow' | 'deny'
export interface PermissionRule {
  id: string
  workspace: string
  tool: string
  kind: PermissionRuleKind
  pattern: string
  decision: PermissionRuleDecision
  createdAt: number
}
export interface PermissionLogEntry {
  id: string
  at: number
  workspace: string | null
  sessionId: string
  toolName: string
  title: string
  decision: PermissionDecision
}
export type AgentActorKind = 'main' | 'worker'
export interface AgentToolGrant {
  token: string
  kind: AgentActorKind
  id: string
  sessionId: string
  runId: string
  taskId?: string
  attemptId?: string
  allowedTools: string[]
  enforceToolAllowlist: boolean
  writeRoots: string[]
  enforceWriteScope: boolean
  issuedAt: number
  expiresAt: number
}
export interface ToolAuditEntry {
  id: string
  at: number
  sessionId: string
  runId: string
  actor: AgentActorKind
  actorId: string
  taskId?: string
  attemptId?: string
  toolName: string
  decision: 'allow' | 'deny'
  reason?: string
  sandbox?: boolean
  workspace: string | null
}
export interface PermissionPreview {
  kind: 'command' | 'diff' | 'path' | 'text' | 'json'
  content: string
}
export interface PermissionRequest {
  id: string
  sessionId: string
  toolUseId: string
  toolName: string
  title: string
  summary: string
  category: ToolCategory
  risk: ToolRisk
  input: Record<string, unknown>
  preview?: PermissionPreview
  sandbox?: PermissionSandboxOption
  allowAlways?: boolean
  projectId?: string
  taskId?: string
  attemptId?: string
  createdAt: number
}
export interface AskUserOption {
  label: string
  description?: string
  value: string
}
export interface AskUserRequest {
  id: string
  sessionId: string
  toolUseId: string
  question: string
  options: AskUserOption[]
  allowCustom: boolean
  createdAt: number
}
export interface AskUserAnswer {
  value: string
  label: string
  custom?: boolean
}
export interface Attachment {
  id: string
  name: string
  path: string
  size: number
  kind: 'text' | 'image' | 'file'
  content?: string | null
  mediaType?: string
  truncated?: boolean
  note?: string
}
export interface GitFileStatus {
  path: string
  origPath?: string
  indexStatus: string
  worktreeStatus: string
  staged: boolean
  unstaged: boolean
  untracked: boolean
  conflicted: boolean
}
export interface GitIdentity {
  name: string | null
  email: string | null
  configured: boolean
}
export interface GitStatus {
  isRepo: boolean
  root: string | null
  branch: string | null
  detached: boolean
  upstream: string | null
  ahead: number
  behind: number
  hasCommits: boolean
  files: GitFileStatus[]
  stagedCount: number
  changedCount: number
  identity: GitIdentity
}
export interface GitDiff {
  path: string
  staged: boolean
  diff: string
  truncated: boolean
  binary: boolean
}
export interface GitBranch {
  name: string
  current: boolean
  upstream: string | null
  lastCommitAt: number | null
  lastCommitSubject: string
}
export interface GitCommit {
  hash: string
  shortHash: string
  author: string
  date: number
  subject: string
}
export interface GitCommitDetail {
  commit: GitCommit
  body: string
  diff: string
  truncated: boolean
}
export interface GitCommitResult {
  status: GitStatus
  commitHash: string | null
  summary: string
}
export type TerminalProcessKind = 'shell' | 'task'
export type TerminalProcessStatus = 'running' | 'exited'
export interface TerminalProcessInfo {
  id: string
  title: string
  cwd: string
  kind: TerminalProcessKind
  command?: string
  shellId?: string
  shellLabel?: string
  status: TerminalProcessStatus
  pid?: number
  createdAt: number
  exitCode?: number
}
export interface TerminalShellProfile {
  id: string
  label: string
  detail: string
  isDefault?: boolean
  disabled?: boolean
}
export interface TerminalEventPayload {
  type: 'data' | 'state' | 'removed'
  id: string
  info?: TerminalProcessInfo
  chunk?: string
  stream?: 'stdout' | 'stderr'
  pty?: boolean
  autoClosed?: boolean
}
export type WebSearchProvider = 'native' | 'tavily' | 'brave' | 'serper' | 'searxng'
export interface WebSearchSettings {
  enabled: boolean
  provider: WebSearchProvider
  baseUrl?: string
  apiKeyStored: boolean
  maxResults: number
}
export interface WebSearchSource {
  rank: number
  title: string
  url: string
  snippet: string
  publishedAt?: string
  engine?: string
}
export interface WebSearchResponse {
  query: string
  provider: string
  sources: WebSearchSource[]
  answer?: string
  elapsedMs: number
  cached?: boolean
}
export interface MediaEngineSettings {
  enabled: boolean
  comfyuiUrl: string
  comfyuiDir: string | null
  ffmpegPath: string | null
  autoStart: boolean
  imageTimeoutSec: number
  videoTimeoutSec: number
  outputDir: string
  imageModelId?: string | null
  videoModelId?: string | null
  musicModelId?: string | null
}
export type MediaKind = 'image' | 'video' | 'audio'
export interface MediaToolMeta {
  kind: MediaKind
  path: string
  artifactId?: string
  title: string
  model: string
  engine: string
  bytes: number
  width?: number
  height?: number
  durationSec?: number
  seed?: number
  elapsedMs?: number
  thumbnailDataUrl?: string
  referencePath?: string
}
export interface MediaEngineModelStatus {
  id: 'image' | 'video' | 'audio'
  label: string
  ready: boolean
  verified: boolean
  missing: string[]
  installed: string[]
  modes?: { ref2va: boolean; fl2va: boolean }
}
export interface MediaEngineStatus {
  engine: {
    online: boolean
    url: string
    version?: string
    gpu?: string
    vramTotalMb?: number
    vramFreeMb?: number
    message: string
  }
  models: MediaEngineModelStatus[]
  nodes: { gguf: boolean; minimaxH3Image: boolean; minimaxH3: boolean; minimaxMusic: boolean }
  ffmpeg: {
    available: boolean
    path?: string
    version?: string
    message: string
  }
  comfyuiDir: string | null
  canStart: boolean
}
export type SendKey = 'enter' | 'ctrl+enter'
export type RunningSendMode = 'steer' | 'queue'
export type AnswerStyleId = 'balanced' | 'concise' | 'explanatory' | 'formal' | 'custom'
export interface Settings {
  version: number
  theme: ThemeMode
  fontSize: number
  codeFontSize: number
  codeFont: CodeFontId
  reduceMotion: boolean
  permissionMode: PermissionMode
  sendKey: SendKey
  runningSendMode: RunningSendMode
  providers: ProviderConfig[]
  defaultModel: ModelRef
  lastWorkspace: string | null
  recentWorkspaces: string[]
  onboardingDone: boolean
  sidebarCollapsed: boolean
  showTokenMeter: boolean
  sidebarWidth: number
  autoCompact: boolean
  compactThreshold: number
  compactTargetRatio?: number
  collaborationMaxWorkers: number
  collaborationStuckAlerts: boolean
  canvasWidth: number
  composerHeight: number
  layoutVersion?: number
  autoTitle: boolean
  evolutionEnabled: boolean
  episodeMemoryEnabled: boolean
  webSearch: WebSearchSettings
  mediaEngine: MediaEngineSettings
  closeAction: CloseAction
  notifyOnFinish: boolean
  islandEnabled: boolean
  islandPosition: { x: number; y: number } | null
  reasoningEffort: ReasoningEffort
  answerStyle: AnswerStyleId
  answerStyleCustom: string
  hooks: HookConfig[]
  terminalShell: string
  shortcuts: ShortcutMap
  mediaProviders: CloudMediaProvider[]
  mediaDefaults: Partial<Record<CloudMediaCapability, string>>
  relayEnabled: boolean
  relayPort: number
}
export interface CustomCommandInfo {
  name: string
  description: string
  argumentHint?: string
  scope: 'project' | 'user'
  path: string
  body: string
}
export type HookEvent = 'user_prompt_submit' | 'post_tool_use' | 'run_finished'
export const HOOK_EVENTS: readonly HookEvent[] = ['user_prompt_submit', 'post_tool_use', 'run_finished']
export const MAX_HOOKS = 20
export const MAX_ENABLED_HOOKS_PER_EVENT = 5
export function isHookEvent(value: unknown): value is HookEvent {
  return typeof value === 'string' && (HOOK_EVENTS as readonly string[]).includes(value)
}
export interface HookConfig {
  id: string
  event: HookEvent
  command: string
  enabled: boolean
}
export type DataDirSource = 'arg' | 'custom' | 'portable' | 'default'
export interface AppInfo {
  version: string
  electron: string
  chrome: string
  node: string
  platform: Platform
  buildTime?: string
  buildSha?: string
  dataDir: string
  defaultDataDir: string
  customDataDir: string | null
  dataDirSource: DataDirSource
  canChangeDataDir: boolean
}
export interface Bootstrap {
  settings: Settings
  sessions: SessionMeta[]
  projects: Project[]
  app: AppInfo
  demoAvailable: boolean
  hasAnyApiKey: boolean
}
export type RunFinishReason = 'complete' | 'cancelled' | 'error' | 'max-steps'
interface RuntimeEventBase {
  seq: number
  runId: string
  sessionId: string
  at: number
}
export type RuntimeEvent =
  | (RuntimeEventBase & { type: 'run_started'; userMessage: ChatMessage; assistantMessageId: string })
  | (RuntimeEventBase & { type: 'run_finished'; reason: RunFinishReason; message?: ChatMessage; usage: Usage })
  | (RuntimeEventBase & { type: 'message_started'; messageId: string; role: ChatRole })
  | (RuntimeEventBase & { type: 'message_delta'; messageId: string; textDelta?: string; thinkingDelta?: string })
  | (RuntimeEventBase & { type: 'message_completed'; messageId: string; message: ChatMessage })
  | (RuntimeEventBase & { type: 'tool_started'; messageId: string; block: ToolUseBlock })
  | (RuntimeEventBase & {
      type: 'tool_progress'
      messageId: string
      toolUseId: string
      status?: ToolStatus
      title?: string
      note?: string
      percent?: number
      stepCount?: number
      memberTask?: MemberTaskProgress
    })
  | (RuntimeEventBase & {
      type: 'tool_finished'
      messageId: string
      toolUseId: string
      result: ToolResult
      interrupted?: boolean
      denied?: boolean
    })
  | (RuntimeEventBase & { type: 'permission_requested'; request: PermissionRequest })
  | (RuntimeEventBase & { type: 'permission_resolved'; requestId: string; decision: PermissionDecision; sandbox?: boolean })
  | (RuntimeEventBase & { type: 'question_asked'; request: AskUserRequest })
  | (RuntimeEventBase & { type: 'question_answered'; requestId: string; answer: AskUserAnswer })
  | (RuntimeEventBase & { type: 'todos_updated'; todos: TodoItem[] })
  | (RuntimeEventBase & { type: 'artifacts_updated'; artifacts: Artifact[]; artifactId?: string })
  | (RuntimeEventBase & { type: 'usage_updated'; usage: Usage })
  | (RuntimeEventBase & { type: 'session_updated'; meta: SessionMeta; title?: string })
  | (RuntimeEventBase & { type: 'research_updated'; research: ResearchState | null })
  | (RuntimeEventBase & { type: 'super_updated'; state: SuperAgentState | null })
  | (RuntimeEventBase & { type: 'collaboration_updated'; projection: CollaborationProjection })
  | (RuntimeEventBase & { type: 'messages_replaced'; messages: ChatMessage[] })
  | (RuntimeEventBase & { type: 'goal_updated'; goal: Goal | null })
  | (RuntimeEventBase & { type: 'plan_updated'; plan: SessionPlan | null; planMode: boolean })
  | (RuntimeEventBase & { type: 'queue_updated'; queue: QueuedMessage[] })
  | (RuntimeEventBase & { type: 'compaction'; phase: 'started' | 'finished'; savedTokens?: number; beforeTokens?: number; afterTokens?: number })
  | (RuntimeEventBase & { type: 'notice'; level: 'info' | 'warn' | 'success'; message: string; code?: 'max_tokens' | 'content_filter' | 'stream_resume' | 'structured_degraded'; structuredMode?: StructuredOutputMode })
  | (RuntimeEventBase & {
      type: 'episodes_captured'
      episodeIds: string[]
      scope: 'project' | 'global'
      workspace: string | null
    })
  | (RuntimeEventBase & { type: 'error'; error: ResultError })
  | (RuntimeEventBase & { type: 'demo_step'; index: number; total: number; caption: string })
export type RuntimeEventListener = (event: RuntimeEvent) => void
export type IslandStatus = 'idle' | 'running' | 'waiting' | 'done' | 'error'
export interface IslandSnapshot {
  status: IslandStatus
  sessionId: string | null
  sessionTitle: string
  detail: string
  todos: TodoItem[]
  startedAt: number | null
  updatedAt: number
  unread: boolean
  mode?: 'agent' | 'studio'
  studioProjectId?: string | null
  studioProjectTitle?: string
  studioKind?: 'short' | 'novel' | 'drama'
  studioStage?: string
  studioJobLabel?: string
  studioJobProgress?: number | null
  studioJobActive?: boolean
  studioJobs?: number
}
export interface CreateSessionInput {
  workspace?: string | null
  model?: ModelRef
  permissionMode?: PermissionMode
  mode?: SessionMode
  title?: string
  demo?: boolean
  temporary?: boolean
}
export interface SendMessageInput {
  sessionId: string
  text: string
  attachments?: Attachment[]
  model?: ModelRef
  permissionMode?: PermissionMode
  researchDepth?: ResearchDepth
  hidden?: boolean
  unattended?: boolean
}
export interface SendMessageResult {
  runId: string
  userMessage: ChatMessage
  assistantMessageId: string
}
export interface QueuedMessage {
  id: string
  sessionId: string
  text: string
  attachments?: Attachment[]
  createdAt: number
}
export interface FileSearchResult {
  path: string
  name: string
  dir: string
  score: number
}
export interface WorkspaceInfo {
  path: string
  name: string
  exists: boolean
  fileCount: number
  git: boolean
}
export interface WindowState {
  maximized: boolean
  focused: boolean
  fullscreen: boolean
}
export const RESTORE_MANIFEST_FILE = '.restore.json'
const TODO_TEXT_LIMIT = 200
export function planStepKey(text: string): string {
  return text.replace(/\s+/g, ' ').trim().slice(0, TODO_TEXT_LIMIT)
}
export function todoMatchesPlanStep(todo: TodoItem, stepText: string): boolean {
  return planStepKey(todo.text) === planStepKey(stepText)
}
export function planStepsCompleted(plan: SessionPlan, todos: TodoItem[]): boolean {
  if (plan.steps.length === 0) return false
  const completed = new Set(
    todos.filter((todo) => todo.status === 'completed').map((todo) => planStepKey(todo.text))
  )
  return plan.steps.every((step) => completed.has(planStepKey(step.text)))
}
export function todosFromPlan(plan: SessionPlan): TodoItem[] {
  return plan.steps.map((step) => ({ id: `todo_${step.id}`, text: step.text, status: 'pending' as const }))
}
export function messagePlainText(message: ChatMessage): string {
  return message.content
    .map((block) => {
      if (block.type === 'text') return block.text
      if (block.type === 'error') return block.message
      return ''
    })
    .filter(Boolean)
    .join('\n\n')
    .trim()
}
export function positionCompactionNotices(messages: ChatMessage[]): ChatMessage[] {
  const isMarker = (message: ChatMessage): boolean =>
    message.role === 'system' && (message.preservedMessageIds?.length ?? 0) > 0
  if (!messages.some(isMarker)) return messages
  const firstMarker = messages.findIndex(isMarker)
  if (firstMarker > 0) return messages
  const ordered: ChatMessage[] = []
  for (let index = 0; index < messages.length; index += 1) {
    const message = messages[index]!
    const preservedIds = isMarker(message) ? message.preservedMessageIds : undefined
    if (preservedIds?.length) {
      const preserved = new Set(preservedIds)
      const run: ChatMessage[] = []
      let next = index + 1
      while (next < messages.length && preserved.has(messages[next]!.id)) {
        run.push(messages[next]!)
        next += 1
      }
      if (run.length > 0) {
        ordered.push(...run, message)
        index = next - 1
        continue
      }
    }
    ordered.push(message)
  }
  return ordered
}
export function userMessageDisplayText(message: ChatMessage): string {
  if (typeof message.displayText === 'string') return message.displayText.trim()
  const text = messagePlainText(message)
  const marker = text.indexOf('\n\n[附件] ')
  return (marker >= 0 ? text.slice(0, marker) : text).trim()
}
export function replaceUserMessageText(message: ChatMessage, text: string): ChatMessage {
  const value = text.trim()
  const display = userMessageDisplayText(message)
  const previous = typeof message.displayText !== 'string' && display.startsWith('[附件] ') ? '' : display
  let replaced = false
  const content = message.content.map((block) => {
    if (block.type !== 'text' || replaced) return block
    replaced = true
    if (previous && block.text.startsWith(previous)) {
      return { ...block, text: `${value}${block.text.slice(previous.length)}` }
    }
    const attachmentAt = block.text.indexOf('[附件] ')
    if (attachmentAt >= 0) {
      return { ...block, text: `${value}\n\n${block.text.slice(attachmentAt)}` }
    }
    return { ...block, text: value }
  })
  if (!replaced) content.push({ type: 'text', text: value })
  return { ...message, content, displayText: value }
}
export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B'
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(bytes < 10 * 1024 ? 1 : 0)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}
export function estimateUsageCost(usage: Pick<Usage, 'inputTokens' | 'outputTokens' | 'cacheReadTokens'>, pricing: ModelPricing | undefined): number | undefined {
  if (!pricing) return undefined
  const cached = Math.min(usage.inputTokens, usage.cacheReadTokens ?? 0)
  const freshInput = Math.max(0, usage.inputTokens - cached)
  const inputCost = (freshInput / 1_000_000) * pricing.inputPerMTok
  const cachedCost = (cached / 1_000_000) * (pricing.cacheReadPerMTok ?? pricing.inputPerMTok)
  const outputCost = (usage.outputTokens / 1_000_000) * pricing.outputPerMTok
  return Math.round((inputCost + cachedCost + outputCost) * 1_000_000) / 1_000_000
}
export function formatUsd(value: number | undefined): string {
  if (typeof value !== 'number' || !Number.isFinite(value)) return '—'
  if (value === 0) return '$0'
  if (value < 0.01) return `$${value.toFixed(4)}`
  return `$${value.toFixed(2)}`
}
const WEEKDAY_MS = 86_400_000
export const MONTH_LABEL_MIN_GAP = 3
export function parseDay(key: string): Date {
  const [year, month, day] = key.split('-').map(Number)
  return new Date(year, (month ?? 1) - 1, day ?? 1)
}
export function dayKey(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}
export function addDays(date: Date, days: number): Date {
  const next = new Date(date)
  next.setDate(next.getDate() + days)
  return next
}
export function diffDays(from: Date, to: Date): number {
  return Math.round((to.getTime() - from.getTime()) / WEEKDAY_MS)
}
export function monthLabel(date: Date): string {
  return `${date.getMonth() + 1}月`
}
export function dayLabel(date: Date): string {
  return `${date.getMonth() + 1}月${date.getDate()}日`
}
export function startOfWeek(date: Date): Date {
  return addDays(date, -((date.getDay() + 6) % 7))
}
export interface MonthLabel {
  column: number
  label: string
}
export function buildMonthLabels(rangeStart: Date, end: Date): MonthLabel[] {
  const gridStart = startOfWeek(rangeStart)
  const columns = Math.ceil((diffDays(gridStart, end) + 1) / 7)
  const boundaries: MonthLabel[] = []
  let monthStart = new Date(rangeStart.getFullYear(), rangeStart.getMonth() + 1, 1)
  while (monthStart.getTime() <= end.getTime()) {
    const column = Math.floor(diffDays(gridStart, monthStart) / 7)
    if (column >= 0 && column < columns) boundaries.push({ column, label: monthLabel(monthStart) })
    monthStart = new Date(monthStart.getFullYear(), monthStart.getMonth() + 1, 1)
  }
  const labels: MonthLabel[] = []
  const nextMonthStart = new Date(rangeStart.getFullYear(), rangeStart.getMonth() + 1, 1)
  if (diffDays(rangeStart, nextMonthStart) >= MONTH_LABEL_MIN_GAP * 7) {
    labels.push({ column: 0, label: monthLabel(rangeStart) })
  }
  for (const boundary of boundaries) {
    const previous = labels[labels.length - 1]
    if (previous && boundary.column - previous.column < MONTH_LABEL_MIN_GAP) continue
    labels.push(boundary)
  }
  return labels
}
export const LARGE_DIFF_CHARS = 20_000
export const DIFF_DISPLAY_LIMIT = 60_000
export interface DiffChange {
  value: string
  added?: boolean
  removed?: boolean
  count?: number
}
export interface DiffParagraphChange {
  value: string[]
  added?: boolean
  removed?: boolean
  count?: number
}
export interface CandidateDiffResult {
  parts: DiffChange[]
  paragraphs: DiffParagraphChange[]
  truncated: boolean
  degraded: boolean
}
export function candidateDiff(original: string, next: string, mode: 'chars' | 'paragraphs'): CandidateDiffResult {
  const truncated = original.length > DIFF_DISPLAY_LIMIT || next.length > DIFF_DISPLAY_LIMIT
  const left = original.slice(0, DIFF_DISPLAY_LIMIT)
  const right = next.slice(0, DIFF_DISPLAY_LIMIT)
  const large = original.length > LARGE_DIFF_CHARS || next.length > LARGE_DIFF_CHARS
  const leftParagraphs = left.split(/\n{2,}/).map((item) => item.trim()).filter(Boolean)
  const rightParagraphs = right.split(/\n{2,}/).map((item) => item.trim()).filter(Boolean)
  const paragraphs = diffArrays(leftParagraphs, rightParagraphs) as unknown as DiffParagraphChange[]
  const degraded = large && mode === 'chars'
  const parts = mode === 'chars' && !large ? diffChars(left, right) as DiffChange[] : []
  return { parts, paragraphs, truncated, degraded }
}
export const MORROW_SCROLLBAR_RULES = `
* { scrollbar-width: thin !important; scrollbar-color: #8a6f42 transparent !important; }
*::-webkit-scrollbar { width: 8px !important; height: 8px !important; background: transparent !important; }
*::-webkit-scrollbar-track { background: transparent !important; border: 0 !important; }
*::-webkit-scrollbar-thumb {
  min-height: 36px; border: 1px solid transparent !important; border-radius: 999px !important;
  background: #8a6f42 !important; background-clip: content-box !important;
}
*::-webkit-scrollbar-thumb:hover {
  background: #b18f58 !important; background-clip: content-box !important;
}
*::-webkit-scrollbar-thumb:active {
  background: #e4ce9e !important; background-clip: content-box !important;
}
*::-webkit-scrollbar-corner { background: transparent !important; }
*::-webkit-scrollbar-button { display: none !important; width: 0 !important; height: 0 !important; }
`
export const MORROW_SCROLLBAR_CSS = `<style data-morrow-scrollbar>${MORROW_SCROLLBAR_RULES}</style>`
export function withMorrowScrollbar(html: string): string {
  if (!html || html.includes('data-morrow-scrollbar')) return html
  if (/<\/head>/i.test(html)) return html.replace(/<\/head>/i, `${MORROW_SCROLLBAR_CSS}</head>`)
  if (/<body[^>]*>/i.test(html)) return html.replace(/<body[^>]*>/i, `$&${MORROW_SCROLLBAR_CSS}`)
  return `${MORROW_SCROLLBAR_CSS}${html}`
}
export interface ParsedFilePath {
  display: string
  path: string
  line?: string
}
export const FILE_PATH_EXTENSIONS = new Set([
  'md', 'markdown', 'txt', 'html', 'htm', 'css', 'scss', 'less', 'js', 'jsx', 'ts', 'tsx', 'mjs', 'cjs',
  'json', 'jsonl', 'yaml', 'yml', 'toml', 'ini', 'conf', 'xml', 'svg', 'py', 'rb', 'go', 'rs', 'java', 'c',
  'h', 'cpp', 'hpp', 'cs', 'php', 'sh', 'bash', 'zsh', 'ps1', 'bat', 'cmd', 'sql', 'csv', 'tsv', 'log',
  'pdf', 'docx', 'xlsx', 'pptx', 'zip', '7z', 'rar', 'tar', 'gz', 'exe', 'msi', 'dll', 'png', 'jpg', 'jpeg',
  'gif', 'webp', 'bmp', 'ico', 'mp3', 'wav', 'mp4', 'mov', 'webm', 'woff', 'woff2', 'ttf', 'db', 'sqlite'
])
const BINARY_EXTENSIONS = new Set([
  'pdf', 'docx', 'xlsx', 'pptx', 'zip', '7z', 'rar', 'tar', 'gz', 'exe', 'msi', 'dll', 'png', 'jpg', 'jpeg',
  'gif', 'webp', 'bmp', 'ico', 'mp3', 'wav', 'mp4', 'mov', 'webm', 'woff', 'woff2', 'ttf', 'db', 'sqlite'
])
const WINDOWS_ABSOLUTE = /^[A-Za-z]:[\\/]/
const UNC = /^\\\\/
const INVALID_PATH_CHARS = /[<>"|?*\u0000-\u001f=;(){}'`]/
export function isAbsoluteFilePath(path: string): boolean {
  return WINDOWS_ABSOLUTE.test(path) || UNC.test(path) || path.startsWith('/')
}
function extensionOf(path: string): string {
  const base = path.split(/[\\/]/).pop() ?? ''
  return /\.([A-Za-z][A-Za-z0-9]{0,11})$/.exec(base)?.[1]?.toLowerCase() ?? ''
}
export function parseFilePath(raw: string, options: { allowBare?: boolean } = {}): ParsedFilePath | null {
  const display = raw.trim()
  if (!display || display.length > 500 || /[\r\n]/.test(display)) return null
  if (/^(?:https?|mailto|data|blob|morrow-file|file):/i.test(display)) return null
  if (display.includes('://') || display.startsWith('--') || display.startsWith('-')) return null
  const lineMatch = /^(.*?):(\d+)(?::\d+)?$/.exec(display)
  const path = (lineMatch?.[1] ?? display).trim()
  if (!path || path.length > 400) return null
  if (INVALID_PATH_CHARS.test(path)) return null
  if (!WINDOWS_ABSOLUTE.test(path) && path.includes(':')) return null
  const absolute = isAbsoluteFilePath(path)
  const hasSeparator = /[\\/]/.test(path)
  const ext = extensionOf(path)
  if (!ext) return null
  if (!absolute && !hasSeparator) {
    if (!options.allowBare || !FILE_PATH_EXTENSIONS.has(ext)) return null
  }
  return {
    display,
    path,
    ...(lineMatch?.[2] ? { line: lineMatch[2] } : {})
  }
}
export function isTextFilePath(path: string): boolean {
  return !BINARY_EXTENSIONS.has(extensionOf(path))
}
export interface DecodedText {
  text: string
  encoding: 'utf-8' | 'utf-16le' | 'utf-16be' | 'gb18030'
}
const ALLOWED_CONTROLS = new Set([8, 9, 10, 12, 13])
export function looksBinaryText(text: string): boolean {
  if (!text) return false
  const sample = text.slice(0, 8192)
  let controls = 0
  for (let index = 0; index < sample.length; index += 1) {
    const code = sample.charCodeAt(index)
    if (code === 0) return true
    if (code < 32 && !ALLOWED_CONTROLS.has(code)) controls += 1
  }
  return controls / sample.length > 0.02
}
function decode(bytes: Uint8Array, encoding: string, fatal = false): string | null {
  try {
    return new TextDecoder(encoding, { fatal }).decode(bytes)
  } catch {
    return null
  }
}
export function decodeTextBytes(bytes: Uint8Array): DecodedText | null {
  if (bytes.length === 0) return { text: '', encoding: 'utf-8' }
  if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    const text = decode(bytes.subarray(3), 'utf-8')
    return text === null || looksBinaryText(text) ? null : { text, encoding: 'utf-8' }
  }
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
    const text = decode(bytes.subarray(2), 'utf-16le')
    return text === null ? null : { text, encoding: 'utf-16le' }
  }
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    const text = decode(bytes.subarray(2), 'utf-16be')
    return text === null ? null : { text, encoding: 'utf-16be' }
  }
  const utf8 = decode(bytes, 'utf-8', true)
  if (utf8 !== null && !looksBinaryText(utf8)) return { text: utf8, encoding: 'utf-8' }
  const gb = decode(bytes, 'gb18030')
  if (gb !== null && !gb.includes('\uFFFD') && !looksBinaryText(gb)) {
    return { text: gb, encoding: 'gb18030' }
  }
  return null
}
export interface AnswerStyleOption {
  id: AnswerStyleId
  label: string
  summary: string
  prompt: string
}
export const ANSWER_STYLE_MAX_CUSTOM = 1200
export const ANSWER_STYLES: AnswerStyleOption[] = [
  {
    id: 'balanced',
    label: '平衡',
    summary: '清晰自然，先结论，再给必要的解释。',
    prompt:
      '先给结论，再给必要的解释或下一步；默认使用短段落或少量要点，不写套话，不重复用户的问题。'
  },
  {
    id: 'concise',
    label: '简洁',
    summary: '尽量短：先答案，只留关键理由与下一步。',
    prompt:
      '优先用最短的可执行回答：先直接回答，通常 1–3 句或不超过 5 个要点；省去客套、背景、重复和展开举例。不要省略关键风险、失败原因或需要用户确认的事项。'
  },
  {
    id: 'explanatory',
    label: '讲解',
    summary: '解释原因、步骤和原理，必要时举例。',
    prompt:
      '先给结论，再解释为什么这样做：补充关键原理、步骤依据和一个必要例子，帮助用户理解；不要堆砌术语或无关背景。'
  },
  {
    id: 'formal',
    label: '正式',
    summary: '专业书面语，适合报告、邮件和对外沟通。',
    prompt:
      '使用专业、客观、完整的书面语，适合直接放进报告、邮件或对外沟通；避免口语、感叹号、网络用语和过度亲昵的表达，但仍保持清楚易懂。'
  },
  {
    id: 'custom',
    label: '自定义',
    summary: '按你写下的偏好回答。',
    prompt: ''
  }
]
const STYLE_IDS = new Set<AnswerStyleId>(ANSWER_STYLES.map((style) => style.id))
export function isAnswerStyleId(value: unknown): value is AnswerStyleId {
  return typeof value === 'string' && STYLE_IDS.has(value as AnswerStyleId)
}
export function normalizeAnswerStyle(value: unknown): AnswerStyleId {
  return isAnswerStyleId(value) ? value : 'balanced'
}
export function normalizeAnswerStyleCustom(value: unknown): string {
  if (typeof value !== 'string') return ''
  return value.replace(/\r\n?/g, '\n').trim().slice(0, ANSWER_STYLE_MAX_CUSTOM)
}
export function buildAnswerStyleSection(style: AnswerStyleId, custom?: string): string {
  const normalized = normalizeAnswerStyle(style)
  const selection = ANSWER_STYLES.find((item) => item.id === normalized) ?? ANSWER_STYLES[0]
  const customText = normalizeAnswerStyleCustom(custom)
  const guidance =
    normalized === 'custom'
      ? customText ||
        '用户还没有写下自定义偏好。按「平衡」风格回答：先给结论，再给必要的解释或下一步。'
      : selection.prompt
  return [
    '## 回答风格（全局偏好）',
    '以下偏好只影响你对用户可见答复的措辞与结构，不改变工具使用、权限、安全边界、引用与核验要求，也不改变任务明确要求的交付格式；两者冲突时，以任务与安全要求为准。',
    `当前风格：${selection.label}。`,
    guidance
  ].join('\n')
}
const STATUSES: MemberProgressStatus[] = ['queued', 'running', 'completed', 'failed', 'cancelled', 'exhausted']
function statusOf(value: unknown): MemberProgressStatus {
  return typeof value === 'string' && (STATUSES as string[]).includes(value) ? (value as MemberProgressStatus) : 'failed'
}
export function mergeMemberTask(
  tasks: MemberTaskProgress[] | undefined,
  incoming: MemberTaskProgress
): MemberTaskProgress[] {
  const next = tasks ? tasks.map((task) => ({ ...task })) : []
  const index = next.findIndex((task) => task.index === incoming.index)
  if (index >= 0) next[index] = { ...next[index], ...incoming }
  else next.push({ ...incoming })
  return next.sort((a, b) => a.index - b.index)
}
export function memberTasksFromMeta(meta: unknown): MemberTaskProgress[] {  if (!meta || typeof meta !== 'object') return []
  const raw = (meta as Record<string, unknown>).tasks
  if (!Array.isArray(raw)) return []
  return raw.flatMap((entry, position) => {
    if (!entry || typeof entry !== 'object') return []
    const item = entry as Record<string, unknown>
    const title = typeof item.title === 'string' ? item.title : `子任务 ${position + 1}`
    return [
      {
        index: typeof item.index === 'number' ? item.index : position,
        title,
        agent: typeof item.agent === 'string' ? item.agent : typeof item.role === 'string' ? item.role : 'general',
        ...(typeof item.agentTitle === 'string' && item.agentTitle
          ? { agentTitle: item.agentTitle }
          : typeof item.role === 'string' && item.role
            ? { agentTitle: item.role }
            : {}),
        status: statusOf(item.status),
        ...(typeof item.steps === 'number' ? { stepCount: item.steps } : {}),
        ...(typeof item.summary === 'string' && item.summary ? { summary: item.summary } : {}),
        ...(typeof item.error === 'string' && item.error ? { error: item.error } : {}),
        ...(Array.isArray(item.operations) ? { operations: item.operations.flatMap((entry) => {
          if (!entry || typeof entry !== 'object') return []
          const op = entry as Record<string, unknown>
          if (typeof op.name !== 'string' || typeof op.title !== 'string') return []
          const status = typeof op.status === 'string' ? op.status : 'success'
          return [{
            id: typeof op.id === 'string' ? op.id : `${position}-${op.name}`,
            name: op.name,
            title: op.title,
            status: status as MemberOperation['status'],
            ...(typeof op.input === 'string' ? { input: op.input.slice(0, 240) } : {}),
            ...(typeof op.output === 'string' ? { output: op.output.slice(0, 360) } : {}),
            ...(typeof op.error === 'string' ? { error: op.error.slice(0, 360) } : {}),
            ...(typeof op.startedAt === 'number' ? { startedAt: op.startedAt } : {}),
            ...(typeof op.finishedAt === 'number' ? { finishedAt: op.finishedAt } : {})
          }]
        }) } : {})
      }
    ]
  })
}
export function superProgressOf(state: SuperAgentState | null | undefined): SessionMeta['superProgress'] {
  if (!state) return undefined
  const tasks = state.tasks.filter((task) => task.planRemoved !== true)
  return {
    total: tasks.length,
    running: tasks.filter((task) => task.status === 'running').length,
    completed: tasks.filter(
      (task) =>
        task.status === 'completed' &&
        !task.needsRetest &&
        (!task.verify || task.verification?.status === 'passed')
    ).length,
    failed: tasks.filter((task) => task.status === 'failed' || task.status === 'stalled' || task.status === 'blocked').length,
    ...(tasks.some((task) => task.needsRetest) ? { retest: tasks.filter((task) => task.needsRetest).length } : {})
  }
}
const PIPE = '[|｜]{1,2}'
const DSML_MARK = `<${PIPE}\\s*DSML\\s*${PIPE}`
export interface TextToolCall {
  name: string
  input: Record<string, unknown>
}
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
function attr(attributes: string, name: string): string | null {
  const match = new RegExp(`(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i').exec(attributes)
  if (!match) return null
  return match[1] ?? match[2] ?? match[3] ?? null
}
function decodeValue(raw: string, stringAttr: string | null): unknown {
  if (stringAttr === 'true') return raw
  const trimmed = raw.trim()
  if (trimmed === '') return ''
  if (stringAttr === 'false') {
    try {
      return JSON.parse(trimmed)
    } catch {
      return raw
    }
  }
  if (/^(?:[{[0-9-]|true$|false$|null$)/.test(trimmed)) {
    try {
      return JSON.parse(trimmed)
    } catch {
      return raw
    }
  }
  return raw
}
function coerceInput(raw: unknown): Record<string, unknown> {
  if (isRecord(raw)) return raw
  if (Array.isArray(raw)) return { value: raw }
  if (typeof raw === 'string') {
    const trimmed = raw.trim()
    if (!trimmed) return {}
    try {
      const parsed = JSON.parse(trimmed)
      if (isRecord(parsed)) return parsed
      return { value: parsed }
    } catch {
      return {}
    }
  }
  return {}
}
function normalizeCall(value: unknown): TextToolCall | null {
  if (!isRecord(value)) return null
  const fn = isRecord(value.function) ? value.function : isRecord(value.tool) ? value.tool : value
  const name =
    (typeof fn.name === 'string' && fn.name.trim()) ||
    (typeof value.name === 'string' && value.name.trim()) ||
    (typeof value.tool_name === 'string' && value.tool_name.trim()) ||
    (typeof value.function_name === 'string' && value.function_name.trim()) ||
    (typeof value.tool === 'string' && value.tool.trim()) ||
    ''
  if (!name) return null
  const args =
    fn.arguments ?? fn.parameters ?? fn.input ?? value.arguments ?? value.parameters ?? value.input ?? value.args ?? {}
  return { name, input: coerceInput(args) }
}
function collectCalls(value: unknown): TextToolCall[] {
  if (Array.isArray(value)) {
    return value.flatMap((item) => collectCalls(item))
  }
  if (isRecord(value) && Array.isArray(value.tool_calls)) {
    return value.tool_calls.flatMap((item) => collectCalls(item))
  }
  const call = normalizeCall(value)
  return call ? [call] : []
}
function jsonSpans(text: string): Array<{ start: number; end: number }> {
  const spans: Array<{ start: number; end: number }> = []
  let index = 0
  while (index < text.length) {
    const char = text[index]
    if (char !== '{' && char !== '[') {
      index += 1
      continue
    }
    let depth = 0
    let inString = false
    let escaped = false
    let end = -1
    for (let cursor = index; cursor < text.length; cursor += 1) {
      const current = text[cursor]
      if (inString) {
        if (escaped) escaped = false
        else if (current === '\\') escaped = true
        else if (current === '"') inString = false
        continue
      }
      if (current === '"') {
        inString = true
        continue
      }
      if (current === '{' || current === '[') depth += 1
      else if (current === '}' || current === ']') {
        depth -= 1
        if (depth === 0) {
          end = cursor + 1
          break
        }
      }
    }
    if (end > index) {
      spans.push({ start: index, end })
      index = end
    } else {
      index += 1
    }
  }
  return spans
}
function parseJsonCalls(text: string): TextToolCall[] {
  const calls: TextToolCall[] = []
  for (const span of jsonSpans(text)) {
    const raw = text.slice(span.start, span.end)
    try {
      calls.push(...collectCalls(JSON.parse(raw)))
    } catch {
    }
  }
  return calls
}
function normalizeDsmlTags(text: string): string {
  return text
    .replace(new RegExp(`</${PIPE}\\s*DSML\\s*${PIPE}\\s*`, 'gi'), '</')
    .replace(new RegExp(`<${PIPE}\\s*DSML\\s*${PIPE}\\s*`, 'gi'), '<')
}
function parseXmlParameters(body: string): Record<string, unknown> {
  const input: Record<string, unknown> = {}
  const normalized = normalizeDsmlTags(body)
  const named = new RegExp(
    `<parameter\\b([^>]*)>([\\s\\S]*?)</parameter>`,
    'gi'
  )
  for (const match of normalized.matchAll(named)) {
    const attributes = match[1] ?? ''
    const name = attr(attributes, 'name')
    if (!name) continue
    input[name] = decodeValue(match[2] ?? '', attr(attributes, 'string'))
  }
  for (const match of normalized.matchAll(/<parameter=([A-Za-z_][\w.-]*)\s*>([\s\S]*?)<\/parameter>/gi)) {
    const name = match[1]
    if (name) input[name] = decodeValue(match[2] ?? '', null)
  }
  for (const match of normalized.matchAll(/<arg_key>([\s\S]*?)<\/arg_key>\s*<arg_value>([\s\S]*?)<\/arg_value>/gi)) {
    const name = (match[1] ?? '').trim()
    if (name) input[name] = decodeValue(match[2] ?? '', null)
  }
  return input
}
function parseInvokeBlocks(body: string): TextToolCall[] {
  const calls: TextToolCall[] = []
  for (const match of body.matchAll(/<invoke\b([^>]*)>([\s\S]*?)<\/invoke>/gi)) {
    const name = attr(match[1] ?? '', 'name')
    if (!name) continue
    let input = parseXmlParameters(match[2] ?? '')
    if (Object.keys(input).length === 0) {
      const json = parseJsonCalls(match[2] ?? '')
      if (json.length === 1) input = json[0].input
    }
    calls.push({ name, input })
  }
  return calls
}
function looksLikeToolName(value: string): boolean {
  const trimmed = value.trim()
  return /^[A-Za-z_][A-Za-z0-9_.-]{0,99}$/.test(trimmed)
}
function parseToolCallBody(body: string): TextToolCall[] {
  const trimmed = body.trim()
  if (!trimmed) return []
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    const json = parseJsonCalls(trimmed)
    if (json.length > 0) return json
  }
  const invokes = parseInvokeBlocks(trimmed)
  if (invokes.length > 0) return invokes
  for (const match of trimmed.matchAll(/<function(?:=|\s+name=)["']?([A-Za-z_][\w.-]*)["']?\s*>([\s\S]*?)<\/function>/gi)) {
    const name = match[1]
    if (!name) continue
    return [{ name, input: parseXmlParameters(match[2] ?? '') }]
  }
  if (/<arg_key>/i.test(trimmed)) {
    const firstTag = trimmed.search(/<arg_key>/i)
    const name = trimmed.slice(0, firstTag).replace(/<[^>]+>/g, ' ').trim().split(/\s+/)[0] ?? ''
    if (looksLikeToolName(name)) return [{ name, input: parseXmlParameters(trimmed) }]
  }
  const firstLine = trimmed.split(/\r?\n/, 1)[0]?.trim() ?? ''
  if (looksLikeToolName(firstLine)) {
    const rest = trimmed.slice(firstLine.length).trim()
    const json = rest ? parseJsonCalls(rest) : []
    if (json.length === 1) return [{ name: firstLine, input: json[0].input }]
    return [{ name: firstLine, input: parseXmlParameters(trimmed) }]
  }
  return []
}
function parseTagBlocks(text: string, tag: 'tool_call' | 'tool_calls' | 'function_call'): TextToolCall[] {
  const calls: TextToolCall[] = []
  const matcher = new RegExp(`<${tag}\\b[^>]*>([\\s\\S]*?)</${tag}>`, 'gi')
  for (const match of text.matchAll(matcher)) {
    const body = match[1] ?? ''
    if (tag === 'function_call') {
      const json = parseJsonCalls(body)
      if (json.length > 0) calls.push(...json)
      else calls.push(...parseToolCallBody(body))
      continue
    }
    if (tag === 'tool_calls' && /<tool_call\b/i.test(body)) {
      calls.push(...parseTagBlocks(body, 'tool_call'))
      continue
    }
    calls.push(...parseToolCallBody(body))
  }
  return calls
}
function parseKimi(text: string): TextToolCall[] {
  if (!text.includes('tool_call_begin')) return []
  const calls: TextToolCall[] = []
  const matcher = /<\|tool_call_begin\|>\s*([\s\S]*?)<\|tool_call_argument_begin\|>([\s\S]*?)<\|tool_call_end\|>/gi
  for (const match of text.matchAll(matcher)) {
    const header = (match[1] ?? '').trim().split(/\r?\n/)[0] ?? ''
    let name = header.replace(/^(?:functions?|tools?)\./i, '').replace(/:\d+$/, '').trim()
    if (!looksLikeToolName(name) || /^call_[A-Za-z0-9]+$/i.test(name)) name = ''
    let input: Record<string, unknown> = {}
    let embedded: TextToolCall | null = null
    try {
      const parsed = JSON.parse((match[2] ?? '').trim())
      embedded = normalizeCall(parsed)
      input = coerceInput(parsed)
    } catch {
    }
    if (name) {
      calls.push({ name, input: embedded ? embedded.input : input })
    } else if (embedded) {
      calls.push(embedded)
    } else if (input && typeof input.name === 'string') {
      calls.push({ name: input.name, input })
    }
  }
  return calls
}
function parseSpecialToolTags(text: string): TextToolCall[] {
  const calls: TextToolCall[] = []
  for (const match of text.matchAll(/<\|tool_call\|>([\s\S]*?)(?:<\|tool_call_end\|>|<\|<\/tool_call\|>)/gi)) {
    calls.push(...parseToolCallBody(match[1] ?? ''))
  }
  return calls
}
function parsePythonic(text: string): TextToolCall[] {
  const trimmed = text.trim().replace(/^\[/, '').replace(/\]$/, '')
  const match = /^([A-Za-z_][\w.]*)\s*\(([\s\S]*)\)$/.exec(trimmed)
  if (!match) return []
  const name = match[1]
  const input: Record<string, unknown> = {}
  const args = match[2] ?? ''
  for (const part of args.split(/,\s*(?=[A-Za-z_][\w]*\s*=)/)) {
    const pair = /^([A-Za-z_][\w]*)\s*=\s*([\s\S]+)$/.exec(part.trim())
    if (!pair) continue
    let value = pair[2].trim()
    if ((value.startsWith("'") && value.endsWith("'")) || (value.startsWith('"') && value.endsWith('"'))) {
      value = value.slice(1, -1)
    }
    input[pair[1]] = decodeValue(value, null)
  }
  return [{ name, input }]
}
function parsePrefixPayloads(text: string): TextToolCall[] {
  const calls: TextToolCall[] = []
  const mistral = /\[TOOL_CALLS\]/gi
  for (const match of text.matchAll(mistral)) {
    const rest = text.slice((match.index ?? 0) + match[0].length)
    const json = parseJsonCalls(rest)
    calls.push(...(json.length > 0 ? json : parsePythonic(rest)))
    break
  }
  const pythonTag = /<\|python_tag\|>/gi
  for (const match of text.matchAll(pythonTag)) {
    const rest = text.slice((match.index ?? 0) + match[0].length)
    const json = parseJsonCalls(rest)
    calls.push(...(json.length > 0 ? json : parsePythonic(rest)))
    break
  }
  return calls
}
function parseDsml(text: string): TextToolCall[] {
  if (!text.includes('DSML')) return []
  const calls: TextToolCall[] = []
  const invoke = new RegExp(`${DSML_MARK}\\s*invoke\\b([^>]*)>([\\s\\S]*?)</${PIPE}\\s*DSML\\s*${PIPE}\\s*invoke\\s*>`, 'gi')
  for (const match of text.matchAll(invoke)) {
    const name = attr(match[1] ?? '', 'name')
    if (!name) continue
    let input = parseXmlParameters(match[2] ?? '')
    if (Object.keys(input).length === 0) {
      const json = parseJsonCalls(match[2] ?? '')
      if (json.length === 1) input = json[0].input
    }
    calls.push({ name, input })
  }
  if (calls.length === 0) {
    const callsBlock = new RegExp(`${DSML_MARK}\\s*(?:calls|tool_calls)\\s*>([\\s\\S]*?)</${PIPE}\\s*DSML\\s*${PIPE}\\s*(?:calls|tool_calls)\\s*>`, 'i').exec(text)
    if (callsBlock) calls.push(...parseJsonCalls(callsBlock[1] ?? ''))
  }
  return calls
}
function dedupeCalls(calls: TextToolCall[]): TextToolCall[] {
  const seen = new Set<string>()
  const output: TextToolCall[] = []
  for (const call of calls) {
    const key = `${call.name}\u0000${JSON.stringify(call.input)}`
    if (seen.has(key)) continue
    seen.add(key)
    output.push(call)
  }
  return output
}
export function parseTextToolCalls(text: string): TextToolCall[] {
  if (!text) return []
  const calls: TextToolCall[] = []
  calls.push(...parseDsml(text))
  calls.push(...parseTagBlocks(text, 'tool_call'))
  calls.push(...parseTagBlocks(text, 'tool_calls'))
  calls.push(...parseTagBlocks(text, 'function_call'))
  calls.push(...parseInvokeBlocks(text))
  calls.push(...parseKimi(text))
  calls.push(...parseSpecialToolTags(text))
  calls.push(...parsePrefixPayloads(text))
  for (const match of text.matchAll(/```(?:tool_calls?|function_call)\s*\n?([\s\S]*?)```/gi)) {
    calls.push(...parseJsonCalls(match[1] ?? ''))
  }
  return dedupeCalls(calls)
}
export function stripToolProtocol(text: string): string {
  if (!text) return text
  if (!/DSML|tool_call|tool_calls|function_call|python_tag|TOOL_CALLS|minimax|invoke|arg_key/i.test(text)) return text
  const parts = text.split(/(```[\s\S]*?(?:```|$))/g)
  return parts.map((part) => (part.startsWith('```') ? part : stripPlainProtocol(part))).join('').trimEnd()
}
function stripPlainProtocol(text: string): string {
  let output = text
  const patterns: RegExp[] = [
    new RegExp(`${DSML_MARK}\\s*(?:calls|tool_calls)\\s*>[\\s\\S]*?</${PIPE}\\s*DSML\\s*${PIPE}\\s*(?:calls|tool_calls)\\s*>`, 'gi'),
    new RegExp(`${DSML_MARK}\\s*invoke\\b[^>]*>[\\s\\S]*?</${PIPE}\\s*DSML\\s*${PIPE}\\s*invoke\\s*>`, 'gi'),
    /<minimax:tool_call\b[^>]*>[\s\S]*?<\/minimax:tool_call>/gi,
    /<tool_calls?\b[^>]*>[\s\S]*?<\/tool_calls?>/gi,
    /<function_call\b[^>]*>[\s\S]*?<\/function_call>/gi,
    /<invoke\b[^>]*>[\s\S]*?<\/invoke>/gi,
    /<\|tool_calls_section_begin\|>[\s\S]*?<\|tool_calls_section_end\|>/gi,
    /<\|tool_call_begin\|>[\s\S]*?<\|tool_call_end\|>/gi,
    /<\|tool_call\|>[\s\S]*?(?:<\|tool_call_end\|>|<\|<\/tool_call\|>)/gi,
    /```(?:tool_calls?|function_call)\s*[\s\S]*?```/gi
  ]
  for (const pattern of patterns) output = output.replace(pattern, '')
  output = output.replace(/\[TOOL_CALLS\]\s*([\s\S]*)$/i, (_all, rest: string) => {
    const spans = jsonSpans(rest)
    return spans.length > 0 ? rest.slice(spans[spans.length - 1].end) : ''
  })
  output = output.replace(/<\|python_tag\|>\s*([\s\S]*)$/i, (_all, rest: string) => {
    const spans = jsonSpans(rest)
    return spans.length > 0 ? rest.slice(spans[spans.length - 1].end) : ''
  })
  const open = /(?:<\|tool_call_begin\|>|<\|tool_calls_section_begin\|>|<\|tool_call\|>|\[TOOL_CALLS\]|<\|python_tag\|>|<tool_call\b[^>]*>|<tool_calls\b[^>]*>|<minimax:tool_call\b[^>]*>|<function_call\b[^>]*>|<invoke\b[^>]*>)/i.exec(output)
  if (open) output = output.slice(0, open.index)
  const dsmlOpen = new RegExp(`${DSML_MARK}\\s*[^>]*>`, 'i').exec(output)
  if (dsmlOpen) output = output.slice(0, dsmlOpen.index)
  output = output.replace(/<\|[^>|]*(?:tool_call|tool_calls_section|python_tag)[^>|]*\|>/gi, '')
  output = output.replace(/<\/?(?:tool_calls?|function_calls?|invoke|parameter|minimax:tool_call)\b[^>]*>/gi, '')
  return output.replace(/\n{3,}/g, '\n\n')
}
interface StartMatch {
  index: number
  length: number
  kind: string
  end: RegExp | null
  holdRest: boolean
}
function findStart(buffer: string): StartMatch | null {
  const candidates: StartMatch[] = []
  const push = (regex: RegExp, kind: string, end: RegExp | null, holdRest = false): void => {
    const match = regex.exec(buffer)
    if (match) candidates.push({ index: match.index, length: match[0].length, kind, end, holdRest })
  }
  push(/<\|tool_calls_section_begin\|>/i, 'kimi-section', /<\|tool_calls_section_end\|>/i)
  push(/<\|tool_call_begin\|>/i, 'kimi-call', /<\|tool_call_end\|>/i)
  push(new RegExp(`${DSML_MARK}\\s*(?:calls|tool_calls)\\s*>`, 'i'), 'dsml-calls', new RegExp(`</${PIPE}\\s*DSML\\s*${PIPE}\\s*(?:calls|tool_calls)\\s*>`, 'i'))
  push(new RegExp(`${DSML_MARK}\\s*invoke\\b[^>]*>`, 'i'), 'dsml-invoke', new RegExp(`</${PIPE}\\s*DSML\\s*${PIPE}\\s*invoke\\s*>`, 'i'))
  push(/<minimax:tool_call\b[^>]*>/i, 'minimax', /<\/minimax:tool_call>/i)
  const toolCall = /<(tool_calls?)\b[^>]*>/i.exec(buffer)
  if (toolCall) {
    const tag = toolCall[1]
    candidates.push({
      index: toolCall.index,
      length: toolCall[0].length,
      kind: 'tool-call',
      end: new RegExp(`</${tag}>`, 'i'),
      holdRest: false
    })
  }
  push(/<function_call\b[^>]*>/i, 'function-call', /<\/function_call>/i)
  push(/<invoke\b[^>]*>/i, 'invoke', /<\/invoke>/i)
  push(/<\|tool_call\|>/i, 'special-call', /(?:<\|tool_call_end\|>|<\|<\/tool_call\|>)/i)
  push(/\[TOOL_CALLS\]/i, 'mistral', null, true)
  push(/<\|python_tag\|>/i, 'python-tag', null, true)
  if (candidates.length === 0) return null
  candidates.sort((a, b) => a.index - b.index || b.length - a.length)
  return candidates[0]
}
export class ToolProtocolStreamFilter {
  private buffer = ''
  private protocol = false
  private end: RegExp | null = null
  private holdRest = false
  private blocks: string[] = []
  private inFence = false
  feed(chunk: string): string {
    if (!chunk) return ''
    this.buffer += chunk
    let output = ''
    for (;;) {
      if (!this.protocol) {
        const start = findStart(this.buffer)
        const fence = this.buffer.indexOf('```')
        if (this.inFence) {
          if (fence < 0) {
            const hold = Math.min(2, this.buffer.length)
            output += this.buffer.slice(0, this.buffer.length - hold)
            this.buffer = hold > 0 ? this.buffer.slice(-hold) : ''
            return output
          }
          output += this.buffer.slice(0, fence + 3)
          this.buffer = this.buffer.slice(fence + 3)
          this.inFence = false
          continue
        }
        if (fence >= 0 && (!start || fence < start.index)) {
          output += this.buffer.slice(0, fence + 3)
          this.buffer = this.buffer.slice(fence + 3)
          this.inFence = true
          continue
        }
        if (start) {
          output += this.buffer.slice(0, start.index)
          this.buffer = this.buffer.slice(start.index)
          this.protocol = true
          this.end = start.end
          this.holdRest = start.holdRest
          continue
        }
        const lastLt = Math.max(this.buffer.lastIndexOf('<'), this.buffer.lastIndexOf('['), this.buffer.lastIndexOf('`'))
        const hold = lastLt >= 0 && this.buffer.length - lastLt <= 64 ? this.buffer.length - lastLt : 0
        output += this.buffer.slice(0, this.buffer.length - hold)
        this.buffer = this.buffer.slice(this.buffer.length - hold)
        return output
      }
      if (this.holdRest) return output
      const end = this.end?.exec(this.buffer)
      if (!end || !this.end) return output
      this.blocks.push(this.buffer.slice(0, end.index + end[0].length))
      const rest = this.buffer.slice(end.index + end[0].length)
      this.buffer = rest
      this.protocol = false
      this.end = null
    }
  }
  finish(): { text: string; blocks: string[] } {
    let text = ''
    if (this.protocol) {
      if (this.holdRest) {
        const split = splitPrefixBlock(this.buffer)
        if (split.protocol) this.blocks.push(split.protocol)
        text = split.trailing
      } else {
        this.blocks.push(this.buffer)
      }
      this.buffer = ''
      this.protocol = false
      this.end = null
      this.holdRest = false
    }
    text += this.buffer
    this.buffer = ''
    this.inFence = false
    const blocks = this.blocks
    this.blocks = []
    return { text, blocks }
  }
}
function splitPrefixBlock(block: string): { protocol: string; trailing: string } {
  const match = /^(?:\[TOOL_CALLS\]|<\|python_tag\|>)\s*/i.exec(block)
  if (!match) return { protocol: block, trailing: '' }
  const rest = block.slice(match[0].length)
  const spans = jsonSpans(rest)
  if (spans.length === 0) return { protocol: block, trailing: '' }
  const last = spans[spans.length - 1]
  return {
    protocol: match[0] + rest.slice(0, last.end),
    trailing: rest.slice(last.end)
  }
}
export interface BriefPreview {
  subject: string | null
  goal: string | null
  obstacle: string | null
  turn: string | null
  confidence: 'low' | 'medium' | 'high'
  questions: string[]
}
const SUBJECT_PATTERN = /([\u4e00-\u9fa5A-Za-z0-9]{1,14}(?:女孩|少年|男人|女人|老人|孩子|司机|作家|记者|医生|警察|店主|程序员|工程师|学生|老师|母亲|父亲|外婆|外公|皇后|皇帝|剑客|侦探|歌手|演员|机器人|AI|书店|伞铺|电台))/
const GOAL_PATTERN = /(?:想要|想|必须|决定|为了|要)([\u4e00-\u9fa5A-Za-z0-9“”"「」！？、，。；：\s]{2,40})/
const OBSTACLE_PATTERN = /(?:却|但|可是|然而|没想到|直到|阻止)([\u4e00-\u9fa5A-Za-z0-9“”"「」！？、，。；：\s]{2,40})/
const TURN_PATTERN = /(?:每次|每当|结果|发现|原来|突然|直到)([\u4e00-\u9fa5A-Za-z0-9“”"「」！？、，。；：\s]{2,50})/
function clean(value: string | undefined): string | null {
  if (!value) return null
  const text = value.replace(/^[，,。；;：:\s]+|[，,。；;：:\s]+$/g, '').trim()
  return text ? text.slice(0, 46) : null
}
function firstMatch(pattern: RegExp, text: string): string | null {
  return clean(pattern.exec(text)?.[1])
}
export function previewBrief(logline: string, kind: StudioKind): BriefPreview {
  const text = logline.trim()
  const subject = clean(SUBJECT_PATTERN.exec(text)?.[1])
  const goal = firstMatch(GOAL_PATTERN, text)
  const obstacle = firstMatch(OBSTACLE_PATTERN, text)
  const turn = firstMatch(TURN_PATTERN, text)
  const signals = [goal, obstacle, turn].filter(Boolean).length
  const confidence: BriefPreview['confidence'] = text.length >= 18 && Boolean(subject) && signals >= 2
    ? 'high'
    : text.length >= 8 && signals >= 1
      ? 'medium'
      : 'low'
  const questions: string[] = []
  if (!subject) questions.push('主角是谁？')
  if (!goal) questions.push('她最想要什么？')
  if (!obstacle) questions.push('什么在阻止她？')
  if (!turn) questions.push('哪一刻让局面改变？')
  if (kind === 'drama' && text.length < 22) questions.push('这 96 秒里最关键的画面是什么？')
  return { subject, goal, obstacle, turn, confidence, questions: questions.slice(0, 2) }
}
