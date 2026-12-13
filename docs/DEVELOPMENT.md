# 开发与打包

> 面向维护者：环境、测试、文档、打包与许可。使用说明见 [DESKTOP-GUIDE.md](DESKTOP-GUIDE.md)，架构取舍见 [ARCHITECTURE-DECISIONS.md](ARCHITECTURE-DECISIONS.md)。

## 环境

- Windows 10/11 x64、Node.js 22.12+、Git（默认终端使用 Git Bash）。
- 依赖：`npm install`；`postinstall` 会确保 Electron 二进制存在，可用 `MORROW_SKIP_ELECTRON_BINARY=1` 跳过。
- 提示词包在构建期生成：默认读取 `%APPDATA%\Morrow-build\prompts`，可用 `MORROW_PROMPT_SOURCE` 覆盖。干净 clone 缺源时 `npm run build` 会明确失败，`typecheck` 只写占位。

## 仓库结构

```text
src/main/      主进程：窗口、Agent、会话、工作区、创作台、媒体、手机通道、团队协作
src/core/      Agent 循环、Provider、工具、权限、压缩、协作计划/成果/验收
src/renderer/  React 界面、状态与功能组件
src/shared/    IPC 契约、类型与纯函数
tests/unit/    Vitest 单元测试（核心用例以 @core:<域> 登记）
tests/e2e/     Playwright Electron 流程测试
tests/fixtures/ 基准与离线 mock
scripts/       构建、测试、打包、文档与基准脚本
docs/          正文、截图、示意图与证据
deliver/       发布产物（不入库，打包后生成）
```

安卓端在独立仓库 `MorrowAndroid`，不在此仓库构建。

## 开发边界

- 不新增未登记的功能域；新增核心用例必须带 `@core:<域>` 前缀并更新 `tests/core-coverage.json` 预算。
- 渲染层不直接访问 Node；新系统能力经 preload 白名单与 IPC。
- 协作相关改动保持旧会话字段与手机协议方法名兼容。
- 工作区隔离的只读基线保护不能绕过；需要新写入路径时先确认会破链。

## 测试

| 命令 | 作用 |
|---|---|
| `npm run typecheck` | Node 与 Web 两套 tsconfig 的 `--noEmit` |
| `npm run test:suite` | 静态校验核心用例登记与预算 |
| `npm run test:unit` | Vitest 全部单元测试（当前 1111 项） |
| `npm run test:e2e` | 先构建，再跑 Playwright Electron 流程（96 条） |
| `npm run bench:workspace` | 完整复制 vs 硬链接写时复制基准 |
| `npm run bench:collaboration` | 协作调度/验收对照基准 |
| `npm run docs:check` | 文档链接、锚点、截图尺寸与引用 |
| `npm run verify` | 类型、UI 审计、文档、套件、单测与 E2E 全链路 |

新增或调整测试时不要用 `.only` 或跳过用例；协作工作区测试覆盖完整复制、写时复制、合并冲突、回收与只读基线保护。

## 构建

```powershell
npm run build      # prebuild 生成提示词包 → typecheck → electron-vite build
npm run dev        # 开发模式
npm run preview    # 预览构建产物
```

构建产物在 `out/`，不提交。

## 文档与截图

- 改文档后运行 `npm run docs:check`。
- 截图由 `npm run docs:capture` 生成，配对面板由 `npm run test:pair-panel` 生成；不要手工缩放。
- 文档只写当前能力，不写路线图；数字以 `test:suite` 与验证记录为准。

## 打包

```powershell
npm run dist:final  # 单文件便携版 + NSIS 安装包
npm run smoke:packaged
```

- 输出目录默认 `release/`，交付文件复制到 `deliver/` 并更新 `SHA256SUMS.txt`。
- 版本号来自 `package.json`（当前 `0.2.0`）；Android 来自 `app/build.gradle.kts`（同为 `0.2.0`）。
- 签名材料不随仓库分发；通过 `MORROW_SIGN_*` 环境变量提供。交付包为自签名，SmartScreen 可能提示。
- 打包前清理 `out/`、`release/`、临时基准与旧安装包；保留源码、资源与签名材料。

## 持续集成

仓库的 CI 以 `npm run verify` 为主链路；PR 至少通过 typecheck、test:suite、test:unit 与 docs:check。E2E 需要图形环境，按需运行。

## 第三方组件与许可

主项目 MIT。第三方依赖与内置技能来源以 `package.json`、`LICENSE` 与各技能目录中的说明为准；分发时保留许可证文本。Android 端使用 Kotlin、Jetpack Compose、AndroidX 等，许可随其仓库声明。

## 提交前检查

1. `git status` 确认没有把 `out/`、`release/`、`deliver/`、日志或临时基准提交。
2. `npm run typecheck`、`npm run test:suite`、`npm run test:unit`、`npm run docs:check` 通过。
3. 改了协作/工作区逻辑时跑对应单测与 `npm run bench:workspace`。
4. 改了文档时确认链接、截图引用与版本数字一致。
