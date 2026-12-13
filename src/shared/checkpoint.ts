import type { ChatMessage, CheckpointReplayStep } from './types'
function mayHaveSideEffects(name: string, meta: Record<string, unknown> | undefined): boolean {
  const input = (meta?.input ?? {}) as Record<string, unknown>
  if (name === 'write_file' && input.append === true) return true
  if (name === 'write_file' && typeof meta?.afterHash !== 'string') return true
  if (name === 'run_command' || name === 'terminal' || name === 'run_script') return true
  if (/^mcp_|_post$|_upload$|_submit$/.test(name)) return true
  return false
}
export function buildCheckpointReplay(
  messages: ChatMessage[],
  checkpointMessageId: string
): { messageFound: boolean; assistantMessageId: string | null; steps: CheckpointReplayStep[] } {
  const checkpointIndex = messages.findIndex(
    (message) => message.id === checkpointMessageId && message.role === 'user'
  )
  if (checkpointIndex < 0) {
    return { messageFound: false, assistantMessageId: null, steps: [] }
  }
  let assistant: ChatMessage | undefined
  for (let index = messages.length - 1; index > checkpointIndex; index -= 1) {
    const message = messages[index]
    if (message.role === 'assistant' && message.content.some((block) => block.type === 'tool_use')) {
      assistant = message
      break
    }
  }
  if (!assistant) {
    return { messageFound: true, assistantMessageId: null, steps: [] }
  }
  const steps: CheckpointReplayStep[] = []
  for (const block of assistant.content) {
    if (block.type !== 'tool_use') continue
    const result = block.result
    const meta = result?.meta && typeof result.meta === 'object' ? (result.meta as Record<string, unknown>) : undefined
    const absolutePath = typeof meta?.absolutePath === 'string' ? meta.absolutePath : undefined
    const afterHash = typeof meta?.afterHash === 'string' ? meta.afterHash : undefined
    const base = {
      toolUseId: block.id,
      name: block.name,
      title: block.title || block.name,
      ...(absolutePath ? { absolutePath } : {}),
      ...(afterHash ? { afterHash } : {})
    }
    if (block.status === 'denied') {
      steps.push({ ...base, action: 'denied', reason: '上次被用户拒绝，恢复时不会自动重试。' })
      continue
    }
    if (result?.ok === true && block.status !== 'interrupted') {
      steps.push({ ...base, action: 'skip', reason: '上次已成功，恢复时跳过。' })
      continue
    }
    if (block.status === 'interrupted' || (result?.meta as Record<string, unknown> | undefined)?.interrupted === true) {
      if (mayHaveSideEffects(block.name, meta)) {
        steps.push({
          ...base,
          action: 'needs_review',
          reason: '上次执行被中断，且这一步可能已经产生副作用（追加写/命令/远端提交）。'
        })
      } else {
        steps.push({ ...base, action: 'rerun', reason: '上次执行被中断，恢复时重跑。' })
      }
      continue
    }
    if (result && result.ok === false) {
      steps.push({
        ...base,
        action: 'rerun',
        reason: `上次失败：${(result.error ?? '未知错误').slice(0, 120)}`
      })
      continue
    }
    if (mayHaveSideEffects(block.name, meta)) {
      steps.push({
        ...base,
        action: 'needs_review',
        reason: '上次没有拿到结果，无法确认是否已经生效。为避免重复施加副作用，需要你确认后再执行。'
      })
      continue
    }
    steps.push({ ...base, action: 'rerun', reason: '上次没有拿到结果，恢复时重跑。' })
  }
  return { messageFound: true, assistantMessageId: assistant.id, steps }
}
