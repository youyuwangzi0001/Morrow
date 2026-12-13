#!/usr/bin/env node
/**
 * 工作区写时复制基准入口：打包 tests/fixtures/workspace-cow-benchmark.ts 后运行。
 * 用法：npm run bench:workspace
 */
import { buildSync } from 'esbuild'
import { createRequire } from 'node:module'
import { existsSync, mkdirSync, rmSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const bundlePath = join(root, 'tmp', 'workspace-cow-benchmark-entry.cjs')
mkdirSync(dirname(bundlePath), { recursive: true })
buildSync({
  entryPoints: [join(root, 'tests', 'fixtures', 'workspace-cow-benchmark.ts')],
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node22',
  outfile: bundlePath,
  alias: { '@core': join(root, 'src', 'core'), '@shared': join(root, 'src', 'shared') },
  external: ['electron'],
  logLevel: 'warning',
  absWorkingDir: root
})
const require = createRequire(import.meta.url)
const { runWorkspaceCowBenchmark } = require(bundlePath)
if (typeof runWorkspaceCowBenchmark !== 'function') {
  throw new Error('基准入口没有导出 runWorkspaceCowBenchmark。')
}
try {
  const record = await runWorkspaceCowBenchmark({ outDir: join(root, 'tmp', 'verification', 'collaboration') })
  const [full, cow] = record.modes
  console.log(
    [
      `工作区基准：${record.ok ? '通过' : '失败'}`,
      `完整复制 首成员 ${full.firstPrepareMs}ms / 其余 ${full.restPrepareMs}ms / 新增数据 ${(full.uniqueCopyBytes / 1024 / 1024).toFixed(1)}MB`,
      `写时复制 首成员 ${cow.firstPrepareMs}ms / 其余 ${cow.restPrepareMs}ms / 新增数据 ${(cow.uniqueCopyBytes / 1024 / 1024).toFixed(1)}MB`,
      `记录：${join(root, 'tmp', 'verification', 'collaboration', 'workspace-cow-benchmark.md')}`
    ].join(' · ')
  )
  if (!record.ok) process.exitCode = 1
} finally {
  if (existsSync(bundlePath)) rmSync(bundlePath, { force: true })
}
