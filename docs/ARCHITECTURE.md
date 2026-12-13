# 架构说明

示意图：Morrow 的进程、核心循环、团队协作与手机通道。

![Morrow 架构示意图](diagrams/architecture.png)

## 进程模型

- **主进程**（`src/main`）：窗口、IPC、Agent 运行、会话落盘、创作台、媒体、手机通道与团队协作服务。
- **preload**（`src/preload`）：只暴露白名单 API；渲染层开启 `contextIsolation` 与沙箱，关闭 `nodeIntegration`。
- **渲染层**（`src/renderer`）：React 19 界面与功能组件；不直接访问 Node 或文件系统。
- **核心库**（`src/core`）：Agent 循环、Provider 协议、工具、权限、压缩、协作计划与成果；不依赖 Electron 窗口。

## 扁平源码结构

```text
src/main/       主进程服务：agent、runtime、session、workspace、studio、media、relay、collaboration、workspace-isolation
src/core/       agent、providers、tools、tool-files、tool-extra、collaboration、compaction、util
src/renderer/   App、store、components 与 features/*
src/shared/     types、contracts 与各功能纯函数
tests/          unit（Vitest）与 e2e（Playwright Electron）
```

主进程服务按域扁平放置；跨域共享的纯逻辑放 `src/shared` 或 `src/core`，便于单测直接覆盖。

## 数据目录

数据目录选择顺序见 [REFERENCE.md](REFERENCE.md)。主进程通过 `dataPath()` 统一定位；协作记录位于 `<数据目录>/collaboration/`：

- `projects/<projectId>.json`：项目状态、动作与消息（紧凑 JSON，按 mtime/size 缓存）；
- `workspaces/<projectId>/`：`bases/` 共享基线、`copies/` 成员副本、`records/` 副本与合并记录；
- `artifacts.jsonl`、`verifications.jsonl`、`shared-resources.jsonl`、`tool-audit.jsonl`：追加式审计。

## IPC 与事件

- `src/shared/contracts.ts` 定义渲染层与主进程的契约；`src/main/ipc.ts` 按方法名分发。
- 运行事件从 Agent 循环流向主进程，再投影为会话消息、协作状态与手机事件；同一状态只有一个事实来源。
- 手机侧只能调用 `PHONE_METHODS` 白名单；协作干预保留 `swarm.stopMember` / `swarm.retryMember` / `swarm.instruction` 三个历史方法名。

## Agent 循环

1. 组装系统提示、会话历史、项目上下文与附件；
2. 调用 Provider，流式接收文本、工具调用与用量；
3. 工具按权限与审批顺序执行，结果回填为 tool result；
4. 接近上下文上限时压缩旧消息与工具输出；
5. 循环直到模型给出最终回答、被用户停止或达到步数/预算上限。

## 权限与审批

- 三档：只读、询问、完全访问；工作区外路径、危险命令与外部副作用单独审批。
- 审批卡展示工具、目标、影响范围与参数；手机端只能允许一次或拒绝，危险工具禁用允许。
- 权限规则、审批日志与授权签名由主进程校验；渲染层不自行决定放行。

## 上下文与压缩

- 上下文窗口来自模型配置；占用高时自动压缩，压缩标记保留在会话里。
- 压缩优先保留系统提示、当前任务、最近文件证据与未完成工具结果；原始消息仍可追溯。
- 预算与步数限制防止长任务无限消耗。

## 长期目标、研究与定时任务

- 长期目标跨轮续跑，完成必须有真实文件证据；暂停/继续由用户控制。
- 深度研究限制在工具白名单内，来源随报告保留。
- 定时任务由主进程调度，执行结果写入任务记录。

## 团队协作架构

### 计划与调度

- `compilePlan` 校验 1–10 个任务、交付物、依赖、等待理由与环；修订时按稳定 id 复用未受影响任务，只重跑受影响项及下游。
- 成员并发受全局限流器约束；等待名额的成员不发起模型请求。
- `CollaborationRuntime` 合并不同批次的快照，按 taskId 合并尝试与状态历史，旧快照不能覆盖新尝试。

### 工作区隔离与写时复制

`WorkspaceIsolationService` 负责独立副本、合并与回收：

1. `sourceManifest` 统计目录并计算清单；同批成员共享 5 秒缓存，按文件数/字节/最新 mtime 校验失效。
2. `ensureBase` 把源工作区落成按内容命名的共享基线；超大工作区自动把大目录改为共享链接。
3. 小工作区完整复制；大工作区（≥400 文件或 ≥24 MB）使用硬链接写时复制：基线只读，成员目录链接到同一 inode。
4. 写入工具在原子替换或追加前破链；快照复制兼容只读源文件。
5. 合并按「基线 / 成员 / 主工作区」逐份比对；能三路合并的自动合并，冲突保留两份。
6. 干净合并后释放副本；冲突保留到处理完；启动/空闲回收孤儿副本、超期基线与暂存目录。

设计取舍与回滚开关见 [ARCHITECTURE-DECISIONS.md](ARCHITECTURE-DECISIONS.md)。

### 成果与验收

- `artifact` 工具提供 publish / read / list / revoke；成果快照写入只读目录，事件追加到 `artifacts.jsonl`。
- `recomputeArtifactStaleness` 在版本变化后标记使用旧版的任务需要重测。
- `CollaborationVerificationService` 在合并后的候选版本上核对文件哈希并运行安全测试命令；命令变化或文件变化都会让旧验收结论失效。

## 手机通道架构

- 桌面开启局域网 WSS 通道，自签证书；配对时 ECDH P-256 + HKDF-SHA256 派生密钥，手机固定证书指纹。
- 每一帧 AES-256-GCM 加密，计数作为认证数据，重放被拒绝。
- 手机只做状态投影与白名单动作；工具执行与文件访问始终在桌面。

## 设计系统

- 主题、字号、间距与颜色令牌集中在设计令牌与样式文件；界面缩放与减少动效遵循系统设置。
- 关键交互有焦点环、读屏标签与键盘路径；测试用稳定 `testTag`/选择器。

## 安全边界

- 文件工具限制在工作区内；越界需显式审批或附件。
- 密钥由系统凭据存储加密；日志不回显明文。
- 网页、MCP、桌面内容与协作成员输出均按不可信输入处理。
- 硬链接模式下基线只读；成员就地写入只读副本会被拒绝。

## 构建、测试与打包

- 桌面：`npm run build` 生成提示词包并构建三端；`npm run verify` 串起类型、UI 审计、文档、套件、单测与 E2E；`npm run dist:final` 产出便携版与安装包。
- 安卓：独立仓库用 Gradle 构建 release APK；JVM 用例经 `scripts/run-jvm-tests.sh` 绕开中文路径下的 Gradle worker 限制。
- 详细命令与证据见 [DEVELOPMENT.md](DEVELOPMENT.md) 与 [VERIFICATION.md](VERIFICATION.md)。
