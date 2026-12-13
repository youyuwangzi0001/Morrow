# 参考：快捷键、路径、变量与常量

> 本页只放查询型信息。第一次使用看 [GETTING-STARTED.md](GETTING-STARTED.md)，模型与订阅看 [MODELS.md](MODELS.md)，图片视频与配音看 [MEDIA.md](MEDIA.md)。

## 快捷键

`设置 › 快捷键` 可以改 6 个组合键，其余按聚焦区域固定生效。录制新组合时至少要有 Ctrl 或 Alt 之一；与现有快捷键冲突或属于系统保留组合时不会保存。

| 快捷键 | 动作 |
|---|---|
| `Ctrl+K` | 打开命令面板 |
| `Ctrl+B` | 收起或展开侧栏 |
| `Ctrl+N` | 新建对话 |
| `Ctrl+,` | 打开设置 |
| `` Ctrl+` `` | 打开或收起终端 |
| `Ctrl+Shift+M` | 显示或隐藏桌面伙伴（全局，需先在设置里开启） |

| 区域 | 按键 | 动作 |
|---|---|---|
| 全局 | `Esc` | 停止生成；有弹窗时先关闭弹窗 |
| 对话输入 | `Enter` / `Shift+Enter` | 发送 / 换行（可在设置里改为 `Ctrl+Enter` 发送） |
| 对话输入 | `/`、`@` | 打开命令菜单 / 引用工作区文件 |
| 编辑器 | `Ctrl+S`、`Ctrl+F`、`Ctrl+Z`、`Ctrl+Y` | 保存、查找、撤销、重做 |
| 文件树 | `Enter`、`F2`、`Delete`、方向键、`Shift+F10` | 打开/展开、重命名、删除、移动、右键菜单 |
| 内置浏览器 | `Ctrl+T`、`Ctrl+L`、`Ctrl+W`、`Ctrl+Tab`、`Ctrl+Shift+Tab` | 新建标签、聚焦地址栏、关闭、切换标签 |
| 创作台写作台 | `Ctrl+S`、`Ctrl+F`、`Ctrl+H`、`Ctrl+Shift+Z` | 保存、查找、替换、重做 |
| 窗口 | `Alt+F4` | 关闭窗口，与标题栏关闭按钮共用确认逻辑 |

快捷键只在 Morrow 窗口内生效，桌面伙伴那一项例外。

## 数据路径

Morrow 启动时按以下顺序选择数据目录，命中第一个可用的就停：

| 顺序 | 场景 | 数据目录 |
|---|---|---|
| 1 | 启动参数带 `--data-dir=<路径>` | 使用该路径；此时设置里不能改目录 |
| 2 | 在 `设置 › 关于` 选过自定义目录 | `%LOCALAPPDATA%\Morrow\data-location.json` 记录的路径；不可用时回退默认目录 |
| 3 | 便携版：exe 同级有 `portable.marker` 或 `PORTABLE_EXECUTABLE_DIR` | `<exe 所在目录>\Morrow Data` |
| 4 | 单文件便携版：从 `.morrow-runtime-*` 启动 | 回溯到宿主目录，仍是 `<exe 所在目录>\Morrow Data` |
| 5 | 其他情况（NSIS 安装版） | `%APPDATA%\Morrow` |

常见条目：

| 路径 | 内容 |
|---|---|
| `sessions/` | 会话与消息 |
| `snapshots/`、`checkpoints/` | 文件备份与会话检查点 |
| `logs/main.log` | JSON 行日志，5 MB 轮转，保留 3 份 |
| `settings.json`、`secrets.json` | 应用设置；密钥用 Windows DPAPI 加密 |
| `permissions.json`、`permissions/approval-log.jsonl` | 权限规则与审批日志 |
| `studio/` | 创作台作品、素材、版本、任务与回收站 |
| `schedules/`、`usage/token-activity.json` | 定时任务与按天 token 用量 |
| `skills/`、`skills-state.json` | 本机安装的技能与启停状态 |
| `collaboration/` | 协作项目记录、工作区副本、成果快照与审计日志 |
| `mcp.json`、`mcp-secrets.json`、`mcp-trust.json` | 外部工具配置、密钥与工作区信任 |
| `downloads/`、`editor-history/`、`attachments/`、`tmp/` | 下载、编辑历史、附件与临时文件 |
| `engines/`、`media-engines.json`、`media-models.json` | 本机多媒体引擎与模型清单 |

工作区里的 `.morrow/` 放项目记忆 `MEMORY.md`、工作区技能与 MCP 配置。创作台默认用 `<数据目录>\studio`；在创作台设置里改过位置后，指针存在 `%LOCALAPPDATA%\Morrow\studio-location.json`，可用 `MORROW_STUDIO_LOCATION_FILE` 覆盖。

## 环境变量

| 变量 | 作用 |
|---|---|
| `MORROW_DATA_DIR` | 已解析的数据目录，由主进程写入，供 core 工具与终端子进程读取 |
| `MORROW_PROMPT_SOURCE` | 覆盖提示词私有源目录，默认 `%APPDATA%\Morrow-build\prompts`；缺源时构建失败 |
| `MORROW_DEMO_SPEED` | 演示模式播放倍率，`0` 表示不等待，默认 `1` |
| `MORROW_TEST` | 测试模式：跳过系统级快捷键注册、开放测试专用 IPC |
| `MORROW_TEST_CSP` | 未打包形态也套用生产 CSP，仅供 E2E 验证 |
| `MORROW_STUDIO_LOCATION_FILE` | 覆盖创作台目录指针文件路径 |
| `MORROW_STUDIO_NO_DEMO` | 设为 `1` 时不注入创作台演示样例 |
| `MORROW_SKIP_ELECTRON_BINARY` | 设为 `1` 时 `postinstall` 跳过 Electron 二进制下载 |
| `MORROW_E2E_EXE` | 指定 E2E 启动的已打包 exe 路径 |
| `MORROW_COMFYUI_DIR` | 指定 ComfyUI 安装目录 |
| `MORROW_TTS_HOME`、`MORROW_TTS_PYTHON`、`MORROW_TTS_MODEL`、`MORROW_TTS_SCRIPT` | 本机 TTS 的目录、解释器、模型与启动脚本 |
| `MORROW_TERMINAL` | 标记该进程是 Morrow 打开的终端或后台任务 |
| `MORROW_MCP_CONFIG`、`MORROW_MCP_TRUST_WORKSPACE` | 覆盖 MCP 配置路径；声明工作区信任级别 |
| `MORROW_ALLOW_DATA_DIR_CHANGE` | 即使由 `--data-dir` 锁定，也允许在设置里改数据目录（测试用） |
| `MORROW_STUCK_STEPS`、`MORROW_STUCK_REPEATS`、`MORROW_STUCK_IDLE_MS` | 卡住检测的步数、重复次数与空闲时间阈值 |
| `MORROW_SIGN_*` | 打包时的代码签名证书、密码、指纹与时间戳配置 |
| `MORROW_RELEASE_DIR`、`MORROW_DELIVER_DIR` | 覆盖构建输出目录与交付目录 |
| `MORROW_RUNTIME_REVISION` | 单文件便携版的运行时缓存修订名 |

## 内置技能

当前 20 个内置技能，启停入口在 `设置 › 技能`；工作区技能放在 `.morrow/skills/<名称>/SKILL.md`。

| 技能 | 用途 |
|---|---|
| `brainstorm-and-scope` | 把模糊需求变成可执行任务简报 |
| `plan-and-execute` | 为多步骤任务做可验证计划并推进 |
| `verify-before-delivery` | 用新鲜证据验证后再声称完成 |
| `parallel-work` | 把独立任务拆给最多 10 个协作成员 |
| `code-review` | 只读审查改动，按 P0–P3 报风险 |
| `debugging` | 稳定复现、定位根因、最小修复并做红绿验证 |
| `test-writer` | 补高价值自动化测试与回归保护 |
| `refactor` | 建行为基线后小步重构 |
| `security-audit` | 围绕信任边界做授权范围内安全审计 |
| `frontend-art-direction` | 建立视觉方向并多轮打磨界面 |
| `deliverable-quality` | 按统一标准自检交付成品 |
| `document-deliverables` | 写可交付文档与 Word、Excel、PPT、PDF 成品 |
| `data-analysis` | 从 CSV、Excel 做可复核分析 |
| `web-research` | 带来源的联网调研并交叉验证 |
| `canvas-artifacts` | 生成可预览、可导出的画布成品 |
| `workspace-git` | 在工作区内读写文件并管理 Git |
| `mcp-integration` | 接入、调用与排查 MCP 工具和资源 |
| `skill-author` | 创建、测试并安装 SKILL.md |
| `webapp-testing` | 用真实浏览器验证网页 |
| `computer-use` | 用 Windows UI Automation 操作桌面应用 |

## 设置分页

设置是 21 个扁平分页：模型、订阅、本地、联网搜索、记忆、技能、外部工具、全部功能、全局搜索、版本记录、上下文、回答、用量、归档、权限、自动运行、手机配对、终端、外观、快捷键、关于。从 `Ctrl+,`、侧栏底部设置按钮或命令面板进入。

## 命令速查

| 命令 | 说明 |
|---|---|
| `npm run dev` | 用 electron-vite 启动开发模式 |
| `npm run build` | 生成提示词包、类型检查并构建三端 |
| `npm run typecheck` | Node 与 Web 两套 tsconfig 的 `--noEmit` 检查 |
| `npm run test:suite` | 校验核心用例登记与数量预算，不执行用例 |
| `npm run test:unit` | Vitest 单元测试 |
| `npm run test:e2e` | 先构建，再跑 Playwright Electron 流程 |
| `npm run bench:workspace` | 工作区完整复制 vs 写时复制基准 |
| `npm run bench:collaboration` | 团队协作调度与验收基准 |
| `npm run docs:check` | 文档链接、锚点、截图尺寸与引用、封面 |
| `npm run docs:capture` | 先构建，再抓文档截图 |
| `npm run verify` | 类型检查、UI 审计、文档检查、套件检查、单测与 E2E |
| `npm run dist:final` | 构建并产出便携版与 NSIS 安装包 |
| `npm run smoke:packaged` | 启动已打包产物做冒烟 |
| `npm run pack:source` | 把当前工作树打成源码 zip |

## 手机端常量

| 常量 | 值 |
|---|---|
| 应用包名 | `studio.morrow.android`（release 变体） |
| versionName / versionCode | `0.2.0` / 2 |
| minSdk / targetSdk / compileSdk | 26 / 35 / 36 |
| 配对票据有效期 | 90 秒，一次性 |
| 配对请求前缀 | `MORROWPAIR1.` |
| 六位码错误上限 | 3 次，超过后票据作废 |
| 关闭码 | 4401 鉴权失败；4402 加密帧认证失败；4403 检测到重放 |

密钥协商用 ECDH P-256，经 HKDF-SHA256 派生双向密钥，再用 AES-256-GCM 加密信道；手机只从同一局域网直连，公网中继未实现。

内置模型清单以 `src/shared/contracts.ts` 为准，不在文档里复制会漂移的型号表。
