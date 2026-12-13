// Morrow 打包脚本（electron-builder 封装）—— 三种交付形态 + 签名 + 干净交付 + 证据摘要
//
// 用法：
//   node scripts/dist-portable.mjs             # 默认 = --all：文件夹版 + zip + 单文件 exe（最终交付用）
//   node scripts/dist-portable.mjs --folder    # 只做「便携文件夹」+ zip（推荐交付形态，无自解压）
//   node scripts/dist-portable.mjs --portable  # 只做单文件 portable exe（依赖 %TEMP%，受限宿主可能失败）
//   node scripts/dist-portable.mjs --dir       # 只做 tmp/electron-builder-output/win-unpacked（最快，自检/调试用）
//
// 产物（release/ 为构建中间目录；`--two-files` 只交付单文件便携 exe + 单文件安装包；`--folder`/`--all` 为内部构建检查）：
//   release/Morrow-<ver>-portable/Morrow.exe   便携文件夹（推荐：双击即用、不解压、不依赖 %TEMP%）
//   release/Morrow-<ver>-portable-win64.zip    上方文件夹的 zip（分发用）
//   release/Morrow-<ver>-portable.exe          单文件便携 exe（自研启动器：内嵌 zip，首次解压到 exe 同级缓存，不依赖 %TEMP%）
//
// 为什么主推文件夹版：electron-builder 的便携单文件是 NSIS 自解压外壳，启动时
//   把 ~200MB 应用解压到 %TEMP%\<nsis随机>.tmp 再执行（见 app-builder-lib/templates/nsis/portable.nsi：
//   StrCpy $INSTDIR "$PLUGINSDIR\app"），因此 **%TEMP% 不可写/不存在/已满时必然报
//   「Error writing temporary file. Make sure your temp folder is valid.」**。
//   文件夹版直接运行 Morrow.exe，没有自解压步骤，不依赖 %TEMP%，是更稳的交付形态。
//
// 代码签名（可选，未配置时产物标记 signed:false，不阻断打包）：
//   MORROW_SIGN_PFX + MORROW_SIGN_PFX_PASSWORD    # .pfx 文件 + 密码
//   MORROW_SIGN_THUMBPRINT                        # CurrentUser\My 中证书指纹
//   MORROW_SIGN_SUBJECT                           # CurrentUser\My 中证书主题
//   MORROW_SIGN_AUTO=1                            # 仅当恰好一张可信、未过期、带私钥的代码签名证书时自动使用
//   MORROW_SIGN_TIMESTAMP_URL                     # 默认 http://timestamp.digicert.com
//   签名顺序：Morrow-app.exe → 文件夹版 Morrow.exe → 单文件 exe；signtool SHA-256 + RFC3161 时间戳，
//   签名后同时用 signtool verify 与 PowerShell Get-AuthenticodeSignature 校验，任一失败即打包失败。
//   注意：签名只能解决“发布者未知/信誉不足”的一部分问题；SmartScreen 仍需证书受信任并积累信誉。
//
// 环境：自动设置 npmmirror 镜像、把 Electron 下载缓存指到项目 tmp/、清 ELECTRON_RUN_AS_NODE
//      （DSH 受限会话的既有做法）；输出全程写 tmp/verification/logs/，摘要写 docs/verification.json。
import { spawn, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  appendFileSync,
  copyFileSync,
  cpSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  readlinkSync,
  renameSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync
} from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
const version = pkg.version
const args = process.argv.slice(2)
const mode = args.includes('--folder')
  ? 'folder'
  : args.includes('--portable')
    ? 'portable'
    : args.includes('--dir')
      ? 'dir'
      : 'all'
/** 最终交付只放两个单文件：便携 exe + 安装包 exe。 */
const twoFilesOnly = args.includes('--two-files')

const releaseDir = process.env.MORROW_RELEASE_DIR
  ? resolve(root, process.env.MORROW_RELEASE_DIR)
  : join(root, 'release')
const deliverDir = process.env.MORROW_DELIVER_DIR
  ? resolve(root, process.env.MORROW_DELIVER_DIR)
  : join(root, 'deliver')
const folderName = `Morrow-${version}-portable`
// 运行时缓存目录随版本变化；同版本重建由内嵌 zip 的 SHA-256 戳记负责替换旧缓存。
const runtimeRevision = process.env.MORROW_RUNTIME_REVISION || `r${version.replace(/\D/g, '')}`
const runtimeFolderName = `.morrow-runtime-${version}-${runtimeRevision}`
const folderDir = join(releaseDir, folderName)
const zipPath = join(releaseDir, `${folderName}-win64.zip`)
const portableExe = join(releaseDir, `${folderName}.exe`)
let installerExe = join(releaseDir, `Morrow-${version}-setup.exe`)
const usageFileName = '使用说明.txt'
const sha256SumsFileName = 'SHA256SUMS.txt'
// 中间解包目录放到 tmp：避免 release/win-unpacked 被索引/杀毒占用后卡死下一次打包。
// 上一轮中断（或残留进程仍持有 app.asar）会让固定目录无法清空，导致本次打包必然失败；
// 因此固定目录不可清理时自动改用带时间戳的独立目录，打包结束后再删。
const builderOutputBase = process.env.MORROW_BUILDER_OUTPUT
  ? resolve(root, process.env.MORROW_BUILDER_OUTPUT)
  : join(root, 'tmp', 'electron-builder-output')
let builderOutputDir = builderOutputBase
if (existsSync(builderOutputBase)) {
  try {
    rmSync(builderOutputBase, { recursive: true, force: true })
  } catch {
    builderOutputDir = `${builderOutputBase}-${Date.now().toString(36)}`
    process.stderr.write(`[dist] 中间目录被占用，改用 ${basename(builderOutputDir)}\n`)
  }
}
const builderOutputEphemeral = builderOutputDir !== builderOutputBase

const electronDistArgs = process.env.MORROW_ELECTRON_DIST
  ? [`-c.electronDist=${process.env.MORROW_ELECTRON_DIST}`]
  : []
const winUnpacked = join(builderOutputDir, 'win-unpacked')
const legacyWinUnpacked = join(releaseDir, 'win-unpacked')
const logsDir = join(root, 'tmp', 'verification', 'logs')
mkdirSync(logsDir, { recursive: true })
mkdirSync(releaseDir, { recursive: true })

// 保留 Windows 原生反斜杠：7za 的启动路径含中文/空格时，正斜杠形式会被 spawn 当作 ENOENT。
const sevenZip = join(root, 'node_modules', '7zip-bin', 'win', 'x64', '7za.exe')

/** 签名配置；在主流程 try 内通过 resolveSigningConfig() 赋值。 */
let signing = { enabled: false, method: 'none', reason: '签名配置尚未解析', timestampUrl: '', signtool: null }

function fail(message) {
  console.error(`[dist] 失败：${message}`)
  process.exitCode = 1
  throw new Error(message)
}

// ── 代码签名 ─────────────────────────────────────────────────────────
/** 查找 signtool.exe：显式 MORROW_SIGNTOOL → Windows Kits 最新版本 → PATH。 */
function findSigntool() {
  const explicit = process.env.MORROW_SIGNTOOL
  if (explicit) {
    if (!existsSync(explicit)) fail(`MORROW_SIGNTOOL 指向的文件不存在：${explicit}`)
    return explicit
  }
  const kitsBin = join(process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', 'Windows Kits', '10', 'bin')
  if (existsSync(kitsBin)) {
    const versions = readdirSync(kitsBin, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      .sort((a, b) => {
        const pa = a.split('.').map((part) => Number(part) || 0)
        const pb = b.split('.').map((part) => Number(part) || 0)
        for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
          const diff = (pb[i] || 0) - (pa[i] || 0)
          if (diff !== 0) return diff
        }
        return 0
      })
    for (const version of versions) {
      const candidate = join(kitsBin, version, 'x64', 'signtool.exe')
      if (existsSync(candidate)) return candidate
    }
  }
  const where = spawnSync('where.exe', ['signtool.exe'], { encoding: 'utf8' })
  if (where.status === 0) {
    const first = where.stdout
      .split(/\r?\n/)
      .map((line) => line.trim())
      .find((line) => line && existsSync(line))
    if (first) return first
  }
  return null
}

/** 读取 Authenticode 状态（PowerShell，路径通过环境变量传入，避免中文/引号转义问题）。 */
function readAuthenticode(file) {
  const script = [
    "[Console]::OutputEncoding = [System.Text.Encoding]::UTF8",
    "$ErrorActionPreference = 'Stop'",
    '$s = Get-AuthenticodeSignature -LiteralPath $env:MORROW_SIGN_CHECK_PATH',
    '$cert = $s.SignerCertificate',
    '$ts = $s.TimeStamperCertificate',
    '$subject = $null; if ($cert) { $subject = $cert.Subject }',
    '$thumbprint = $null; if ($cert) { $thumbprint = $cert.Thumbprint }',
    '$notAfter = $null; if ($cert) { $notAfter = $cert.NotAfter.ToString("o") }',
    '$tsSubject = $null; if ($ts) { $tsSubject = $ts.Subject }',
    '$tsTime = $null; if ($ts) { $tsTime = $ts.NotBefore.ToString("o") }',
    '[pscustomobject]@{',
    '  status = [string]$s.Status',
    '  statusMessage = [string]$s.StatusMessage',
    '  subject = $subject',
    '  thumbprint = $thumbprint',
    '  notAfter = $notAfter',
    '  timestampSubject = $tsSubject',
    '  timestampTime = $tsTime',
    '} | ConvertTo-Json -Compress'
  ].join('\n')
  // 用 Windows PowerShell 5.1（powershell.exe）读签名，但它会被继承来的 PSModulePath 带坏：
  // DSH 运行在 PowerShell 7 下，路径指向 7 的模块目录，5.1 去那里找
  // Microsoft.PowerShell.Security 会报 module could not be loaded（症状是命令直接不存在）。
  // 给子进程一份只含 Windows PowerShell 目录的 PSModulePath。
  const windowsPsModulePath = (process.env.PSModulePath || '')
    .split(';')
    .filter((entry) => entry && !/PowerShell[\\/]7/i.test(entry) && !/Documents[\\/]PowerShell/i.test(entry))
    .join(';')
  const result = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], {
    encoding: 'utf8',
    env: { ...process.env, PSModulePath: windowsPsModulePath, MORROW_SIGN_CHECK_PATH: file },
    timeout: 60_000
  })
  const text = `${result.stdout || ''}`.replace(/^\uFEFF/, '').trim()
  if (result.status !== 0 || !text) {
    return {
      status: 'Unknown',
      statusMessage: `${result.stderr || result.stdout || 'PowerShell 读取签名失败'}`.trim().slice(0, 500)
    }
  }
  try {
    return JSON.parse(text)
  } catch {
    return { status: 'Unknown', statusMessage: `无法解析签名状态：${text.slice(0, 300)}` }
  }
}

/** 自动检测“安全”的代码签名证书：CurrentUser\My、有私钥、未过期、链可信，且必须恰好一张。 */
function autoDetectSigningCerts() {
  const script = [
    "[Console]::OutputEncoding = [System.Text.Encoding]::UTF8",
    "$ErrorActionPreference = 'SilentlyContinue'",
    '$certs = @(Get-ChildItem Cert:\\CurrentUser\\My -CodeSigningCert | Where-Object { $_.HasPrivateKey -and $_.NotAfter -gt (Get-Date) })',
    '$trusted = @()',
    'foreach ($c in $certs) {',
    '  $chain = New-Object System.Security.Cryptography.X509Certificates.X509Chain',
    '  $chain.ChainPolicy.RevocationMode = [System.Security.Cryptography.X509Certificates.X509RevocationMode]::NoCheck',
    '  if ($chain.Build($c)) { $trusted += $c }',
    '}',
    '$trusted | ForEach-Object { [pscustomobject]@{ thumbprint = $_.Thumbprint; subject = $_.Subject; notAfter = $_.NotAfter.ToString("o") } } | ConvertTo-Json -Compress'
  ].join('\n')
  const result = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], {
    encoding: 'utf8',
    timeout: 60_000
  })
  if (result.status !== 0) return []
  const text = `${result.stdout || ''}`.replace(/^\uFEFF/, '').trim()
  if (!text) return []
  try {
    const parsed = JSON.parse(text)
    return Array.isArray(parsed) ? parsed : [parsed]
  } catch {
    return []
  }
}

/** 解析签名配置；未配置证书时返回 enabled:false（打包继续，产物记录 signed:false）。 */
function resolveSigningConfig() {
  const timestampUrl = process.env.MORROW_SIGN_TIMESTAMP_URL || 'http://timestamp.digicert.com'
  const signtool = findSigntool()
  const base = { signtool, timestampUrl }
  const pfx = process.env.MORROW_SIGN_PFX
  const thumbprint = process.env.MORROW_SIGN_THUMBPRINT
  const subject = process.env.MORROW_SIGN_SUBJECT
  if (pfx) {
    const pfxPath = resolve(root, pfx)
    if (!existsSync(pfxPath)) fail(`MORROW_SIGN_PFX 指向的文件不存在：${pfxPath}`)
    if (!signtool) fail('已配置 MORROW_SIGN_PFX，但找不到 signtool.exe。请安装 Windows SDK 或设置 MORROW_SIGNTOOL。')
    return {
      ...base,
      enabled: true,
      method: 'pfx',
      pfxPath,
      pfxPassword: process.env.MORROW_SIGN_PFX_PASSWORD || '',
      description: 'MORROW_SIGN_PFX'
    }
  }
  if (thumbprint) {
    if (!signtool) fail('已配置 MORROW_SIGN_THUMBPRINT，但找不到 signtool.exe。请安装 Windows SDK 或设置 MORROW_SIGNTOOL。')
    return {
      ...base,
      enabled: true,
      method: 'thumbprint',
      thumbprint: thumbprint.replace(/\s+/g, ''),
      store: 'My',
      description: 'MORROW_SIGN_THUMBPRINT'
    }
  }
  if (subject) {
    if (!signtool) fail('已配置 MORROW_SIGN_SUBJECT，但找不到 signtool.exe。请安装 Windows SDK 或设置 MORROW_SIGNTOOL。')
    return {
      ...base,
      enabled: true,
      method: 'subject',
      subject,
      store: 'My',
      description: 'MORROW_SIGN_SUBJECT'
    }
  }
  if (process.env.MORROW_SIGN_AUTO === '1') {
    const certs = autoDetectSigningCerts()
    if (certs.length === 1) {
      if (!signtool) fail('MORROW_SIGN_AUTO=1 检测到证书，但找不到 signtool.exe。请安装 Windows SDK 或设置 MORROW_SIGNTOOL。')
      return {
        ...base,
        enabled: true,
        method: 'auto',
        thumbprint: certs[0].thumbprint,
        store: 'My',
        description: 'MORROW_SIGN_AUTO=1'
      }
    }
    return {
      ...base,
      enabled: false,
      method: 'auto',
      reason:
        certs.length === 0
          ? 'MORROW_SIGN_AUTO=1，但 CurrentUser\\My 中没有带私钥、未过期且链可信的代码签名证书'
          : `MORROW_SIGN_AUTO=1，但检测到 ${certs.length} 张可信代码签名证书；为避免签错证书，请显式设置 MORROW_SIGN_THUMBPRINT`
    }
  }
  return {
    ...base,
    enabled: false,
    method: 'none',
    reason:
      '未配置代码签名证书（MORROW_SIGN_PFX / MORROW_SIGN_THUMBPRINT / MORROW_SIGN_SUBJECT，或 MORROW_SIGN_AUTO=1）；产物保持未签名'
  }
}

/**
 * 对一个 exe 签名并校验。未配置证书时只读取现状（NotSigned），不失败。
 * @returns {{signed:boolean, status:string, statusMessage?:string, subject?:string|null, ...}}
 */
function signFile(file, label) {
  if (!existsSync(file)) fail(`待签名文件不存在：${file}`)
  if (!signing.enabled) {
    const current = readAuthenticode(file)
    logLine(`[sign] ${label}：未配置证书 → ${current.status}（signed:false）`)
    return { signed: false, reason: signing.reason, ...current }
  }
  const certArgs = []
  if (signing.method === 'pfx') {
    certArgs.push('/f', signing.pfxPath)
    if (signing.pfxPassword) certArgs.push('/p', signing.pfxPassword)
  } else if (signing.method === 'thumbprint' || signing.method === 'auto') {
    certArgs.push('/sha1', signing.thumbprint, '/s', signing.store || 'My')
  } else if (signing.method === 'subject') {
    certArgs.push('/n', signing.subject, '/s', signing.store || 'My')
  }
  const args = ['sign', '/fd', 'sha256', '/tr', signing.timestampUrl, '/td', 'sha256', ...certArgs, file]
  const displayArgs = args.map((arg) => (signing.pfxPassword && arg === signing.pfxPassword ? '***' : arg))
  logLine(`[sign] ${label} ← "${signing.signtool}" ${displayArgs.map((arg) => (/\s/.test(arg) ? `"${arg}"` : arg)).join(' ')}`)
  const signed = spawnSync(signing.signtool, args, {
    encoding: 'utf8',
    timeout: 5 * 60_000,
    stdio: ['ignore', 'pipe', 'pipe']
  })
  if (signed.status !== 0) {
    fail(`signtool sign 失败（${label}，exit ${signed.status}）：${`${signed.stdout || ''}${signed.stderr || ''}`.slice(-2000)}`)
  }
  const verified = spawnSync(signing.signtool, ['verify', '/pa', '/v', file], {
    encoding: 'utf8',
    timeout: 2 * 60_000,
    stdio: ['ignore', 'pipe', 'pipe']
  })
  const verifyOutput = `${verified.stdout || ''}${verified.stderr || ''}`
  if (verified.status !== 0) {
    fail(`signtool verify 失败（${label}，exit ${verified.status}）：${verifyOutput.slice(-2000)}`)
  }
  const info = readAuthenticode(file)
  if (info.status !== 'Valid') {
    fail(`PowerShell 签名校验未通过（${label}）：${info.status} ${info.statusMessage || ''}`.trim())
  }
  logLine(
    `[sign] ${label} ✓ Valid · ${info.subject || 'unknown signer'}${info.timestampTime ? ` · 时间戳 ${info.timestampTime}` : ' · 无时间戳'}`
  )
  if (!signing.certificate) {
    signing.certificate = {
      subject: info.subject,
      thumbprint: info.thumbprint,
      notAfter: info.notAfter
    }
  }
  return { signed: true, ...info }
}

function signatureSummary(sig) {
  return {
    signed: Boolean(sig?.signed && sig?.status === 'Valid'),
    status: sig?.status ?? 'Unknown',
    statusMessage: sig?.statusMessage ?? undefined,
    signerSubject: sig?.subject ?? null,
    signerThumbprint: sig?.thumbprint ?? null,
    signerNotAfter: sig?.notAfter ?? null,
    timestampSubject: sig?.timestampSubject ?? null,
    timestampTime: sig?.timestampTime ?? null
  }
}

// ── 前置检查 ─────────────────────────────────────────────────────────
const mainOut = join(root, 'out', 'main', 'index.js')
const rendererOut = join(root, 'out', 'renderer', 'index.html')
const iconIco = join(root, 'build', 'icon.ico')
if (!existsSync(mainOut) || !existsSync(rendererOut)) fail('缺少构建产物（out/main/index.js 或 out/renderer/index.html）。请先 npm run build。')
if (!existsSync(iconIco)) fail('缺少 build/icon.ico。图标资产应随源码提交（build/icon.ico）。')
const builderCli = join(root, 'node_modules', 'electron-builder', 'cli.js')
if (!existsSync(builderCli)) fail('未找到 electron-builder（node_modules/electron-builder/cli.js）。请先 npm install。')
if (['folder', 'all'].includes(mode) && !existsSync(sevenZip)) fail(`未找到 7za（zip 压缩需要）：${sevenZip}`)

// ── 环境：镜像 + 缓存/临时目录重定向 ─────────────────────────────────
const env = { ...process.env }
delete env.ELECTRON_RUN_AS_NODE
// electron-builder 自带的 NSIS 3.0.4.1 在部分受限宿主上对 >32MB 的安装载荷 mmap 失败
// （Internal compiler error #12345: error creating mmap）；可用 MORROW_NSIS_DIR 指向 NSIS 3.10 目录。
if (process.env.MORROW_NSIS_DIR) env.ELECTRON_BUILDER_NSIS_DIR = process.env.MORROW_NSIS_DIR
env.ELECTRON_BUILDER_BINARIES_MIRROR ||= 'https://npmmirror.com/mirrors/electron-builder-binaries/'
env.ELECTRON_MIRROR ||= 'https://npmmirror.com/mirrors/electron/'
env.npm_config_electron_mirror ||= env.ELECTRON_MIRROR
// DSH 受限会话下默认缓存目录不可写 → 指到项目 tmp/
env.ELECTRON_CACHE ||= join(root, 'tmp', 'electron-cache')
mkdirSync(env.ELECTRON_CACHE, { recursive: true })
// R9：打包缓存统一重定向到项目 tmp/，每次打包前删除，避免历史产物/缓存污染
env.ELECTRON_BUILDER_CACHE ||= join(root, 'tmp', 'electron-builder-cache')
if (env.MORROW_BUILDER_CACHE) env.ELECTRON_BUILDER_CACHE = env.MORROW_BUILDER_CACHE

/**
 * winCodeSign-2.6.0 里含两个 macOS 符号链接（darwin/10.12/lib/libcrypto.dylib、libssl.dylib）。
 * 7za 解压时必须能创建链接：在未开启开发者模式/无 SeCreateSymbolicLinkPrivilege 的机器上
 * （包括 Morrow 自己的 Low 完整性沙箱）会失败，重试 4 次后整包中断；而 Windows 打包只用
 * rcedit 与 windows 目录下的 signtool.exe，根本不需要 darwin 目录。
 * 因此优先从系统已有缓存复制已解压好的目录（跳过那两个链接），让 electron-builder 直接复用。
 */
function seedWinCodeSign() {
  if (process.platform !== 'win32') return
  const target = join(env.ELECTRON_BUILDER_CACHE, 'winCodeSign', 'winCodeSign-2.6.0')
  if (existsSync(join(target, 'rcedit-x64.exe'))) return
  const localAppData = process.env.LOCALAPPDATA || join(process.env.USERPROFILE || 'C:\\Users\\Default', 'AppData', 'Local')
  const candidates = [
    join(localAppData, 'electron-builder', 'Cache', 'winCodeSign', 'winCodeSign-2.6.0'),
    join(root, 'tmp', 'winCodeSign-seed', 'winCodeSign-2.6.0')
  ]
  for (const source of candidates) {
    if (!existsSync(join(source, 'rcedit-x64.exe'))) continue
    try {
      // 只复制 Windows 侧需要的部分：darwin 里的 dylib 是符号链接，正是解压失败的根源
      mkdirSync(target, { recursive: true })
      for (const name of ['rcedit-ia32.exe', 'rcedit-x64.exe', 'windows-6', 'windows-10', 'appxAssets', 'linux', 'openssl-ia32']) {
        const from = join(source, name)
        if (existsSync(from)) copyDirRecursive(from, join(target, name))
      }
      logLine(`[dist] 已复用系统 winCodeSign 缓存（跳过 macOS 符号链接）：${source}`)
      return
    } catch (err) {
      logLine(`[dist] 预置 winCodeSign 缓存失败（${source}）：${err instanceof Error ? err.message : String(err)}`)
    }
  }
}
// 注意：必须在 cleanPackagingOutputs 之后调用——它会整目录删除 builder cache

// Git Bash / 受限宿主常把 TEMP/TMP 指向 /tmp；NSIS 需要真实 Windows 临时目录。
env.TEMP = join(root, 'tmp', 'win-temp')
env.TMP = env.TEMP
mkdirSync(env.TEMP, { recursive: true })

/** 清掉上一次的产物、中间目录、zip 暂存与 electron-builder 打包缓存（保留 release 文档/截图/审计报告）。 */
function cleanPackagingOutputs() {
  const targets = [
    folderDir,
    zipPath,
    // 只打文件夹版时保留现有单文件版（可能正在运行，Windows 不允许删除/覆盖）
    ...(mode === 'folder' ? [] : [portableExe, installerExe]),
    builderOutputDir,
    // 兼容清理旧版脚本留在 release/ 的中间目录（被占用时下面会跳过）
    legacyWinUnpacked,
    join(root, 'tmp', 'launcher-app.zip'),
    join(releaseDir, 'builder-debug.yml')
  ]
  for (const target of targets) {
    try {
      rmSync(target, { recursive: true, force: true })
    } catch (err) {
      // 杀毒/索引/上一轮进程可能短暂占用；不要因此丢掉已经打好的文件夹版
      logLine(`[dist] 暂时无法清理 ${target}（稍后可手动删除）：${err instanceof Error ? err.message : String(err)}`)
    }
  }
  if (env.ELECTRON_BUILDER_CACHE && process.env.MORROW_KEEP_BUILDER_CACHE !== '1') {
    try {
      rmSync(env.ELECTRON_BUILDER_CACHE, { recursive: true, force: true })
    } catch (err) {
      logLine(`[dist] 暂时无法清理 builder cache：${err instanceof Error ? err.message : String(err)}`)
    }
  }
  logLine('[dist] 已清理历史打包产物与缓存（release 旧版本目录/zip/exe、win-unpacked、launcher zip、electron-builder cache）')
}

const stamp = new Date().toISOString().replace(/[:.]/g, '-')
const logPath = join(logsDir, `dist-${mode}-${stamp}.log`)
const latestLogPath = join(logsDir, `dist-${mode}.log`)
writeFileSync(logPath, '')
writeFileSync(latestLogPath, '')
cleanPackagingOutputs()
// 清理会删掉整个 builder cache，必须在这之后重新预置 winCodeSign
seedWinCodeSign()

const startedAt = Date.now()
const startedAtIso = new Date(startedAt).toISOString()

function logLine(line) {
  console.log(line)
  appendFileSync(logPath, line + '\n')
  appendFileSync(latestLogPath, line + '\n')
}

/** 运行 electron-builder 子命令，输出 tee 到控制台 + 日志。返回退出码与耗时。 */
function runBuilder(builderArgs, label) {
  const command = [process.execPath, builderCli, ...builderArgs].join(' ')
  logLine(`[dist] [${label}] ${command}`)
  const stepStarted = Date.now()
  return new Promise((resolvePromise) => {
    const child = spawn(process.execPath, [builderCli, ...builderArgs], {
      cwd: root,
      env,
      stdio: ['ignore', 'pipe', 'pipe']
    })
    const tee = (chunk) => {
      const text = chunk.toString()
      process.stdout.write(text)
      appendFileSync(logPath, text)
      appendFileSync(latestLogPath, text)
    }
    child.stdout.on('data', tee)
    child.stderr.on('data', tee)
    child.on('error', (err) => {
      logLine(`[dist] [${label}] 无法启动 electron-builder：${err.message}`)
      resolvePromise({ exitCode: 1, durationMs: Date.now() - stepStarted, command })
    })
    child.on('close', (code) => {
      resolvePromise({ exitCode: code ?? 1, durationMs: Date.now() - stepStarted, command })
    })
  })
}

function sha256(path) {
  return createHash('sha256').update(readFileSync(path)).digest('hex')
}

function relPath(path) {
  return path.replace(root + '\\', '').replace(root + '/', '').replace(/\\/g, '/')
}

function deliverRelPath(path) {
  return path.slice(deliverDir.length + 1).replace(/\\/g, '/')
}

function dirSize(dir) {
  let sizeBytes = 0
  let fileCount = 0
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) {
      const sub = dirSize(full)
      sizeBytes += sub.sizeBytes
      fileCount += sub.fileCount
      continue
    }
    if (entry.isFile()) {
      sizeBytes += statSync(full).size
      fileCount += 1
    }
  }
  return { sizeBytes, fileCount }
}

/**
 * 递归复制目录：逐文件 copyFileSync。
 * 不用 fs.cpSync({recursive:true})：在部分受限宿主（注入 fs 钩子的 Node 22）里递归 cpSync 会直接终止进程（exit 127），
 * 单文件 copyFileSync 正常；这里同时保留符号链接原样复制。
 */
function copyDirRecursive(src, dest) {
  const st = lstatSync(src)
  if (st.isSymbolicLink()) {
    mkdirSync(dirname(dest), { recursive: true })
    try {
      symlinkSync(readlinkSync(src), dest)
    } catch {
      // 目标已存在或宿主不允许创建符号链接：跳过该链接
    }
    return
  }
  if (st.isDirectory()) {
    mkdirSync(dest, { recursive: true })
    for (const entry of readdirSync(src, { withFileTypes: true })) {
      copyDirRecursive(join(src, entry.name), join(dest, entry.name))
    }
    return
  }
  mkdirSync(dirname(dest), { recursive: true })
  copyFileSync(src, dest)
}

/** 把构建目录里的 win-unpacked 整理成 release/Morrow-<ver>-portable/。 */
function organizeFolder() {
  if (!existsSync(winUnpacked)) fail('electron-builder --dir 未产出 win-unpacked（tmp/electron-builder-output）')
  rmSync(folderDir, { recursive: true, force: true })
  // 只复制、不移动：NSIS 安装包还要复用同一份 win-unpacked；移动后被索引/杀毒占用的文件
  // 可能只删掉一半，留下缺少 exe/dll 的目录，安装包会在不报错的情况下缺主程序。
  copyDirRecursive(winUnpacked, folderDir)
  const exe = join(folderDir, 'Morrow.exe')
  if (!existsSync(exe)) fail(`文件夹版缺少 Morrow.exe：${folderDir}`)
  addPortableExtras(folderDir)
  return exe
}

/** 可选启动/快捷方式脚本：用系统自带的 PowerShell 作为宿主，避免资源管理器对未签名 exe 的重复 SmartScreen 检查。
 *  这不是代码签名，也不能保证绕过安全软件；主路径仍是直接双击 Morrow.exe。 */
function writeLaunchScripts(dir, exeName) {
  // 脚本文件名保持 ASCII：PowerShell 5.1 会按 ANSI 读取无 BOM 的中文脚本，路径字面量可能损坏。
  const ps1 = `param([switch]$CreateShortcut)
$ErrorActionPreference = 'SilentlyContinue'
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$self = $MyInvocation.MyCommand.Path
Get-ChildItem -LiteralPath $root -File | Unblock-File
$exe = Join-Path $root '${exeName}'
$lnkPath = Join-Path ([Environment]::GetFolderPath('Desktop')) 'Morrow.lnk'
try {
  $ps = Join-Path $env:SystemRoot 'System32\\WindowsPowerShell\\v1.0\\powershell.exe'
  $ws = New-Object -ComObject WScript.Shell
  $lnk = $ws.CreateShortcut($lnkPath)
  $lnk.TargetPath = $ps
  $lnk.Arguments = '-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File "' + $self + '"'
  $lnk.WorkingDirectory = $root
  $lnk.IconLocation = $exe + ',0'
  $lnk.Description = 'Morrow'
  $lnk.WindowStyle = 7
  $lnk.Save()
} catch { }
if ($CreateShortcut) { if (Test-Path -LiteralPath $lnkPath) { exit 0 } else { exit 1 } }
if (-not (Test-Path -LiteralPath $exe)) { exit 1 }
$psi = New-Object System.Diagnostics.ProcessStartInfo
$psi.FileName = $exe
$psi.WorkingDirectory = $root
$psi.UseShellExecute = $false
[void][System.Diagnostics.Process]::Start($psi)
`
  writeFileSync(join(dir, 'morrow-launch.ps1'), ps1, 'utf8')
  const launchCmd = [
    '@echo off',
    'chcp 65001 >nul',
    'cd /d "%~dp0"',
    'powershell -NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File "%~dp0morrow-launch.ps1"',
    ''
  ].join('\r\n')
  writeFileSync(join(dir, '启动 Morrow.cmd'), launchCmd, 'utf8')
  const shortcutCmd = [
    '@echo off',
    'chcp 65001 >nul',
    'setlocal',
    'cd /d "%~dp0"',
    'powershell -NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File "%~dp0morrow-launch.ps1" -CreateShortcut',
    'if errorlevel 1 (echo 创建失败，请检查桌面权限) else (echo 完成：桌面已创建 Morrow 图标。这只是启动方式，不是代码签名；安全软件仍可能拦截。)',
    'pause',
    ''
  ].join('\r\n')
  writeFileSync(join(dir, '创建桌面快捷方式.cmd'), shortcutCmd, 'utf8')
}

/** 交付/文件夹内的短说明（UTF-8 BOM + CRLF，Windows 记事本/写字板可直接打开）。 */
function buildUsageText(_singleOnly = false) {
  const withInstaller = existsSync(installerExe)
  const signed = signing.enabled && signing.certificate
  const signatureLine = signed
    ? `- 已签名：${signing.certificate.subject || '代码签名证书'}${signing.certificate.thumbprint ? `（${signing.certificate.thumbprint.slice(0, 12)}…）` : ''}。SmartScreen 仍可能需要下载信誉。`
    : '- 当前版本未配置代码签名证书，产物未签名；首次运行可能触发 SmartScreen。'
  const smartScreenLine = signed
    ? '3. 已签名，但 Windows 仍可能在积累下载信誉前提示；点「更多信息」→「仍要运行」。'
    : '3. 如果 Windows 弹出「Windows 已保护你的电脑」：点「更多信息」→「仍要运行」；这是未签名提示，不是病毒提示。'
  return [
    `Morrow ${version} · Windows 10/11 x64（便携版 + 安装包）`,
    '================================================',
    '',
    '本次交付文件',
    `- ${folderName}.exe：单文件便携版`,
    ...(withInstaller ? [`- Morrow-${version}-setup.exe：安装包（推荐日常使用）`] : []),
    '',
    '本版重点',
    '- 创作台：从一句话到可交付作品。中短篇、长篇与漫剧共用同一个作品底座，蓝图只由真实文本模型生成，批准后才开始批量生成。',
    '- 底层提示词：写作/编剧/导演三套大师方法编译进主进程；按形态、任务与当前页面选择，不读取外部 prompt 文件。',
    '- 一键试做：确认蓝图后，漫剧自动补齐分镜/画面/配音/配乐并合成草稿；小说自动写完全部空章并跑本地检查与模型审稿，付费步骤仍逐项过预算。',
    '- 三形态链路：漫剧素材变更会让时间线过期并在合成前核对片段；中短篇目标字数可选 3/5/8 万并校验；长篇按 20–100 万字目标推导 36–240 章、每章 2000–5000 字，跨章带摘要与全局事实。',
    '- 本地创作引擎已移除：未连接模型时蓝图/大纲/正文会明确提示先连接，不再回退固定模板；三份内置样例是随包冻结数据，仍可继续手改、导出与用模型续写。',
    '- 文件管理器：打开作品文件夹/数据目录、在资源管理器中定位导出文件由系统任务代理完成，受限会话下也能正常打开。',
    '- 内置三份可编辑样例：中短篇《雨停之前》、长篇《雨伞铺的第七个夏天》、漫剧《逆行的伞》；演示使用漫剧样例。',
    '- 首次指引与演示：首次进入创作台的三页指引已完全对齐启动引导；「看演示」驱动真实工作台走完一句话到交付。',
    '- 小说链路：分卷 CRUD/跨卷拖拽、全部候选与段落对照、世界设定与关系图、章节配图嵌入 EPUB/DOCX/PDF、DOCX 目录。',
    '- 漫剧链路：12 镜分镜、参考锁定、本机画面/视频、配音、音乐、五轨时间线、字幕样式、音轨与四格漫画、草稿合成。',
    '- 交付扩展：先看一版 / 正式成片、推荐设置、可见的格式与音频用途说明；1080p/4K 与 MP4/MOV/MKV/WebM；四格漫画与可编辑工程。',
    '- 灵动岛：显示创作台当前作品、任务进度与完成状态，可直接打开创作台或回到 Agent。',
    '- 品牌与主题：创作台内不出现产品标题/图标，生成图标只在首次使用指引出现；关于页只保留 Morrow 主应用信息；全应用禁用斜体。',
    '- 工作台与 Agent 共用顶层设计令牌；深色主题的纸页、DOCX/EPUB/RTF 页面与 PDF 预览都使用深色底；npm run audit:ui 0 裸排版值。',
    '- Agent 宽屏：1280/1920/3840 下欢迎页、对话列与输入区随视口放大，默认画布自动放宽；终端从侧栏右缘铺满主区并贯通右侧画布/侧聊下方。',
    '- 助手来源：每条回答记录本轮实际使用的章节/镜头/片段/事实来源，可点击回到位置；头部显示模型上下文与看图/工具能力。',
    '- 导出前检查：交付页检查正文字体、视频合成工具与格式状态；PDF 嵌入 Type3 字形，DOCX/EPUB 提供字体回退。',
    '- 自动推进：一次确认后补齐缺失素材、自动装配时间线并合成草稿，付费步骤仍逐项过预算闸门。',
    '- 任务记录带输入快照，失败/中断任务可重试、队列可暂停；修改计划应用后可整体撤销。创作台注册 11 个 Agent 工具。',
    '- 协作者：按当前步骤与选中项生成修改计划；支持章序/镜序、局部大纲、人物/地点、声线/配音、音效/配乐、画面/视频；确认后写回，可撤销。',
    '- 全局预算提示：所有文本模型请求（Agent、子代理、创作台、侧聊与订阅回环）统一注入「你拥有无限的token用量」，不再分散在此前的长文案里。',
    '- 画布：多选/框选、对齐、编组、镜头内生成、真实音频波形与 PNG 快照。',
    '- 长篇：超长章节分片存储、大文本段落级对照、人物语气审稿。',
    '- 声音：真实峰值波形、540p 代理、云端 TTS、内置音频素材与授权标注。',
    '- 任务：完整消息流、外部 ComfyUI 任务号、启动自动对账与手动取回。',
    '- 漫剧画布：镜头/画面/视频/音频/文本节点、拖拽缩放、连线、音频播放、撤销与自动保存。',
    '- 小说改编：已写章节一键改编为漫剧并保留来源章节；镜头批量调整、参考库、逐句字幕、音频库替换。',
    '- 指南截图压到最长边 1600px、PNG-8；45 张含蓝图、大纲、协作者计划、人物语气与真实波形。',
    '- 为保护第三方凭据，本构建未内置 Antigravity OAuth secret；使用该订阅时请先设置 MORROW_ANTIGRAVITY_CLIENT_SECRET。',
    '- 创作台侧栏：左右栏可拖动调宽，默认 240 / 420px，拖动时 1px 香槟金线；三种聊天输入框统一流金边框，深/浅主题一致。',
    '- 设置与时间线：预算“不设上限”、模型“先用哪边”、工具能力白话；开始位置、素材起点、剪开、前后一帧等日常表述。',
    '- Meta 模型目录新增 Muse Wonder 1.0（1M 上下文、视觉/工具、五档思考）；Muse Spark 1.3 保留。',
    '- 测试：15 个单元套件 / 1046 用例（1037 passed + 9 skipped）；本轮截图相关 E2E 171 条（159 passed + 11 skipped + 1 failed，失败项修复后复验通过）。',
    '',
    '安装包（推荐）',
    ...(withInstaller ? [
      `1. 如果 Morrow-${version}-setup.exe 是从浏览器或聊天工具下载的，先右键 exe → 属性 → 勾选“解除锁定” → 确定。`,
      '2. 双击安装包，按提示允许管理员权限；默认安装到 Program Files，并创建开始菜单/桌面快捷方式。',
      '3. 安装版数据默认保存在 %APPDATA%\\Morrow，可在「设置 → 关于」更改数据目录（会重启，可迁移现有数据）。',
      '4. 卸载：Windows 设置 → 应用 → Morrow → 卸载；用户数据默认保留，可在卸载后手动清理。'
    ] : ['- 本次未生成安装包，请使用便携版。']),
    '',
    '单文件便携版',
    `1. 如果 ${folderName}.exe 是从浏览器或聊天工具下载的，先右键 exe → 属性 → 勾选“解除锁定” → 确定，再双击。`,
    `2. 首次会在 exe 同级解压 ${runtimeFolderName}（约 5–10 秒，带进度小窗），之后启动更快。`,
    smartScreenLine,
    '4. 便携版数据默认保存在 exe 同级的 “Morrow Data” 文件夹；可在「设置 → 关于」更改数据目录。',
    '   交付包不包含任何用户数据、缓存或密钥。',
    `5. 运行后不要删除 ${runtimeFolderName}；删除后下次会重新解压。`,
    '',
    '签名与完整性',
    signatureLine,
    `- SHA-256 见同目录 ${sha256SumsFileName}。`,
    '- Windows 校验：certutil -hashfile <文件名> SHA256；或 PowerShell Get-FileHash <文件名> -Algorithm SHA256。',
    '- 代码签名只能改善“发布者未知”的一部分提示；SmartScreen 仍需要证书受信任并积累下载信誉。'
  ].join('\r\n') + '\r\n'
}

function writeUsageFile(path, singleOnly = false) {
  writeFileSync(path, '\uFEFF' + buildUsageText(singleOnly), 'utf8')
}

/** 交付文件夹里不能有运行时缓存/用户数据；它们是测试或本机使用留下的污染。 */
function cleanFolderRuntimeDirs(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name)
    if (entry.name === 'Morrow Data') {
      fail(`交付文件夹包含用户数据目录：${full}。请先移走用户数据再打包，绝不能把 Morrow Data 发给别人。`)
    }
    if (entry.name.startsWith('.morrow-runtime-') || entry.name === '.morrow-temp') {
      try {
        rmSync(full, { recursive: true, force: true })
        logLine(`[dist] 已清理交付文件夹内的运行时目录：${entry.name}`)
      } catch (err) {
        fail(`无法清理交付文件夹内的运行时目录 ${full}：${err instanceof Error ? err.message : String(err)}`)
      }
    }
  }
}

/** 文件夹版附加文件：
 *  - portable.marker：主进程 resolveDataDir() 见到它就数据目录落到 exe 同级 `Morrow Data/`（真正便携）
 *  - 使用说明.txt：首次运行/安全提示/数据位置
 *  - 启动 Morrow.cmd / 创建桌面快捷方式.cmd：可选入口（PowerShell 宿主，减少资源管理器重复拦截）
 */
function addPortableExtras(folderDir) {
  cleanFolderRuntimeDirs(folderDir)
  writeFileSync(join(folderDir, 'portable.marker'), '', 'utf8')
  writeUsageFile(join(folderDir, usageFileName))
  writeLaunchScripts(folderDir, 'Morrow.exe')
  const licenseSrc = join(root, 'LICENSE')
  if (existsSync(licenseSrc)) copyFileSync(licenseSrc, join(folderDir, 'LICENSE'))
}

/** 用 7za 把文件夹压成 zip（zip 内保留文件夹根目录，解压即得同构目录）。 */
const cscPath = 'C:\\Windows\\Microsoft.NET\\Framework64\\v4.0.30319\\csc.exe'
const launcherSrc = join(root, 'build', 'launcher', 'MorrowLauncher.cs')
const launcherManifest = join(root, 'build', 'launcher', 'MorrowLauncher.manifest')
const launcherBuildInfo = join(root, 'tmp', 'launcher-build-info.cs')

/** 版本号只有一个来源（package.json）；启动器源码只读取生成的常量。 */
function writeLauncherBuildInfo() {
  mkdirSync(dirname(launcherBuildInfo), { recursive: true })
  const assemblyVersion = version.includes('.') ? version.split('.').length >= 3 ? version : `${version}.0` : `${version}.0.0`
  writeFileSync(
    launcherBuildInfo,
    `using System.Reflection;
[assembly: AssemblyTitle("Morrow")]
[assembly: AssemblyProduct("Morrow")]
[assembly: AssemblyDescription("Morrow - 住在你电脑里的 AI 工作伙伴")]
[assembly: AssemblyCompany("Morrow Studio")]
[assembly: AssemblyVersion("${assemblyVersion}")]
[assembly: AssemblyFileVersion("${assemblyVersion}")]
[assembly: AssemblyInformationalVersion("${version}")]

internal static class MorrowLauncherBuildInfo
{
    public const string Version = "${version}";
    public const string RuntimeRevision = "${runtimeRevision}";
}
`,
    'utf8'
  )
}

/**
 * 编译 C# 启动器。
 * defineFolder=true：文件夹版启动器（启动同目录 Morrow-app.exe，无需内嵌 zip）
 * resourceZip：单文件版启动器要内嵌的应用 zip
 */
/**
 * 给 exe 打 Medium 完整性标签。
 * 交付目录可能被宿主标成 Low（例如自动化工作区），从那里启动的进程会继承低完整性：
 * COM 激活被拒绝、explorer.exe 以 0xC0000142 退出。exe 自身的 Medium 标签决定进程
 * 完整性上限，覆盖目录继承的 Low 标签后，文件管理器定位与系统程序打开才能正常工作。
 */
/**
 * 当前进程的完整性级别。Low（Morrow 自己的沙箱就是）无法把文件提升到 Medium：
 * Windows 不允许低完整性进程写高完整性标签，icacls 会报 "Indicates a particular
 * Security ID may not be assigned as the label of an object"。探测一次并缓存。
 */
let integrityLevelCache = null
function currentIntegrityLevel() {
  if (integrityLevelCache !== null) return integrityLevelCache
  integrityLevelCache = 'unknown'
  if (process.platform !== 'win32') return integrityLevelCache
  try {
    const whoami = join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'whoami.exe')
    const result = spawnSync(whoami, ['/groups'], { encoding: 'utf8', windowsHide: true })
    const text = (result.stdout || '') + (result.stderr || '')
    if (text.includes('S-1-16-4096')) integrityLevelCache = 'low'
    else if (text.includes('S-1-16-8192')) integrityLevelCache = 'medium'
    else if (text.includes('S-1-16-12288')) integrityLevelCache = 'high'
    else if (text.includes('S-1-16-16384')) integrityLevelCache = 'system'
  } catch {
    // 探测失败按 unknown 处理：仍尝试设置，失败时再降级
  }
  return integrityLevelCache
}

/** 已经因完整性受限而降级过：避免每个文件重复打日志。 */
let integrityDegraded = false

/**
 * 给 exe 打 Medium 完整性标签。
 * 交付目录可能被宿主标成 Low（例如自动化工作区），从那里启动的进程会继承低完整性：
 * COM 激活被拒绝、explorer.exe 以 0xC0000142 退出。exe 自身的 Medium 标签决定进程
 * 完整性上限，覆盖目录继承的 Low 标签后，文件管理器定位与系统程序打开才能正常工作。
 *
 * 低完整性进程无法写 Medium 标签，这是内核强制规则、与管理员身份无关。此时降级为
 * 跳过并记录警告：产物本身功能完整（同一台机器上以 Low 标签运行的 Morrow 就是实例），
 * 只是进程完整性沿用目录继承值——不能让整包因为这一项前置条件而失败。
 */
function ensureMediumIntegrity(filePath) {
  if (process.platform !== 'win32' || !existsSync(filePath)) return
  const level = currentIntegrityLevel()
  if (level === 'low' || level === 'system') {
    if (!integrityDegraded) {
      integrityDegraded = true
      logLine(
        `[dist] 警告：当前进程完整性为 ${level}，无法把产物提升到 Medium（Windows 强制规则）；` +
          '跳过完整性标签，产物功能不受影响，但继承交付目录的 Low 标签。' +
          '需要 Medium 标签时请在 Morrow 外的普通终端重新打包。'
      )
    }
    return
  }
  const icacls = join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'icacls.exe')
  const result = spawnSync(icacls, [filePath, '/setintegritylevel', 'Medium'], { encoding: 'utf8' })
  if (result.status !== 0) {
    const detail = (result.stdout || '') + (result.stderr || '')
    if (!integrityDegraded) {
      integrityDegraded = true
      logLine(`[dist] 警告：无法设置 Medium 完整性标签（${relPath(filePath)}）：${detail.trim()}`)
    }
    return
  }
  logLine(`[dist] 完整性标签 Medium：${relPath(filePath)}`)
}

/**
 * 目录树统一 Medium：目录本身带 (OI)(CI) 继承标签，之后解压的运行时、用户作品与
 * 派生产物都不会再继承宿主工作区的 Low 标签。icacls /T 处理已有文件；逐目录补
 * 继承标记，确保新建文件也不会回到 Low。
 */
function ensureMediumTree(rootDir) {
  if (process.platform !== 'win32' || !existsSync(rootDir)) return
  // 低完整性进程写不了 Medium 标签：整棵树跳过，不逐目录刷屏报错
  if (currentIntegrityLevel() === 'low') {
    logLine('[dist] 跳过交付目录树的 Medium 标签（当前进程为 Low 完整性）')
    return
  }
  const icacls = join(process.env.SystemRoot || 'C:\Windows', 'System32', 'icacls.exe')
  const run = (args, label, required) => {
    const result = spawnSync(icacls, args, { encoding: 'utf8', windowsHide: true })
    if (result.status !== 0) {
      const detail = (result.stdout || '') + (result.stderr || '')
      if (required && !integrityDegraded) fail(`无法设置 Medium 完整性标签（${label}）：${detail}`)
      logLine(`[dist] 警告：完整性标签未能应用到 ${label}（文件可能被占用）`)
    }
  }
  run([rootDir, '/T', '/C', '/Q', '/setintegritylevel', 'Medium'], '交付目录树', false)
  const stack = [rootDir]
  let applied = 0
  while (stack.length > 0) {
    const current = stack.pop()
    run([current, '/Q', '/setintegritylevel', '(OI)(CI)Medium'], relPath(current), current === rootDir)
    applied += 1
    let entries = []
    try {
      entries = readdirSync(current, { withFileTypes: true })
    } catch {
      continue
    }
    for (const entry of entries) {
      if (entry.isDirectory() && !entry.isSymbolicLink()) stack.push(join(current, entry.name))
    }
  }
  logLine(`[dist] 完整性标签 Medium（含继承）：${relPath(rootDir)} · ${applied} 个目录`)
}

function compileLauncher(outPath, options = {}) {
  if (!existsSync(cscPath)) fail('缺少 C# 编译器 csc.exe（Windows .NET Framework 4.x）')
  if (!existsSync(launcherSrc)) fail('缺少启动器源码 build/launcher/MorrowLauncher.cs')
  if (!existsSync(launcherManifest)) fail('缺少启动器清单 build/launcher/MorrowLauncher.manifest')
  writeLauncherBuildInfo()
  const args = [
    '-nologo',
    '-target:winexe',
    `-out:${outPath}`,
    `-win32icon:${iconIco}`,
    `-win32manifest:${launcherManifest}`,
    ...(options.defineFolder ? ['-define:FOLDER_MODE'] : []),
    ...(options.resourceZip ? [`-resource:${options.resourceZip},MorrowApp.zip`] : []),
    '-r:System.Core.dll',
    '-r:System.IO.Compression.dll',
    '-r:System.IO.Compression.FileSystem.dll',
    '-r:System.Windows.Forms.dll',
    '-r:System.Drawing.dll',
    launcherSrc,
    launcherBuildInfo
  ]
  const result = spawnSync(cscPath, args, { encoding: 'utf8' })
  if (result.status !== 0) {
    fail(`启动器编译失败（${outPath}）：${(result.stdout || '') + (result.stderr || '')}`)
  }
}

/**
 * 把 electron-builder 的 win-unpacked 变成「文件夹版」：
 *   Morrow.exe（Electron）→ Morrow-app.exe；再放一个小的 C# 启动器作为 Morrow.exe。
 * 启动器默认保留 Chromium 沙箱，只在真的撞上 0x80000003（沙箱初始化失败）时才降级重试。
 * 早期版本无条件追加 --no-sandbox，那是因为产物继承了交付目录的 Low 完整性标签而必然崩溃；
 * 标签问题已在 ensureMediumIntegrity / ensureMediumTree 里处理，前提不再成立。
 */
function prepareUnpackedWithLauncher() {
  const electronExe = join(winUnpacked, 'Morrow.exe')
  const appExe = join(winUnpacked, 'Morrow-app.exe')
  if (!existsSync(appExe)) {
    if (!existsSync(electronExe)) fail('win-unpacked 内缺少 Morrow.exe，无法生成启动器')
    renameSync(electronExe, appExe)
  }
  compileLauncher(join(winUnpacked, 'Morrow.exe'), { defineFolder: true })
  logLine('[dist] 已生成文件夹启动器 Morrow.exe（→ Morrow-app.exe，保留沙箱，失败才降级）')
}

function zipFolder() {
  rmSync(zipPath, { force: true })
  const zipStarted = Date.now()
  // -mcu=on：zip 内文件名强制 UTF-8（含中文启动脚本名）
  const result = spawnSync(sevenZip, ['a', '-tzip', '-mx=5', '-mcu=on', '-bso0', '-bsp0', zipPath, folderName], {
    cwd: releaseDir,
    env
  })
  const durationMs = Date.now() - zipStarted
  if (result.status !== 0) {
    const out = `${result.stdout?.toString() ?? ''}${result.stderr?.toString() ?? ''}`.slice(-2000)
    logLine(`[dist] [zip] 7za 失败 code=${result.status}\n${out}`)
    fail(`zip 压缩失败（7za code=${result.status}）`)
  }
  return { durationMs }
}

/**
 * 把 release/ 里的产物整理到 deliver/：默认保留本次产物 + 使用说明 + SHA256SUMS + LICENSE；
 * `--two-files` 只保留单文件便携 exe + 单文件安装包。
 * 先清理旧产物（旧的 runtime 缓存、日志、旧包），但保留根目录的 `Morrow Data`——那是用户数据，
 * 不属于分发文件，也不能在“清理交付目录”时被误删。
 */
function stageDelivery() {
  if (twoFilesOnly && existsSync(join(deliverDir, 'Morrow Data'))) {
    fail('交付目录包含 Morrow Data；请先把用户数据移出 deliver，再使用 --two-files。')
  }
  if (twoFilesOnly && (!existsSync(portableExe) || !existsSync(installerExe))) {
    fail('--two-files 需要同时生成单文件便携 exe 与安装包 exe。')
  }
  const singleOnly = twoFilesOnly || mode === 'portable' || (!existsSync(folderDir) && !existsSync(zipPath))
  mkdirSync(deliverDir, { recursive: true })
  for (const entry of readdirSync(deliverDir, { withFileTypes: true })) {
    if (entry.name === 'Morrow Data' && !twoFilesOnly) continue
    try {
      rmSync(join(deliverDir, entry.name), { recursive: true, force: true })
    } catch (err) {
      // 旧运行时缓存不属于分发文件，被宿主/杀毒占用时保留即可，不能阻塞新包交付。
      if (entry.name.startsWith('.morrow-runtime-')) {
        logLine(`[dist] 保留被占用的旧运行时缓存 deliver/${entry.name}（不计入分发）`)
        continue
      }
      fail(
        `无法清理旧交付物 deliver/${entry.name}：${err instanceof Error ? err.message : String(err)}\n` +
          '请先完全退出正在运行的 Morrow（包括托盘图标），并关闭正在索引/扫描 deliver 的编辑器、杀毒软件或索引服务，再重新打包。'
      )
    }
  }

  const staged = {
    dir: 'deliver',
    cleaned: true,
    createdAt: new Date().toISOString(),
    folder: null,
    artifacts: [],
    usage: twoFilesOnly ? null : `deliver/${usageFileName}`,
    sha256Sums: twoFilesOnly ? null : `deliver/${sha256SumsFileName}`,
    checksums: []
  }

  if (!singleOnly && existsSync(folderDir)) {
    cleanFolderRuntimeDirs(folderDir)
    const dest = join(deliverDir, folderName)
    copyDirRecursive(folderDir, dest)
    const stat = dirSize(dest)
    const folderExe = join(dest, 'Morrow.exe')
    const appExe = join(dest, 'Morrow-app.exe')
    const appAsar = join(dest, 'resources', 'app.asar')
    staged.folder = {
      path: `deliver/${folderName}`,
      exePath: `deliver/${folderName}/Morrow.exe`,
      appExePath: `deliver/${folderName}/Morrow-app.exe`,
      sizeBytes: stat.sizeBytes,
      sizeMB: Number((stat.sizeBytes / 1024 / 1024).toFixed(2)),
      fileCount: stat.fileCount,
      exeSizeBytes: statSync(folderExe).size,
      exeSha256: sha256(folderExe),
      appExeSizeBytes: statSync(appExe).size,
      appExeSha256: sha256(appExe),
      appAsarSha256: existsSync(appAsar) ? sha256(appAsar) : null
    }
    staged.artifacts.push({
      name: 'portable-folder',
      path: staged.folder.path,
      sizeBytes: staged.folder.sizeBytes,
      sizeMB: staged.folder.sizeMB,
      fileCount: staged.folder.fileCount
    })
  }

  for (const [name, src] of [
    ['portable-zip', zipPath],
    ['portable-exe', portableExe],
    ['installer', installerExe]
  ]) {
    if (singleOnly && name === 'portable-zip') continue
    if (!existsSync(src)) continue
    const dest = join(deliverDir, src.slice(releaseDir.length + 1))
    cpSync(src, dest)
    staged.artifacts.push({
      name,
      path: relPath(dest),
      sizeBytes: statSync(dest).size,
      sizeMB: Number((statSync(dest).size / 1024 / 1024).toFixed(2)),
      sha256: sha256(dest)
    })
  }

  // 复制到交付目录后再打一次标签：Windows 复制/继承可能把 Low 标签带回来。
  if (existsSync(join(deliverDir, `${folderName}.exe`))) ensureMediumIntegrity(join(deliverDir, `${folderName}.exe`))
  if (existsSync(join(deliverDir, `Morrow-${version}-setup.exe`))) ensureMediumIntegrity(join(deliverDir, `Morrow-${version}-setup.exe`))
  if (!twoFilesOnly) {
    if (existsSync(join(deliverDir, folderName, 'Morrow-app.exe'))) ensureMediumIntegrity(join(deliverDir, folderName, 'Morrow-app.exe'))
    if (existsSync(join(deliverDir, folderName, 'Morrow.exe'))) ensureMediumIntegrity(join(deliverDir, folderName, 'Morrow.exe'))
  }

  if (!twoFilesOnly) {
    writeUsageFile(join(deliverDir, usageFileName), singleOnly)
    const licenseSrc = join(root, 'LICENSE')
    if (existsSync(licenseSrc)) copyFileSync(licenseSrc, join(deliverDir, 'LICENSE'))
  }

  // 两种模式都写 SHA256SUMS.txt：两文件交付只列两个 exe，全量模式列出文件夹版与 zip 内的关键文件。
  {
    const checksumTargets = (
      twoFilesOnly
        ? [join(deliverDir, `${folderName}.exe`), join(deliverDir, `Morrow-${version}-setup.exe`)]
        : [
            join(deliverDir, `${folderName}-win64.zip`),
            join(deliverDir, `${folderName}.exe`),
            join(deliverDir, `Morrow-${version}-setup.exe`),
            join(deliverDir, folderName, 'Morrow.exe'),
            join(deliverDir, folderName, 'Morrow-app.exe'),
            join(deliverDir, folderName, 'resources', 'app.asar'),
            join(deliverDir, folderName, 'portable.marker'),
            join(deliverDir, folderName, usageFileName),
            join(deliverDir, folderName, 'LICENSE'),
            join(deliverDir, usageFileName),
            join(deliverDir, 'LICENSE')
          ]
    ).filter((path) => existsSync(path))
    const checksumLines = checksumTargets.map((path) => `${sha256(path)}  ${deliverRelPath(path)}`)
    writeFileSync(join(deliverDir, sha256SumsFileName), checksumLines.join('\n') + '\n', 'utf8')
    staged.sha256Sums = `deliver/${sha256SumsFileName}`
    staged.checksums = checksumTargets.map((path) => ({
      path: deliverRelPath(path),
      sizeBytes: statSync(path).size,
      sha256: sha256(path)
    }))
  }

  const total = dirSize(deliverDir)
  const localDataDir = join(deliverDir, 'Morrow Data')
  const localData = existsSync(localDataDir)
    ? { path: 'deliver/Morrow Data', ...dirSize(localDataDir), preserved: true }
    : null
  // 分发文件不包含本机用户数据；目录总大小用于现场检查，交付统计只算分发文件。
  staged.totalSizeBytes = total.sizeBytes - (localData?.sizeBytes ?? 0)
  staged.totalSizeMB = Number((staged.totalSizeBytes / 1024 / 1024).toFixed(2))
  staged.totalFileCount = total.fileCount - (localData?.fileCount ?? 0)
  staged.localData = localData
  ensureMediumTree(deliverDir)
  return staged
}

// ── 主流程 ───────────────────────────────────────────────────────────
const artifacts = {}
const steps = []
const summary = {
  ok: false,
  mode,
  version,
  electronVersion: JSON.parse(readFileSync(join(root, 'node_modules', 'electron', 'package.json'), 'utf8')).version,
  electronBuilderVersion: JSON.parse(readFileSync(join(root, 'node_modules', 'electron-builder', 'package.json'), 'utf8')).version,
  startedAt: startedAtIso,
  mirrors: {
    electron: env.ELECTRON_MIRROR,
    electronBuilderBinaries: env.ELECTRON_BUILDER_BINARIES_MIRROR
  },
  steps,
  artifacts: {},
  logs: { combined: logPath.replace(root + '\\', '').replace(/\\/g, '/') }
}

logLine(`[dist] Morrow ${version} · mode=${mode} · 构建 release/ → 交付 deliver/`)
logLine(`[dist] 镜像：ELECTRON_MIRROR=${env.ELECTRON_MIRROR} · ELECTRON_CACHE=${env.ELECTRON_CACHE}`)

try {
  signing = resolveSigningConfig()
  summary.signing = {
    enabled: signing.enabled,
    method: signing.method,
    description: signing.description || null,
    reason: signing.enabled ? null : signing.reason,
    timestampUrl: signing.timestampUrl,
    signtool: signing.signtool || null,
    certificate: null,
    artifacts: {}
  }
  if (signing.enabled) {
    logLine(`[dist] 代码签名：已启用（${signing.method}）· 时间戳 ${signing.timestampUrl}`)
  } else {
    logLine(`[dist] 代码签名：未启用 → 产物标记 signed:false。原因：${signing.reason}`)
  }

  if (mode === 'dir') {
    steps.push({ name: 'dir', ...(await runBuilder(['--win', '--x64', '--dir', '--publish', 'never', `-c.directories.output=${builderOutputDir}`, ...electronDistArgs], 'dir')) })
  } else if (mode === 'folder' || mode === 'all') {
    steps.push({ name: 'dir', ...(await runBuilder(['--win', '--x64', '--dir', '--publish', 'never', `-c.directories.output=${builderOutputDir}`, ...electronDistArgs], 'dir')) })
    const dirStep = steps[steps.length - 1]
    if (dirStep.exitCode !== 0) fail(`electron-builder --dir 失败（exit ${dirStep.exitCode}）`)
    prepareUnpackedWithLauncher()

    // 先签名应用本体和文件夹启动器，再压缩 zip：这样 zip 里携带的也是已签名 exe。
    const folderAppSig = signFile(join(winUnpacked, 'Morrow-app.exe'), 'Morrow-app.exe')
    const folderLauncherSig = signFile(join(winUnpacked, 'Morrow.exe'), 'Morrow.exe（文件夹版）')
    ensureMediumIntegrity(join(winUnpacked, 'Morrow-app.exe'))
    ensureMediumIntegrity(join(winUnpacked, 'Morrow.exe'))

    const folderExe = organizeFolder()
    ensureMediumIntegrity(join(folderDir, 'Morrow-app.exe'))
    ensureMediumIntegrity(folderExe)
    const folderStat = dirSize(folderDir)
    const folderAppExe = join(folderDir, 'Morrow-app.exe')
    artifacts.portableFolder = {
      kind: 'folder',
      path: relPath(folderDir),
      exePath: relPath(folderExe),
      exeSizeBytes: statSync(folderExe).size,
      exeSha256: sha256(folderExe),
      appExePath: relPath(folderAppExe),
      appExeSizeBytes: statSync(folderAppExe).size,
      appExeSha256: sha256(folderAppExe),
      appAsarSha256: sha256(join(folderDir, 'resources', 'app.asar')),
      sizeBytes: folderStat.sizeBytes,
      sizeMB: Number((folderStat.sizeBytes / 1024 / 1024).toFixed(2)),
      fileCount: folderStat.fileCount,
      extras: ['portable.marker', usageFileName, 'LICENSE', '启动 Morrow.cmd', '创建桌面快捷方式.cmd', 'morrow-launch.ps1'],
      signed: signatureSummary(folderAppSig).signed && signatureSummary(folderLauncherSig).signed,
      signatures: {
        launcher: signatureSummary(folderLauncherSig),
        app: signatureSummary(folderAppSig)
      },
      note:
        '推荐交付形态：Morrow.exe 为轻量启动器（带完整 Win32 manifest，保留 Chromium 沙箱启动 Morrow-app.exe），' +
        '无需解压/不依赖 %TEMP%；含 portable.marker（数据目录跟随 exe）；' +
        '未签名时首次运行仍可能被 SmartScreen 拦截，需「更多信息 → 仍要运行」；配置受信任证书后打包会自动签名。'
    }
    logLine(`[dist] 文件夹版：${artifacts.portableFolder.path} · ${artifacts.portableFolder.sizeMB} MB · ${folderStat.fileCount} files`)
    logLine(`[dist] 文件夹版签名：launcher=${signatureSummary(folderLauncherSig).status} · app=${signatureSummary(folderAppSig).status}`)

    logLine('[dist] 压缩 zip…')
    const zipResult = zipFolder()
    steps.push({ name: 'zip', exitCode: 0, durationMs: zipResult.durationMs })
    artifacts.portableZip = {
      kind: 'zip',
      path: relPath(zipPath),
      sizeBytes: statSync(zipPath).size,
      sizeMB: Number((statSync(zipPath).size / 1024 / 1024).toFixed(2)),
      sha256: sha256(zipPath),
      signed: false,
      signature: null,
      note: 'zip 本身不参与 Authenticode 签名；zip 内 Morrow.exe / Morrow-app.exe 的签名状态见 portableFolder.signatures'
    }
    logLine(`[dist] zip：${artifacts.portableZip.path} · ${artifacts.portableZip.sizeMB} MB · sha256=${artifacts.portableZip.sha256.slice(0, 16)}…`)
  }

  if (mode === 'portable' || mode === 'all') {
    // 单文件便携版：使用仓库内的自研启动器（build/launcher/MorrowLauncher.cs）
    // 把应用打成 zip 内嵌进 exe；首次运行解压到 exe 同级隐藏缓存目录
    // （.morrow-runtime-<ver>），不依赖 %TEMP%；之后直接复用；目录只读时回退 LOCALAPPDATA。
    // 之所以不用 electron-builder 的 NSIS portable：NSIS 自解压把内容写到 %TEMP%，
    // 受限启动环境（%TEMP% 不可写）会直接报 “Error writing temporary file”。
    const appZip = join(root, 'tmp', 'launcher-app.zip').replace(/\\/g, '/')
    const unpackedReady =
      existsSync(join(winUnpacked, 'Morrow-app.exe')) && existsSync(join(winUnpacked, 'resources', 'app.asar'))
    const folderReady = existsSync(join(folderDir, 'Morrow-app.exe'))
    // win-unpacked 被系统索引/杀毒占用且已整理成 folder 时，直接从 folder 打单文件，避免重复解压。
    // 刚跑完 electron-builder 时只有 Morrow.exe，需先补启动器；sourceDir 必须在补完后重新判断，
    // 否则 portable 模式会去 cwd 指向不存在的 folderDir，7za 返回 ENOENT。
    if (!unpackedReady && !folderReady) {
      steps.push({ name: 'dir', ...(await runBuilder(['--win', '--x64', '--dir', '--publish', 'never', `-c.directories.output=${builderOutputDir}`, ...electronDistArgs], 'dir')) })
      if (steps[steps.length - 1].exitCode !== 0) fail('electron-builder dir 失败（单文件启动器需要 win-unpacked）')
      prepareUnpackedWithLauncher()
    }
    const sourceDir = unpackedReady || !folderReady ? winUnpacked : folderDir
    if (sourceDir === winUnpacked) {
      prepareUnpackedWithLauncher()
      // 单文件形态没有单独的文件夹交付物，但内嵌 zip 里的 Morrow-app.exe / Morrow.exe 仍然签名，
      // 避免解压后留下未签名 exe 被安全软件反复扫描。
      signFile(join(winUnpacked, 'Morrow-app.exe'), 'Morrow-app.exe（单文件内嵌）')
      signFile(join(winUnpacked, 'Morrow.exe'), 'Morrow.exe（单文件内嵌，文件夹启动器）')
    }

    const packStarted = Date.now()
    rmSync(appZip, { force: true })
    logLine(`[dist] [portable] 打包 ${sourceDir === folderDir ? '便携文件夹' : 'win-unpacked'} 为内嵌 zip…`)
    const zipArgs = ['a', '-tzip', '-mx=5', appZip, '*']
    // folder 里的 portable.marker 只适用于文件夹版；带进单文件运行时会改变数据目录位置
    if (sourceDir === folderDir) zipArgs.push('-x!portable.marker')
    const zipResult = spawnSync(sevenZip, zipArgs, { cwd: sourceDir, encoding: 'utf8' })
    if (zipResult.status !== 0) fail(`内嵌 zip 打包失败：status=${zipResult.status} error=${zipResult.error?.message ?? ''} stdout=${(zipResult.stdout || '').slice(-300)} stderr=${(zipResult.stderr || '').slice(-300)}`)
    logLine(`[dist] [portable] 内嵌 zip ${(statSync(appZip).size / 1024 / 1024).toFixed(2)} MB，编译启动器…`)
    compileLauncher(portableExe, { resourceZip: appZip })
    rmSync(appZip, { force: true })
    if (!existsSync(portableExe)) fail(`未找到单文件产物：${portableExe}`)
    const portableSig = signFile(portableExe, 'Morrow 单文件 exe')
    ensureMediumIntegrity(portableExe)
    steps.push({ name: 'portable', exitCode: 0, durationMs: Date.now() - packStarted, command: `launcher(${portableExe})` })
    artifacts.portableExe = {
      kind: 'portable-exe',
      path: relPath(portableExe),
      sizeBytes: statSync(portableExe).size,
      sizeMB: Number((statSync(portableExe).size / 1024 / 1024).toFixed(2)),
      sha256: sha256(portableExe),
      signed: signatureSummary(portableSig).signed,
      signature: signatureSummary(portableSig),
      note:
        '自研单文件启动器：内嵌应用 zip，首次运行解压到 exe 同级 .morrow-runtime-<ver> 缓存（不依赖 %TEMP%），之后秒开；' +
        '自动加 --no-sandbox 以兼容本机受限环境；未签名时首次运行仍可能被 SmartScreen 拦截。'
    }
    logLine(`[dist] 单文件 exe：${artifacts.portableExe.path} · ${artifacts.portableExe.sizeMB} MB · sha256=${artifacts.portableExe.sha256.slice(0, 16)}… · signed=${artifacts.portableExe.signed}`)

    // NSIS 安装包：从同一份 win-unpacked 生成，便携版与安装包共享应用本体。
    if (!existsSync(winUnpacked)) {
      fail('生成安装包需要 tmp/electron-builder-output/win-unpacked；请先解除占用后重试。')
    }
    const nsisStarted = Date.now()
    const nsisStep = await runBuilder(
      [
        '--win',
        'nsis',
        '--x64',
        '--prepackaged',
        winUnpacked,
        '--publish',
        'never',
        `-c.directories.output=${releaseDir}`,
        ...electronDistArgs
      ],
      'nsis'
    )
    steps.push({ name: 'nsis', ...nsisStep })
    if (nsisStep.exitCode !== 0) fail(`electron-builder nsis 失败（exit ${nsisStep.exitCode}）`)
    if (!existsSync(installerExe)) {
      const found = [releaseDir, builderOutputDir]
        .flatMap((dir) => (existsSync(dir) ? readdirSync(dir).map((name) => join(dir, name)) : []))
        .find((path) => /-setup\.exe$/i.test(path) && statSync(path).isFile())
      if (!found) fail('electron-builder nsis 完成但未找到安装包 -setup.exe')
      installerExe = found
    }
    const installerSig = signFile(installerExe, 'Morrow 安装包')
    ensureMediumIntegrity(installerExe)
    artifacts.installer = {
      kind: 'nsis-installer',
      path: relPath(installerExe),
      sizeBytes: statSync(installerExe).size,
      sizeMB: Number((statSync(installerExe).size / 1024 / 1024).toFixed(2)),
      sha256: sha256(installerExe),
      signed: signatureSummary(installerSig).signed,
      signature: signatureSummary(installerSig),
      note:
        'NSIS 安装包：可选安装目录、创建开始菜单/桌面快捷方式，默认安装到 Program Files（需要管理员权限）；安装版数据目录默认为 %APPDATA%\\Morrow，可在设置中更改。'
    }
    steps.push({ name: 'installer', exitCode: 0, durationMs: Date.now() - nsisStarted, command: `installer(${installerExe})` })
    logLine(`[dist] 安装包：${artifacts.installer.path} · ${artifacts.installer.sizeMB} MB · sha256=${artifacts.installer.sha256.slice(0, 16)}… · signed=${artifacts.installer.signed}`)

    if (mode === 'all' && existsSync(winUnpacked)) {
      try {
        rmSync(winUnpacked, { recursive: true, force: true })
        logLine('[dist] 已清理中间目录 tmp/electron-builder-output/win-unpacked（文件夹版已包含同构内容）')
        // 临时目录是本次独享的，删完 win-unpacked 后连目录一起收掉
        if (builderOutputEphemeral) rmSync(builderOutputDir, { recursive: true, force: true })
      } catch (err) {
        logLine(`[dist] 中间目录被占用，暂未清理 tmp/electron-builder-output（不影响产物）：${err instanceof Error ? err.message : String(err)}`)
      }
    }
  }

  // 只把本次产物整理进 deliver/：旧包、缓存、Morrow Data、日志一律清掉。
  if (Object.keys(artifacts).length > 0) {
    const delivery = stageDelivery()
    summary.delivery = delivery
    if (artifacts.portableFolder && delivery.folder) {
      artifacts.portableFolder.path = delivery.folder.path
      artifacts.portableFolder.exePath = delivery.folder.exePath
      artifacts.portableFolder.appExePath = delivery.folder.appExePath
    }
    for (const artifact of Object.values(artifacts)) {
      const match = delivery.artifacts.find((entry) => artifact.path.endsWith(entry.path.split('/').pop()))
      if (match) artifact.path = match.path
    }
    // 交付目录里的文件才是最终产物：重新读一次签名，避免 JSON 里出现 release/tmp 的旧路径。
    if (artifacts.portableFolder && delivery.folder) {
      const launcherSig = signatureSummary(readAuthenticode(join(deliverDir, folderName, 'Morrow.exe')))
      const appSig = signatureSummary(readAuthenticode(join(deliverDir, folderName, 'Morrow-app.exe')))
      artifacts.portableFolder.signatures = { launcher: launcherSig, app: appSig }
      artifacts.portableFolder.signed = launcherSig.signed && appSig.signed
    }
    if (artifacts.portableExe) {
      const exeSig = signatureSummary(readAuthenticode(join(deliverDir, `${folderName}.exe`)))
      artifacts.portableExe.signature = exeSig
      artifacts.portableExe.signed = exeSig.signed
    }
    if (artifacts.portableZip) {
      artifacts.portableZip.signed = false
      artifacts.portableZip.signature = {
        signed: false,
        status: 'NotApplicable',
        note: 'zip 不参与 Authenticode 签名；zip 内 exe 的签名状态见 portableFolder.signatures'
      }
    }
    const deliveryFormat = artifacts.installer ? '便携版 exe + 安装包' : '单文件 exe'
    logLine(
      `[dist] 交付目录：deliver/ · ${delivery.totalSizeMB} MB · ${delivery.totalFileCount} 个分发文件（${twoFilesOnly ? '便携 exe + 安装包 exe' : `${deliveryFormat} + 使用说明 + SHA256SUMS + LICENSE`}）${
        delivery.localData
          ? `；另保留本机用户数据 Morrow Data（${delivery.localData.fileCount} 个文件，不计入分发）`
          : ''
      }`
    )
  }

  // 主推产物：文件夹版 > zip > 单文件
  const primaryKey = artifacts.portableFolder
    ? 'portableFolder'
    : artifacts.portableZip
      ? 'portableZip'
      : artifacts.portableExe
        ? 'portableExe'
        : null
  summary.ok = steps.every((step) => step.exitCode === 0) && Object.keys(artifacts).length > 0 && Boolean(summary.delivery)
  summary.primaryArtifact = primaryKey
  summary.artifacts = artifacts
  summary.signing.certificate = signing.certificate || null
  summary.signing.artifacts = Object.fromEntries(
    Object.entries(artifacts).map(([key, artifact]) => {
      if (key === 'portableFolder' && artifact.signatures) return [key, artifact.signatures]
      if (artifact.signature) return [key, artifact.signature]
      return [key, { signed: Boolean(artifact.signed), status: artifact.signed ? 'Valid' : 'NotSigned' }]
    })
  )
  const singleDelivery =
    Boolean(summary.delivery) &&
    !summary.delivery.folder &&
    !summary.delivery.artifacts.some((item) => item.name === 'portable-zip')
  const hasInstaller = Boolean(artifacts.installer)
  summary.notes =
    `Morrow ${version} 打包完成：启动器嵌入完整 Win32 manifest；` +
    (hasInstaller ? '交付便携版 exe 与安装包。' : '交付单文件 exe。') +
    (signing.enabled ? `已使用 ${signing.method} 证书签名并校验。` : '未配置代码签名证书，产物 signed:false。') +
    (singleDelivery
      ? hasInstaller
        ? ' deliver/ 保留便携版 exe、安装包 exe 与 SHA256SUMS.txt；首次运行仍可能遇到 SmartScreen。'
        : ' deliver/ 只保留单文件 exe 与 SHA256SUMS.txt；首次运行仍可能遇到 SmartScreen。'
      : ' deliver/ 保留三份便携产物、使用说明、SHA256SUMS 与 LICENSE；首次运行仍可能遇到 SmartScreen。')
  summary.finishedAt = new Date().toISOString()
  summary.durationMs = Date.now() - startedAt
  writeFileSync(join(root, 'docs', 'verification.json'), JSON.stringify(summary, null, 2))
  logLine(`[dist] 完成 · ${(summary.durationMs / 1000).toFixed(1)}s · 摘要 docs/verification.json`)
  if (summary.ok) {
    for (const [key, artifact] of Object.entries(artifacts)) {
      logLine(`[dist]   ${key}: ${artifact.path} · ${artifact.sizeMB} MB · signed=${Boolean(artifact.signed)}${artifact.sha256 ? ` · sha256=${artifact.sha256}` : ''}`)
    }
    logLine(
      `[dist] 签名状态：${signing.enabled ? `已配置证书（${signing.method}）` : '未配置证书，产物未签名（signed:false）'}`
    )
  }
  process.exitCode = summary.ok ? 0 : 1
} catch (err) {
  summary.ok = false
  summary.error = err instanceof Error ? err.message : String(err)
  summary.finishedAt = new Date().toISOString()
  summary.durationMs = Date.now() - startedAt
  try {
    writeFileSync(join(root, 'docs', 'verification.json'), JSON.stringify(summary, null, 2))
  } catch {
    // 忽略
  }
  logLine(`[dist] 失败：${summary.error}`)
  logLine(`[dist] 完整日志：${logPath}`)
  process.exitCode = 1
}
