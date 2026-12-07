---
id: run-e2e-in-master-verify
description: browser e2e lives only on the e2e branch; master's pnpm verify never runs it, so UI-wiring regressions slip through unit tests
status: open
priority: 2
type: task
tags: [testing, e2e]
created_at: 2026-12-08T14:56:31.3460774Z
updated_at: 2026-12-08T14:56:31.3460774Z
---
The GameEditModal snapshot-aliasing bug (edits silently discarded, fixed in 93b98bf) passed every unit test because the tests modeled the snapshot and the store backing as separate objects, while the component aliased the two. Only the production-bundle e2e caught it. But the e2e suite (fake Tauri IPC + Playwright, infra commit 2ccb508 on the e2e branch) never runs in day-to-day master work, and the e2e branch needs periodic rebasing plus @playwright/test pinned to the locally installed Chromium build.

Options to evaluate:
- merge the e2e infra into master and wire 'pnpm e2e' into verify (needs .oxlintrc.json e2e override, tsconfig include, .gitignore .report entry)
- or a pre-release checklist step that rebases e2e onto master and runs the suite
- keep baselines timezone-dependent (win32); CI would need snapshot regeneration per platform