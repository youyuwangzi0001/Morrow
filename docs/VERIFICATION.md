# 交付验证

这一页记录本次交付的可核对结果：双端产物的字节数与 SHA-256、便携包的启动冒烟、本轮修复的回归、协作工作区基准、代码精简统计、测试与门槛的实测输出、截图来源与验证边界。所有数字都来自 2026-12-16 本机实测或 `deliver/` 里的文件，不引用上一批构建的哈希。

本轮可视化执行方案（21 张任务卡与逐卡证据）见工作区根目录 `Morrow-优化执行方案-第二轮.html`，独立监督子代理的三轮逐卡审计记录在 `tmp/verification/supervisor-audit.md`、`supervisor-audit-pass2.md`、`supervisor-audit-pass3.md`（终审 21/21 通过）。

机器可读摘要有两份：`docs/verification.json` 是打包摘要，`docs/smoke-packaged.json` 是冒烟摘要。两者都由脚本在每次打包时重写，已列入 `.gitignore`，属于最近一次本机运行的过程记录。本页表格里的字节数与哈希以 `deliver/` 内文件为准，与同目录 `SHA256SUMS.txt` 逐条一致。

## 交付产物

### Windows（`Morrow/deliver/`）

| 文件 | 字节 | 大小 | SHA-256 |
|---|---:|---:|---|
| `Morrow-0.2.0-portable.exe` | 207,412,592 | 197.80 MiB | `7a3431f93e70065968ac37b20db8f07ffa2f24ab39eb7cbb4c5bbd5d978cf6d9` |
| `Morrow-0.2.0-setup.exe` | 157,678,960 | 150.37 MiB | `900745a50b7dd2ad81436009585ce6649877f108aa2d31a834bf1b6e034f5229` |

两个文件合计 365,091,552 B（348.18 MiB），版本号保持 0.2.0。哈希与 `deliver/SHA256SUMS.txt` 逐条一致（`sha256sum -c` 两条 OK）。本批产物在 2026-12-16 23:23 起清理缓存后重建，包含 CSS 可读排版与功能代码空行清零的最终源码。

- 便携版是单文件启动器，内嵌应用 zip；首次运行在 exe 同级解压 `.morrow-runtime-0.2.0-r020`，之后复用缓存。
- 安装包由 NSIS 生成，可选安装目录，创建开始菜单与桌面快捷方式；安装版数据目录是 `%APPDATA%\Morrow`。
- 两个 exe 都用工程内自签名证书做过 Authenticode 签名：主体 `CN=Morrow Studio`，SHA-1 指纹 `B5BF433D707CB11DA0A2E558DA98C4BFDF6C69C1`，带 RFC3161 时间戳；`signtool verify /pa` 对两个文件都返回 `Successfully verified`。证书不是受信任 CA 签发，首次运行 SmartScreen 仍可能要求“更多信息 → 仍要运行”；证书与说明在 `build/signing/`。

### Android（`MorrowAndroid/deliver/`）

| 文件 | 字节 | SHA-256 |
|---|---:|---|
| `Morrow-Android-0.2.0.apk` | 2,421,822 | `26fc5ddef3e6e14be7b9548d0d90c3cd81ba49adad97e310415a2346621f377e` |

- release 变体由本机 `keystore/` 签名，证书 SHA-256 指纹 `567199120a48ec8e954add6aa5ac77cb257cefcbde62261598d9aad55c57ad63`，与 `MorrowAndroid/docs/VERIFICATION.md` 的记录一致。
- 哈希与 `MorrowAndroid/deliver/SHA256SUMS.txt` 一致。APK 在 2026-12-16 23:26 清理缓存后由 `:app:assembleRelease` 全量重建（1 分 42 秒）；`aapt2 dump badging` 核对 versionName 0.2.0 / versionCode 2 / 权限列表，`apksigner verify` 核对 v2 签名与证书指纹 `567199…ad63`。
- 安卓侧的完整验证记录（2026-12-16 精简后复跑：JVM 84 个测试类 / 35 个文件 / 1,119 项通过、`scripts/verify.sh` 32 节 279 项断言通过、`check-docs.py` 43 个文件通过）写在 [MorrowAndroid 的 VERIFICATION.md](https://github.com/youyuwangzi0001/Morrow-Android/blob/main/docs/VERIFICATION.md)，本页只摘录产物指纹。

## 冒烟验证

便携包真实启动过一次，不是只看文件存在。冒烟脚本从 `deliver/` 启动 exe，用 CDP 检查窗口与首屏，再抓一张图。

| 项 | 实测 |
|---|---|
| 被测文件 | `Morrow-0.2.0-portable.exe`（207,412,592 B，`7a3431f9…`） |
| 启动参数 | `--no-sandbox --test-mode --remote-debugging-port=13384`，另带独立的 user-data-dir 与 data-dir |
| CDP 就绪 | Chrome/152.0.7977.167，5,734 ms |
| 窗口标题 | Morrow |
| 界面版本 | 首屏显示 v0.2.0，确认版本号已进产物 |
| 渲染 | 首屏文本正常，预加载 API 可用 |
| 运行位置 | 解压到 `.morrow-runtime-0.2.0-r020` 后启动 |
| 截图 | `tmp/verification/screens/packaged-smoke.png`（本机生成物，不入库） |
| 总耗时 | 7.2 s |
| 摘要 | `docs/smoke-packaged.json`，`ok: true` |

- 冒烟覆盖的是“能启动、能渲染、能截图、预加载 API 可用”，不覆盖文件写入、模型调用与创作台产线。
- 冒烟摘要里的 `exeSha256` 与本节表格的便携版一致（`7a3431f9…`），都是本次产物。
- 冒烟结束后脚本清理解了运行时缓存（`cleanedRuntime: true`），`deliver/` 只保留两个 exe 与 `SHA256SUMS.txt`。
- 安装包没有执行 per-machine 安装，只做了签名校验与归档完整性检查；未改动本机 `Program Files` 与快捷方式。

## 本轮修复的回归

本轮交付带着以下修复与改动。每一条都在当前测试或验证脚本里有对应断言或可复现证据。

| 缺陷 / 目标 | 根因与做法 | 回归位置 |
|---|---|---|
| 协作成员各自复制完整工作区，启动卡顿、磁盘放大 | 共享只读基线 + 硬链接写时复制：基线文件 `chmod 0o444`，成员目录默认由硬链接指向基线，写入时才破链；小工作区仍走完整复制，可用 `WorkspaceCopyStrategy` 切回 | `tests/unit/workspace-isolation.test.ts`（CoW、就地写入不污染基线、合并与冲突） |
| 十个成员同时启动时创建基线竞争，部分成员报“创建独立工作副本失败” | 同一 `projectId+baseKey` 只允许一个构建 Promise（单飞），其余成员等待同一结果；暂存目录清理带重试且不覆盖主错误 | `tests/unit/workspace-isolation.test.ts` 新增用例「十个成员同时启动只落一份基线，不留暂存目录」；`tests/e2e/ui.spec.ts:2352` 十成员并行通过 |
| 只读硬链接上的原子写在 Windows 报 EPERM | `atomicWriteFileSync` 在只读硬链接目标上先 `unlinkSync` 再 `renameSync`；`append` 先复制独立文件再追加 | `tests/unit/workspace-isolation.test.ts` 的「大工作区用硬链接写时复制：成员工具写入不污染只读基线，合并只带回自己的改动」 |
| 源清单重复计算、协作状态高频全量解析 | `sourceManifests` 5 秒缓存并按指纹失效；`CollaborationStore` 按 `mtimeMs:size` 缓存、紧凑 JSON 落盘；`copyTree` 改用 `COPYFILE_FICLONE` | `tests/unit/main-runtime.test.ts` 协作存储用例 |
| 安卓端功能名仍为 Swarm | `Swarm*` 类、状态、路由、回调与测试全量重命名为 `Collaboration*`；测试标签常量 `SWARM_ENTRY` 改名 `COLLABORATION_ENTRY`；协议方法名 `swarm.stopMember/retryMember/instruction` 保留为 `COLLABORATION_METHOD_*` 常量（`grep -rn 'swarm\.' app/src/main` 只命中这三行定义） | `MorrowAndroid` 的 JVM 套组与 `scripts/verify.sh` |
| 打包脚本在本机受限宿主下无法完成 | 递归 `fs.cpSync` 在注入 fs 钩子的 Node 22 上会异常退出（exit 127）→ 改为逐文件 `copyFileSync` 的 `copyDirRecursive`；electron-builder 自带 NSIS 3.0.4.1 对 >32MB 载荷 mmap 失败 → 支持 `MORROW_NSIS_DIR` 指向 NSIS 3.11 | `scripts/dist-portable.mjs`；本次双包构建与冒烟即证据 |
| 代码总量偏高 | CSS 重新排版为可读的多行规则块并移除注释与空行（31 文件，44,606 → 37,657 行）；TS/TSX 用 AST 移除普通注释与功能代码空行（保留 30 处指令注释，字符串/模板内部空白受保护）；功能名与界面文案统一为「团队协作」 | `node scripts/count-code.mjs`；`tmp/verification/lean-report.json`；`npm run typecheck` + 单测 + 定向 E2E |

- 前四条的断言随 `npm run test:unit` 与 `npm run test:e2e` 执行，不靠人工点按。
- 没有证据的改动不写进这张表；测试通过不等于功能完整，未接线的页面在“验证边界”里单独列出。

## 协作工作区基准

`npm run bench:workspace` 模拟 624 个文件 / 24.1 MB 的工作区、3 个协作成员，对比两种复制策略（证据：`tmp/verification/collaboration/workspace-cow-benchmark.{json,md}`）。

| 策略 | 首成员准备 | 其余成员并行准备 | 成员逻辑体积 | 新增独立数据 | 合并正确 |
|---|---:|---:|---:|---:|---|
| 完整复制（原方式） | 2027 ms | 887 ms | 72.2 MB | 72.2 MB | 通过 |
| 硬链接写时复制（新方式） | 1750 ms | 471 ms | 72.2 MB | 0.0 MB | 通过 |

结论：成员额外复制数据从 72.2 MB 降到 0.0 MB，后续成员并行准备从 887 ms 降到 471 ms，功能校验全部通过（2026-12-16 复跑，记录在 `tmp/verification/collaboration/workspace-cow-benchmark.md`）。首成员仍需落一份共享基线，与完整复制耗时接近。

## 精简统计

口径：行数取 `node scripts/count-code.mjs`（`wc -l`，当前工作树含构建期生成 `src/generated` 的 4 行）；字节数按源码文件实测，剔除 `src/generated` 以与基线同口径（计入时 8,308,694 → 7,456,462 B，−10.3%）。基线为 2026-12-16 精简前的工作树（提交 `da61362` 之上完成上一轮性能与命名修复后的状态）。

| 范围 | 基线 | 当前 | 变化 |
|---|---:|---:|---:|
| 桌面生产源码 `src/` | 141 文件 / 212,615 行 | 141 文件 / 187,181 行 | **−25,434 行（−12.0%）** |
| 桌面生产源码字节 | 8,151,038 B | 7,399,881 B | **−751,157 B（−9.2%）** |
| ├ TS / TSX | 167,996 行 | 149,511 行 | −18,485 行（−11.0%） |
| ├ CSS | 44,606 行 | 37,657 行 | −6,949 行（−15.6%） |
| └ HTML | 13 行 | 13 行 | 0 |
| 桌面测试 `tests/` | 86 文件 / 50,045 行 | 86 文件 / 50,045 行 | 0 |
| 构建脚本 `scripts/` | 30 文件 / 6,153 行 | 30 文件 / 6,161 行 | +8 |
| 安卓生产源码 `app/src/main` | 36 文件 / 16,851 行 / 591,442 B | 36 文件 / 14,250 行 / 508,164 B | **−2,601 行（−15.4%）/ −83,278 B（−14.1%）** |

- 桌面 CSS：31 个样式表经 PostCSS 解析后按语义重新排版为**完全可读的多行规则块**（选择器与 `{` 独占一行、每条声明一行、2 空格缩进），移除 592 行注释与 6,036 行空行及零碎空白；排版结果再次通过 PostCSS 解析与 `audit:ui` / `audit:flex` 校验，行数仍比基线少 15.6%（字节 −10.6%）。
- 桌面 TS/TSX：用 TypeScript AST 精确移除普通注释，保留 `eslint-disable`（27）、`ui-token-audit`（2）、`/// <reference>`（1）共 30 处指令注释；除字符串 / 模板 / JSX 文本内部以外，功能代码中的空行全部清除（清理 8,334 行；模板字面量内部的空白行受保护原样保留）。未改变任何可执行语义。
- 安卓 Kotlin：除字符串 / 原始字符串内部以外，功能代码中的空行全部清除（清理 392 行），与桌面端保持同一「CSS 可读、功能代码零空行」的排版原则。
- 桌面：界面工具标题/提示、安卓协作页标题与文档统一使用「团队协作 / 协作成员」，源码中 `成员协作` 残留为 0。
- 安卓：用 Kotlin 词法扫描器移除注释与空行（正确处理字符串模板嵌套、原始字符串、字符字面量与嵌套块注释），保留 `verify.sh` 静态断言引用的 2 处关键说明注释。`token-parity.mjs` 的 CSS 读取器兼容单行与多行两种 CSS 格式。
- 安卓生产源码以 12-15 轮基线 16,980 行（安卓仓库提交 `5fed4e8` 之上的上一轮口径）计为 −2,730 行（−16.1%）；以本轮精简前 16,851 行口径计为 −2,601 行（−15.4%）。

## 测试与检查

本次交付的测试与本地门槛结果如下。数量是当前维护预算内的真值。

| 检查 | 结果 |
|---|---|
| `npm run typecheck` | 通过：`tsconfig.node.json` 与 `tsconfig.web.json` 两套配置都无错误 |
| `npm run audit:ui` | 通过：0 条裸排版声明，字号令牌全部由基值推导，焦点环 2 px |
| `npm run audit:flex` | 通过：没有被压成竖排的行内尾部标签 |
| `npm run docs:check` | 通过：链接与锚点存在，30 张桌面截图均为 2100×1200 且被引用 |
| `npm run test:suite` | 1111 个单元 / 96 条 Electron / 44 个域，未超维护预算（上限 2000） |
| `npm run test:unit` | 58 个文件、1111 项通过（2026-12-16 精简后复跑，日志 `tmp/verification/logs/vitest-slim.log`） |
| `npm run test:e2e`（定向） | 通过 2 / 2：`long-text-overflow.spec.ts`（布局与尾部标签）、`ui.spec.ts:2352`（十个成员并行团队协作），7.8 s（日志 `tmp/verification/logs/e2e-targeted-slim.log`） |
| `npm run test:e2e`（全量，上一轮记录） | 16 个文件、96 条：68 通过、1 跳过、27 失败（25.3 分钟，workers=1）；本轮只改注释、空行、CSS 排版与文案，按定向 E2E 规则未重跑全量 |
| `npm run bench:workspace` | 通过：CoW 新增数据 0.0 MB、合并正确 |
| 安卓 `scripts/verify.sh` | 通过：32 节、279 项断言；JVM 84 类 / 35 文件 / 1,119 项通过；`check-docs.py` 43 文件通过（日志 `docs/evidence/verify-run-2026-12-16.log`） |
| `npm run smoke:packaged` | 通过：见“冒烟验证” |

- 唯一跳过的是上一轮全量 E2E 中的 `packaged-parallel`，它需要现成的打包产物；跳过项不计入通过。
- 上一轮全量 E2E 的 27 条失败已逐条归因，记录在 `tmp/verification/final-e2e-triage.md`：宿主安全策略拦截测试收尾删除 10 条（断言阶段已通过）、创作台引擎与本地模型断言漂移 14 条、高负载下的时序用例 3 条。这 27 条不是本轮改动引入，但也没有被算作通过。
- 本轮 `npm run build` 与 `dist:final` 成功，说明合并后的 CSS / TS 能正常进入生产产物；`smoke:packaged` 用新便携包真实启动、渲染并截图。
- `test:suite` 是静态校验：它只读测试源码与 `tests/core-coverage.json`，不执行任何用例；通过它不代表用例通过。

## 截图与示意图清单

`docs/screens/` 有 30 张桌面截图，全部 2100×1200，来自测试模式与内置演示工作区。来源分三处，不能混写。

| 来源 | 张数 | 说明 |
|---|---:|---|
| `npm run docs:capture` | 27 | 12 张引导、设置与工作区，15 张创作台，直接写入 `docs/screens/` |
| `npm run test:pair-panel` | 1 | 桌面端配对面板，不是手机截图 |
| E2E 顺手截取 | 2 | 两张设置页，需要手工搬入 `docs/screens/` |

- 30 张在 2026-11-21 用 0.2.0 构建重拍；本轮未重拍桌面截图（界面未改版）。
- 手机端本轮在 `MorrowAndroid/docs/screens/` 以 `collaboration.png` 替换原 `swarm.png`，其余手机截图沿用 2026-11 轮次；`docs/diagrams/mobile-pages.png` 是按 Compose 结构重画的示意图，不是界面截图。
- 安卓的构建、签名、JVM 与静态验收数字见 `MorrowAndroid/docs/VERIFICATION.md`。

| 文件 | 内容 |
|---|---|
| `guide-onboarding.png` | 首次引导：认识 Morrow、连接模型、选择文件夹 |
| `guide-chat.png` | 主界面：会话、计划、输入框与工作区 |
| `guide-permission.png` | 审批卡：文件夹外路径、影响范围与按钮 |
| `guide-editor.png` | 文件树、编辑器与保存状态 |
| `guide-settings-models.png` | 设置 · 模型 |
| `guide-settings-subscriptions.png` | 设置 · 订阅 |
| `guide-settings-appearance.png` | 设置 · 外观 |
| `guide-settings-media.png` | 设置 · 本地与多媒体 |
| `guide-memory.png` | 记忆中心：长期、任务、项目与全局记忆 |
| `guide-browser.png` | 内置浏览器：标签、地址栏与真实页面 |
| `guide-terminal.png` | 真实终端：Git Bash 与命令输出 |
| `guide-collaboration.png` | 协作成员卡片：进度、用量与停止 / 插话 |
| `settings-cloud-media.png` | 云端多媒体服务设置页 |
| `settings-local.png` | 本地模型与本地媒体引擎设置页 |
| `pair-panel-devices.png` | 手机配对：通道、配对码与已配对设备 |
| `studio-home.png` | 作品库与一句话入口 |
| `studio-create.png` | 创建作品：形态、一句话、精细度与补充要求 |
| `studio-blueprint.png` | 蓝图：主线、人物、结构、风格与费用 |
| `studio-writing.png` | 写作台：大纲、纸页、候选与协作者 |
| `studio-assistant.png` | 协作者计划卡：影响、费用与待确认 |
| `studio-storyboard.png` | 分镜板与单镜详情 |
| `studio-canvas.png` | 漫剧画布：镜头与素材节点、连线 |
| `studio-voice.png` | 声音 · 配音 |
| `studio-music.png` | 声音 · 音乐 |
| `studio-timeline.png` | 时间线：监视器、六轨、波形与时间码 |
| `studio-review.png` | 检查：本地检查、模型审稿与引擎 |
| `studio-delivery.png` | 交付：成片预览、格式与预检 |
| `studio-settings.png` | 创作台设置 |
| `studio-trash.png` | 回收站 |
| `studio-light.png` | 素纸主题作品库 |

- 创作台截图里的作品是内置样例，不是真实作品；图注要写明这一点。
- 手机端截图在 `MorrowAndroid/docs/screens/`，移动端文档使用桌面配对面板图并在图注里说明来源。
- 示意图共三张：`diagrams/architecture.png`（分层数据流，用在 [ARCHITECTURE.md](ARCHITECTURE.md)）、`diagrams/pairing-flow.png`（配对九步时序，用在 [PAIRING.md](PAIRING.md)）、`diagrams/mobile-pages.png`（六页与数据来源，用在 [MOBILE.md](MOBILE.md)）。它们都是结构图，不是界面截图，也不参与 2100×1200 的截图尺寸检查。

## 验证边界

下面这些没有被本次交付证明，不能从上面的绿勾里推断。

- 安装包没有执行 per-machine 安装，只验证了签名与归档完整性；安装路径、快捷方式与卸载流程没有实机走查。
- 两个 exe 用工程内自签名证书签名（`build/signing/`）。它不是应用商店或正式分发渠道。
- 硬链接写时复制依赖同卷 NTFS；跨卷、非 NTFS 或宿主禁止硬链接时会回退到完整复制，这条回退路径只在单测里覆盖，没有在真实跨卷环境实测。
- 全量 E2E 的 27 条失败（宿主删除拦截、创作台断言漂移、高负载时序）来自 2026-12-15 的全量运行，已归因但未全部修绿；本轮精简后只复跑了与布局和团队协作相关的 2 条 E2E，未重跑全量 96 条。
- 本轮在受限宿主上构建时，electron-builder 自带的 NSIS 3.0.4.1 无法 mmap 大载荷，因此用 `MORROW_NSIS_DIR` 指向 NSIS 3.11 生成安装包；未在无此限制的干净机器上复测 3.0.4.1 路径。
- 公网中继是占位实现，手机只能在同一局域网内直连；没有跨网络、NAT 穿透与移动网络下的证据。
- 手机配对协议本身有两端向量与 JVM 用例（ECDH 向量、relay 协议向量、SecureChannel 双向密文、桌面解密校验），但这些只证明算法一致，不证明设备上跑通。
- 外部模型、订阅渠道、ComfyUI、FFmpeg、TTS 与音乐服务依赖你的环境；没有逐一做真实付费调用，也没有覆盖全部订阅渠道的登录。
- 截图来自测试模式与演示工作区，不代表你本机已有同样的项目或数据。
- `docs/verification.json` 与 `docs/smoke-packaged.json` 是最近一次打包的机器摘要，已列入 `.gitignore`，只在生成它的那台机器上存在；其中的哈希与本节表格对应同一批产物，但交付指纹以 `deliver/` 与本节表格为准。

## 交付沿革

时间线只记可查的交付节点，不把未发布的改动写成版本号。

| 时间 | 内容 |
|---|---|
| 2026-10-27 | 首次发布桌面版与安卓调试包 |
| 2026-11-06 | 接入国内云端多媒体，更新海外媒体默认模型与音色 |
| 2026-11-10 至 11-11 | 上下文与最大输出档位、视觉能力识别、任务栏图标与短路径修复 |
| 2026-11-12 | 修复若干开放 issue，重新打包并替换发布资产 |
| 2026-11-16 | 创作产线加固：帧数契约、画音分离、导演层、出包门禁 |
| 2026-11-21 | 体验修复、源码扁平化合并，重出桌面双包与安卓 APK；单测 985、E2E 96 |
| 2026-11-21 | 安卓补齐事件流、审批生物识别、通知、设置、作品预览与协作干预；单测 1014、安卓 JVM 919、静态验收 265 |
| 2026-11-21 | 文档体系按扁平结构重写：13 篇正文、双语首页、三张示意图与截图复核，校验脚本同步加固 |
| 2026-11-23 | 手机端补齐桌面信息同步（命令执行、文件增删改、待办、提示），发送改为等桌面回执；重出桌面双包与安卓 APK，原地覆盖 v0.2.0。单测 1026、安卓 JVM 939、静态验收 276 |
| 2026-11-23 | 提高写入成功率：写入参数被切断时整轮重发一次、截断归因区分「长度上限」与「上游断流」、长内容强制分段写入；重出桌面双包，原地覆盖 v0.2.0。单测 1029 |
| 2026-12-15 | 协作工作区改为共享基线 + 硬链接写时复制并修复并发建基线竞争；安卓 Swarm→Collaboration 全量重命名与精简；双端文档重写与架构决策记录；清理缓存后重出桌面双包与安卓 APK，原地覆盖 v0.2.0。单测 1111、安卓 JVM 1119、静态验收 279 |
| 2026-12-16 | 第二轮系统化精简并平衡可读性：CSS 改为可读多行规则块并移除注释/空行（44,606 → 37,657 行，−15.6%），TS/TSX 清理注释与功能代码空行（167,996 → 149,511 行，−11.0%），桌面生产源码 212,615 → 187,181 行（−12.0%，字节 −9.2%）；安卓 Kotlin 清理注释与功能代码空行（16,851 → 14,250 行，−15.4%，字节 −14.1%）；界面与文档功能名统一为「团队协作」；补 HTML 可视化任务卡方案与独立监督子代理逐卡审计；清理缓存后重出桌面双包与安卓 APK，原地覆盖 v0.2.0 |

## 复现

在仓库根执行。构建前先准备私有提示词源，否则 `npm run build` 会在 `prebuild` 明确失败。

```powershell
npm install
npm run typecheck
npm run audit:ui
npm run audit:flex
npm run docs:check
npm run test:suite
npm run test:unit
npm run test:e2e
npm run build
npm run dist:final
npm run smoke:packaged
```

- 私有提示词源默认在 `%APPDATA%\Morrow-build\prompts`，可用 `MORROW_PROMPT_SOURCE` 指向别处。缺源时只能跑 `npm run typecheck`。
- 打包前确认 `deliver/` 没有 `Morrow Data`；有就先暂存到 `tmp/`，打包后恢复。
- 若宿主限制大载荷的 NSIS 编译，可设 `MORROW_NSIS_DIR` 指向本机 NSIS 3.11 目录（补上 `elevate.exe`、`Menu`、`linux` 资源）。
- 安卓复现到 `MorrowAndroid` 按它的 `docs/BUILD.md` 构建 release 变体。
- 哈希复核：

```powershell
Get-FileHash deliver\Morrow-0.2.0-portable.exe, deliver\Morrow-0.2.0-setup.exe -Algorithm SHA256
Get-FileHash ..\MorrowAndroid\deliver\Morrow-Android-0.2.0.apk -Algorithm SHA256
```
