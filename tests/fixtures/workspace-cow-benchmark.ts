/**
 * 协作工作区复制策略基准：同一份 600+ 文件工作区分别跑「完整复制」与「硬链接写时复制」。
 * 只测本机 I/O 与功能正确性，不调用模型，不代表真实任务总时长。
 */
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { atomicWriteFileSync } from '../../src/core/tool-files'
import { WorkspaceIsolationService, type WorkspaceCopyStrategy } from '../../src/main/workspace-isolation'

interface ModeResult {
  mode: WorkspaceCopyStrategy
  members: number
  firstPrepareMs: number
  restPrepareMs: number
  totalPrepareMs: number
  logicalCopyBytes: number
  uniqueCopyBytes: number
  savedBytes: number
  mergeOk: boolean
  baseReleased: boolean
}

function footprint(root: string): { logicalBytes: number; inodes: Map<number, number> } {
  let logicalBytes = 0
  const inodes = new Map<number, number>()
  const walk = (dir: string): void => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name)
      if (entry.isSymbolicLink()) continue
      if (entry.isDirectory()) {
        walk(full)
        continue
      }
      if (!entry.isFile()) continue
      const stat = statSync(full)
      logicalBytes += stat.size
      inodes.set(stat.ino, stat.size)
    }
  }
  walk(root)
  return { logicalBytes, inodes }
}

async function runMode(mode: WorkspaceCopyStrategy, workspace: string, projectId: string): Promise<ModeResult> {
  const dataDir = mkdtempSync(join(tmpdir(), `morrow-cow-bench-${mode}-`))
  const service = new WorkspaceIsolationService(dataDir, undefined, mode)
  const request = { workspace, projectId, sessionId: 's_bench', attemptId: 'attempt_bench_a1', label: '基准成员' }
  try {
    const started = performance.now()
    const first = await service.prepare({ ...request, taskId: `task_${mode}_a` })
    const firstMs = performance.now() - started
    const restStarted = performance.now()
    const rest = await Promise.all([
      service.prepare({ ...request, taskId: `task_${mode}_b` }),
      service.prepare({ ...request, taskId: `task_${mode}_c` })
    ])
    const restMs = performance.now() - restStarted
    const copies = [first, ...rest]
    const base = footprint(first.basePath)
    let logicalCopyBytes = 0
    const newInodes = new Map<number, number>()
    for (const copy of copies) {
      const tree = footprint(copy.path)
      logicalCopyBytes += tree.logicalBytes
      for (const [ino, size] of tree.inodes) {
        if (!base.inodes.has(ino)) newInodes.set(ino, size)
      }
    }
    const uniqueCopyBytes = [...newInodes.values()].reduce((sum, size) => sum + size, 0)
    const original = readFileSync(join(workspace, 'src/f000.ts'), 'utf8')
    atomicWriteFileSync(join(copies[0].path, 'src/f000.ts'), 'export const benchmark = true\n')
    const merged = await service.merge({
      copy: copies[0],
      projectId,
      taskId: `task_${mode}_a`,
      attemptId: 'attempt_bench_a1',
      label: '基准成员'
    })
    const mergeOk =
      merged.conflicts.length === 0 &&
      readFileSync(join(workspace, 'src/f000.ts'), 'utf8').includes('benchmark = true') &&
      readFileSync(join(copies[1].path, 'src/f000.ts'), 'utf8') === original
    writeFileSync(join(workspace, 'src/f000.ts'), original)
    for (const copy of copies) await service.discard(copy)
    return {
      mode,
      members: copies.length,
      firstPrepareMs: Math.round(firstMs),
      restPrepareMs: Math.round(restMs),
      totalPrepareMs: Math.round(firstMs + restMs),
      logicalCopyBytes,
      uniqueCopyBytes,
      savedBytes: Math.max(0, logicalCopyBytes - uniqueCopyBytes),
      mergeOk,
      baseReleased: !existsSync(first.basePath)
    }
  } finally {
    rmSync(dataDir, { recursive: true, force: true, maxRetries: 8, retryDelay: 100 })
  }
}

export async function runWorkspaceCowBenchmark(options: { outDir: string }): Promise<Record<string, unknown>> {
  const workspace = mkdtempSync(join(tmpdir(), 'morrow-cow-workspace-'))
  try {
    mkdirSync(join(workspace, 'src'), { recursive: true })
    mkdirSync(join(workspace, 'media'), { recursive: true })
    for (let index = 0; index < 600; index += 1) {
      writeFileSync(
        join(workspace, 'src', `f${String(index).padStart(3, '0')}.ts`),
        `export const value = ${index}\n// 基准样例源码，用于模拟真实项目的文件规模\n`
      )
    }
    for (let index = 0; index < 24; index += 1) {
      writeFileSync(join(workspace, 'media', `asset-${index}.bin`), Buffer.alloc(1024 * 1024, index))
    }
    const full = await runMode('full', workspace, 'project_bench_full')
    const cow = await runMode('cow', workspace, 'project_bench_cow')
    const record = {
      schema: 'morrow.workspace-cow-benchmark/v1',
      generatedAt: new Date().toISOString(),
      fixture: { files: 624, sourceBytes: footprint(workspace).logicalBytes, membersPerMode: 3 },
      modes: [full, cow],
      checks: {
        mergeOk: full.mergeOk && cow.mergeOk,
        baseReleased: full.baseReleased && cow.baseReleased,
        cowSavesData: cow.uniqueCopyBytes < full.uniqueCopyBytes / 4
      },
      ok: full.mergeOk && cow.mergeOk && full.baseReleased && cow.baseReleased && cow.uniqueCopyBytes < full.uniqueCopyBytes / 4
    }
    mkdirSync(options.outDir, { recursive: true })
    writeFileSync(join(options.outDir, 'workspace-cow-benchmark.json'), `${JSON.stringify(record, null, 2)}\n`, 'utf8')
    const lines = [
      '# 协作工作区复制策略基准',
      '',
      `生成时间：${record.generatedAt}`,
      `样例：624 个文件 / ${(record.fixture.sourceBytes / 1024 / 1024).toFixed(1)} MB；每种策略 3 个协作成员`,
      '',
      '| 策略 | 首成员准备 | 其余成员并行准备 | 成员逻辑体积 | 新增独立数据 | 合并正确 |',
      '|---|---:|---:|---:|---:|---|',
      ...record.modes.map(
        (mode) =>
          `| ${mode.mode === 'full' ? '完整复制（原方式）' : '硬链接写时复制（新方式）'} | ${mode.firstPrepareMs} ms | ${mode.restPrepareMs} ms | ${(mode.logicalCopyBytes / 1024 / 1024).toFixed(1)} MB | ${(mode.uniqueCopyBytes / 1024 / 1024).toFixed(1)} MB | ${mode.mergeOk ? '通过' : '失败'} |`
      ),
      '',
      `结论：成员额外复制数据从 ${(full.uniqueCopyBytes / 1024 / 1024).toFixed(1)} MB 降到 ${(cow.uniqueCopyBytes / 1024 / 1024).toFixed(1)} MB；功能校验${record.ok ? '全部通过' : '存在失败'}。`
    ]
    writeFileSync(join(options.outDir, 'workspace-cow-benchmark.md'), `${lines.join('\n')}\n`, 'utf8')
    return record
  } finally {
    rmSync(workspace, { recursive: true, force: true, maxRetries: 8, retryDelay: 100 })
  }
}
