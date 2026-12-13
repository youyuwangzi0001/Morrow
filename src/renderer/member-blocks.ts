import type { SuperAgentState, ToolUseBlock } from '@shared/types'
export function isCurrentMemberBlock(state: SuperAgentState | null, block: ToolUseBlock): boolean {
  if (!state) return false
  if (state.toolUseId) return state.toolUseId === block.id
  if (block.status === 'running' || block.status === 'waiting') {
    return state.createdAt >= (block.startedAt ?? 0) - 2000
  }
  const meta = block.result?.meta
  const snapshot =
    meta && typeof meta.superAgent === 'object' && meta.superAgent
      ? (meta.superAgent as SuperAgentState)
      : null
  if (!snapshot) return false
  return snapshot.runId === state.runId ||
    (Boolean(snapshot.projectId) &&
      snapshot.projectId === state.projectId &&
      snapshot.createdAt === state.createdAt)
}
