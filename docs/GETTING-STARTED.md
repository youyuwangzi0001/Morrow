# 从这里开始：装上、接上模型、做出第一个成品

> 这一页只负责把你带到「第一个能打开的文件」。界面细节查 [DESKTOP-GUIDE.md](DESKTOP-GUIDE.md)，卡住时查 [TROUBLESHOOTING.md](TROUBLESHOOTING.md)。

## 安装桌面版

系统要求：Windows 10/11 x64、Node.js 22.12+（仅从源码运行时需要）、Git（默认终端使用 Git Bash）。

| 文件 | 说明 |
|---|---|
| `Morrow-0.2.0-portable.exe` | 单文件便携版；首次运行在 exe 同级解压运行时 |
| `Morrow-0.2.0-setup.exe` | NSIS 安装包；可选安装目录，创建快捷方式 |

从 [v0.2.0 发布页](https://github.com/youyuwangzi0001/Morrow/releases/tag/v0.2.0)下载并对照 `SHA256SUMS.txt` 校验。两个包使用自签名证书，SmartScreen 可能提示；选择「更多信息 → 仍要运行」。

## 完成三步引导

![首次引导：认识 Morrow](screens/guide-onboarding.png)

1. **认识 Morrow**：了解三种工作面和权限边界。
2. **连接模型**：填 API Key、走订阅登录，或先用离线演示。
3. **选择工作文件夹**：Morrow 只在这个文件夹里读写；越界路径需要单独审批。

没有 API Key 也能先走一遍：在引导里选择离线演示，它不消耗额度，也不会写你的真实文件夹。

## 连接模型

三条路线，按你的账号条件选一条：

| 路线 | 适合 | 入口 |
|---|---|---|
| API Key | 有 OpenAI 兼容服务或 Anthropic 原生 Key | 设置 → 模型 → 添加 Provider |
| 订阅 | ChatGPT/Codex 或编程订阅 | 设置 → 订阅，复用本机登录 |
| 本机模型 | Ollama、llama.cpp、LM Studio | 设置 → 模型 → 本机服务地址 |

![模型设置：Provider、默认模型与上下文](screens/guide-settings-models.png)

![订阅设置：渠道登录与状态](screens/guide-settings-subscriptions.png)

细节与字段说明见 [MODELS.md](MODELS.md)。

## 说出第一个任务

1. 在工作区里选好文件夹，确认顶部模式是「工作」。
2. 用大白话说清结果，例如：「把这份销售明细做成 HTML 复盘，标出异常订单，并写清口径。」
3. 需要审批时逐条决定：只读、询问、完全访问三档决定哪些操作会先问你。
4. 完成后从画布、工作区或创作台打开成品。

## 装上手机端

手机端是旁观与审批端，工具调用仍在桌面执行：

1. 桌面打开「设置 → 手机配对」，启用远程通道。
2. 手机进入配对页，复制 `MORROWPAIR1.` 开头的配对请求，粘到桌面面板。
3. 把桌面生成的票据粘回手机，再输入桌面显示的六位码。票据 90 秒内有效，且只能用一次。

配对、局域网范围与故障排查见 [PAIRING.md](PAIRING.md)。

## 怎么算成功

- 工作区里出现了目标文件，且你能直接打开它；
- 任务卡或会话记录里能看到工具调用、审批与最终结论；
- 需要时能在检查点回退，文件与对话一起恢复；
- 手机端显示在线，能看到工位、审批或协作成员。

## 卡住了

- 模型报错、连不上：先看 [TROUBLESHOOTING.md](TROUBLESHOOTING.md) 的「模型与连接」。
- 协作成员起不来：看同一页的「团队协作」。
- 找不到数据或想备份：看「数据、备份与卸载」与 [REFERENCE.md](REFERENCE.md) 的数据路径。

## 两条安全规则

1. **最小权限**：只读用于浏览；询问档用于日常；完全访问只在完全信任的任务上开。
2. **密钥不外借**：API Key 存在系统凭据存储里，不要贴进对话、截图或共享文档。

## 下一步

- [DESKTOP-GUIDE.md](DESKTOP-GUIDE.md)：界面、五种模式、权限、终端、Git、团队协作。
- [STUDIO.md](STUDIO.md)：用创作台写中短篇、长篇或做漫剧。
- [ARCHITECTURE-DECISIONS.md](ARCHITECTURE-DECISIONS.md)：本轮性能与架构取舍。
