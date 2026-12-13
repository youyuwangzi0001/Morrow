<p align="center">
  <img src="docs/cover.png" alt="Morrow desktop window on the left and the Studio timeline on the right, both from the running application" width="100%">
</p>

<h1 align="center">Morrow</h1>

<p align="center">A local-first AI workbench for Windows. You say what you want; a finished file is waiting where you work.</p>

<p align="center"><a href="README.zh.md">中文</a></p>

<p align="center">
  <a href="https://www.electronjs.org/docs/latest"><img alt="Electron 44" src="https://img.shields.io/badge/Electron-44-47848F?logo=electron&logoColor=white"></a>
  <a href="https://react.dev"><img alt="React 19" src="https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black"></a>
  <a href="https://www.typescriptlang.org/docs"><img alt="TypeScript 5.9" src="https://img.shields.io/badge/TypeScript-5.9-3178C6?logo=typescript&logoColor=white"></a>
  <a href="https://learn.microsoft.com/windows/"><img alt="Windows 10 and 11" src="https://img.shields.io/badge/Windows-10%2F11-0078D6?logo=windows&logoColor=white"></a>
  <a href="https://developer.android.com/jetpack/compose"><img alt="Android Companion" src="https://img.shields.io/badge/Android-companion-3DDC84?logo=android&logoColor=white"></a>
  <a href="LICENSE"><img alt="License: MIT" src="https://img.shields.io/badge/license-MIT-2EA043"></a>
  <a href="https://github.com/youyuwangzi0001/Morrow/releases/tag/v0.2.0"><img alt="Release v0.2.0" src="https://img.shields.io/badge/release-v0.2.0-2EA043"></a>
</p>

<p align="center">
  <a href="docs/README.md">Docs map</a> ·
  <a href="docs/GETTING-STARTED.md">Get started</a> ·
  <a href="docs/PAIRING.md">Pair a phone</a> ·
  <a href="CHANGELOG.md">Changelog</a>
</p>

## Overview

Morrow is a desktop AI agent for Windows 10/11 (x64). You describe the result you want — a cleaned-up spreadsheet, an HTML review, a report, a working script — and Morrow reads your folder, edits files, runs commands, checks its own output, and leaves an artifact you can open. Sessions, memory, workspace files and API keys stay on your machine; you choose which model provider to plug in.

Three surfaces share one product. The **desktop app** is where work happens. **Studio** writes long-form work — short stories, serialized novels and 60–120 second comic dramas — from one sentence to a deliverable file. The **Android companion** shows progress on your phone, lets you approve permission requests, browse finished work and watch team collaboration members. The phone is a viewer and an approval surface: every tool call still executes on the desktop.

## What you can do

### Work inside a folder you choose

- Five ways to work: chat, work, plan, deep research and long-running goals. Chat only reads; research stays inside a tool allowlist; goals keep running across turns until there is real file evidence of completion.
- A real file tree, a CodeMirror editor, a multi-tab canvas, and previews for HTML, Markdown, PDF, Office files, images, audio and video.
- A real PTY terminal (Git Bash by default, PowerShell 7 or WSL), a Git panel, a multi-tab browser and Windows UI Automation for desktop tasks.
- Three permission levels — read-only, ask, full access — plus per-call approval cards. Read-only refuses every write; ask auto-runs ordinary work inside the folder and asks about destructive commands, outside paths and external side effects; full access stops asking and should only be used on work you trust.
- One checkpoint per ordinary work turn, with file snapshots taken before writes. Rewinding restores the conversation and the files together, and refuses to proceed if the current files no longer match the recorded hashes.

![Agent session: a completed plan and the generated report hint](docs/screens/guide-chat.png)

Screenshots in this README come from the application's test mode and built-in demo workspace; the interface is the released one.

### Team collaboration: split a large job across members

- One `super_agent` dispatch splits a goal into 1–10 independently verifiable tasks; members start in dependency order, and every task states its deliverable, required upstream result and wait reason.
- Each member edits an isolated working copy. Results merge back through a three-way comparison of baseline, member and main workspace; when two members change the same line, both versions are kept for you to choose in the conflict panel instead of being overwritten.
- Large workspaces use a **shared read-only baseline with hard-link copy-on-write**: only files that are actually modified get independent data blocks, so members no longer copy the whole tree each. See [docs/ARCHITECTURE-DECISIONS.md](docs/ARCHITECTURE-DECISIONS.md) for the design and rollback switch.
- Artifacts are handed off by version: `artifact` publish/read/list/revoke lets downstream tasks start as soon as the required version is ready; tasks that used an older version are flagged for retest.
- Independent verification tasks check required files and run a safe test command against the merged candidate; failures trigger rework, and exhausted rework budgets go back to the owner.
- Member cards show the latest action, step count, usage and stuck evidence; you can stop, retry or send a new instruction. The phone can inspect and intervene too, keeping the legacy protocol method names for compatibility.

### Finish long-form work in Studio

- Short story (18,000 words by default, presets at 30k / 50k / 80k), serialized novel (300,000 by default, presets up to one million) and comic drama (96 seconds by default, presets at 60 / 96 / 120).
- Ten stages — blueprint, outline, writing, storyboard, visuals, voice, music, timeline, review, delivery — with a subset per form. The blueprint is generated by a real text model and billed; later stages only start after you confirm it, and they are billed separately.
- A paper-page editor, a storyboard board, a node canvas for drama shots, a six-track timeline (picture, dialogue, ambience, music, sound effects, subtitles) and real waveforms.
- A collaborator that turns plain-language feedback into a reviewable edit plan; nothing is applied until you confirm, and an applied plan can be undone while no newer edits exist.
- Eight check categories. Errors block the final export; intermediate files can still be exported. Without a real model or engine the step fails loudly instead of inventing a result.
- Delivery as TXT, MD, DOCX, EPUB, PDF, cover, subtitles or a project package; drama adds MP4/MOV/MKV/WebM, WAV/MP3/AAC/FLAC, four-panel comics and a publish bundle.

![Studio timeline: monitor, six tracks and a real audio waveform](docs/screens/studio-timeline.png)

The works shown are built-in samples seeded by the test harness.

### Watch and approve from your phone

- The Android companion renders a workbench (device state, running task, pending decisions, today's counters, recent artifacts), the approval queue, team collaboration members, works and the pairing screen.
- It is designed to talk to your desktop over the local network only: the desktop opens a WSS channel with a self-signed certificate, and the phone pins the certificate fingerprint it received in the pairing ticket. Public relay is not implemented.
- Your action is the approval. Dangerous tools cannot be allowed from the phone, and the desktop keeps executing everything; collaboration intervention only appears when the desktop supplies project, session and member task ids together.

![Pairing panel on the desktop: channel switch, generated request and paired devices](docs/screens/pair-panel-devices.png)

The companion's source, documentation and APK live in [Morrow-Android](https://github.com/youyuwangzi0001/Morrow-Android); the two projects version and ship independently. This repository owns the desktop app and the shared channel protocol.

### Keep models, memory and automation in one place

- 15 provider configurations (OpenAI-compatible services, Anthropic native, and Ollama, llama.cpp or LM Studio on the same machine), 12 subscription routes including ChatGPT/Codex and nine coding-plan channels, and seven thinking levels.
- 20 built-in skills, workspace skills under `.morrow/skills`, eight MCP catalog entries, projects, a memory center where suggestions only land after you accept them, and scheduled tasks.
- 17 cloud media presets (image, video, speech, music) next to local ComfyUI, FFmpeg and TTS engines.

![Approval card: tool, target, scope and arguments before anything runs](docs/screens/guide-permission.png)

## Install

| File | What it is |
|---|---|
| `Morrow-0.2.0-portable.exe` | Single-file portable build; extracts its runtime next to the exe on first run |
| `Morrow-0.2.0-setup.exe` | NSIS installer; choose a directory, creates shortcuts |

Download from the [v0.2.0 release](https://github.com/youyuwangzi0001/Morrow/releases/tag/v0.2.0) and check the files against `SHA256SUMS.txt`. Both Windows builds are signed with a self-signed certificate: the chain is not trusted by a CA, so SmartScreen may still block the first launch — choose **More info → Run anyway**.

The Android companion (API 26+, sideload, release-signed) is published from its own repository: [Morrow-Android releases](https://github.com/youyuwangzi0001/Morrow-Android/releases).

## Quick start

1. Launch Morrow and finish the three-step onboarding: meet Morrow, connect a model, choose a working folder.
2. Say what you want in plain language, for example “turn this sales export into an HTML review and flag the anomalies”.
3. Approve what needs approval. When it finishes, open the artifact from the canvas, the workspace or Studio.

No API key yet? A subscription route such as ChatGPT/Codex reuses a local login, or you can start with the offline demo that spends no quota. Phone pairing takes three minutes and is documented step by step in [docs/PAIRING.md](docs/PAIRING.md).

## Build from source

Requirements: Windows 10/11 x64, Node.js 22.12+, Git (Git Bash is the default terminal).

```powershell
npm install
npm run dev
```

A clean clone cannot build on its own: the prompt bundle is generated at build time from a private source (`%APPDATA%\Morrow-build\prompts`, override with `MORROW_PROMPT_SOURCE`) and `src/generated/` is not committed, so `npm run build` fails loudly without it. This is documented in [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md).

Common checks:

```powershell
npm run typecheck       # both processes
npm run test:suite      # core case registry and counts
npm run test:unit       # 1111 unit tests
npm run test:e2e        # 96 Electron flows (builds first)
npm run docs:check      # links, anchors, screenshot sizes
npm run bench:workspace # full copy vs copy-on-write workspace benchmark
npm run verify          # the full local chain
```

## Documentation

| Start here | What it covers |
|---|---|
| [docs/README.md](docs/README.md) | Documentation map and writing rules |
| [docs/GETTING-STARTED.md](docs/GETTING-STARTED.md) | Install, onboarding, first task, first pairing |
| [docs/DESKTOP-GUIDE.md](docs/DESKTOP-GUIDE.md) | UI, modes, permissions, checkpoints, terminal, Git, browser, team collaboration |
| [docs/STUDIO.md](docs/STUDIO.md) | Studio: forms, stages, checks, delivery |
| [docs/MOBILE.md](docs/MOBILE.md) | What the desktop needs to know about the phone side |
| [docs/PAIRING.md](docs/PAIRING.md) | Pairing, LAN channel, protocol |
| [docs/MODELS.md](docs/MODELS.md) | Providers, subscriptions, local models, thinking levels |
| [docs/MEDIA.md](docs/MEDIA.md) | Cloud media presets, ComfyUI, FFmpeg, TTS |
| [docs/REFERENCE.md](docs/REFERENCE.md) | Shortcuts, data paths, environment variables, skills, commands |
| [docs/TROUBLESHOOTING.md](docs/TROUBLESHOOTING.md) | Symptom-based troubleshooting, including pairing and collaboration startup |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | Processes, IPC, agent loop, permission order, team collaboration, phone channel |
| [docs/ARCHITECTURE-DECISIONS.md](docs/ARCHITECTURE-DECISIONS.md) | Workspace copy-on-write, upgrade gates, unified naming |
| [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md) | Environment, tests, CI, screenshots, packaging, licenses |
| [docs/VERIFICATION.md](docs/VERIFICATION.md) | Deliverables, hashes, check results, screenshots, unverified items |

## Project layout

```text
src/main/       Electron main process: windows, agent, Studio, media, relay, team collaboration
src/core/       Agent loop, providers, tools, permissions, context, collaboration plans and artifacts
src/renderer/   React UI, feature components and styles
src/shared/     IPC contracts and data types
src/generated/  Prompt bundle generated at build time (not committed)
tests/          Vitest unit tests and Playwright Electron flows
docs/           Documentation, screenshots, diagrams and evidence
scripts/        Build, test, packaging, smoke and doc checks
```

The Android companion's source, documentation and packages live in the [Morrow-Android](https://github.com/youyuwangzi0001/Morrow-Android) repository; this repository does not contain Android source. The shared channel protocol and pairing flow are documented in [docs/PAIRING.md](docs/PAIRING.md).

## Releases

Desktop installers, checksums and release notes are on [Releases](https://github.com/youyuwangzi0001/Morrow/releases); per-version changes are in [CHANGELOG.md](CHANGELOG.md). The Android companion ships separately from [Morrow-Android Releases](https://github.com/youyuwangzi0001/Morrow-Android/releases).

## Security

- The renderer uses `contextIsolation` and the sandbox with `nodeIntegration` off; system capabilities go through a preload allowlist.
- File tools stay inside the workspace; reading files outside requires an explicit attachment.
- Secrets are encrypted with the OS credential store and never echoed in plain text.
- Web pages, MCP servers and desktop content are treated as untrusted input.
- Team collaboration shares a read-only baseline and breaks links on member writes; the main workspace is never overwritten before a merge.
- The phone channel pins certificate fingerprints and encrypts every frame; details in [docs/PAIRING.md](docs/PAIRING.md).

Report vulnerabilities as described in [SECURITY.md](SECURITY.md).

## Known limitations

- The desktop app is built for Windows x64 only; other platforms are neither built nor tested.
- Code signing: both executables use a self-signed certificate (not a trusted CA), so SmartScreen may still warn.
- ComfyUI, FFmpeg, local model servers and TTS models are not bundled; missing pieces fail explicitly instead of producing placeholder results.
- Studio samples are seeded by the test harness; the packaged app starts with an empty works library.
- The Android companion ships from its own repository and is a viewer/approval surface, not a remote shell: LAN only, no cloud push, previews capped at 4 MiB, editing and export stay on the desktop; it has no physical-device evidence, and the boundaries are listed in the Android docs.
- In hard-link mode, team collaboration expects writes to go through atomic replace; writing in place directly to a read-only member copy is refused to protect the shared baseline.
- Model quality, engine speed and long-media behaviour depend on your own environment and accounts.

## License

MIT, see [LICENSE](LICENSE). Third-party components and built-in skill sources are listed in [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md).
