import type { ChatMessage, CheckpointReplayStep } from './types'

/**
 * 这一步「重跑」是否可能把副作用施加两次。
 *
 * 判据不是工具名，而是「这次调用有没有可证明的完成记录」：
 *  - 写操作且 meta 里有 afterHash（写入已生效并留下指纹）→ 有证据，可安全重跑；
 *  - 追加写 / 命令执行 / 网络提交 → 没有幂等证据，重放就可能重复施加；
 *  - 纯读操作 → 重跑无副作用。
 */
function mayHaveSideEffects(name: string, meta: Record<string, unknown> | undefined): boolean {
  const input = (meta?.input ?? {}) as Record<string, unknown>
  // 追加写：同样的内容写第二次，结果就变了
  if (name === 'write_file' && input.append === true) return true
  // 明确的写操作但没有落盘指纹，说明写可能做了一半或多半已经做完
  if (name === 'write_file' && typeof meta?.afterHash !== 'string') return true
  // 命令执行：可能是 mv/rm/curl -X POST/数据库迁移，无法从工具层判断是否幂等
  if (name === 'run_command' || name === 'terminal' || name === 'run_script') return true
  // MCP 与自定义工具默认按可能有副作用处理（宁可多问一句）
  if (/^mcp_|_post$|_upload$|_submit$/.test(name)) return true
  return false
}

/**
 * 从检查点之后的消息里找出最后一轮带工具调用的助手消息，并判断每一步：
 * - 已成功：跳过；
 * - 失败/中断/没有结果：重跑（可能产生副作用的转 needs_review）；
 * - 用户明确拒绝：保留拒绝，不自动重试。
 * 只做纯判断，不读文件；主进程再用 afterHash 检查成功写入是否被外部改动。
 */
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
    // 没有拿到结果：这是最危险的一类 —— 无法证明「没生效」，
    // 而原实现与「失败可重跑」同样处理，直接重放。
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
