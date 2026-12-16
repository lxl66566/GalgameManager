---
id: upgrade-solidjs-2
description: solid-js is held at 1.9.20; Solid 2.0 blocked by kobalte 2.x, router 2.x, vite-plugin-solid 3.x prerelease, and solid-toast having no Solid 2 release
status: open
priority: 2
type: task
tags: [frontend, deps, solidjs]
created_at: 2026-12-17T03:22:36.2903592Z
updated_at: 2026-12-17T03:22:38.4285432Z
---
Upgrade the frontend from solid-js 1.9.20 to the Solid 2.0 line (2.0.5 is latest). Current state and concrete blockers, verified 2026-12-17:

- **virtua**: 0.56.0 is Solid 2 only. Its `solid` entry imports `omit`/`onSettled` from `solid-js/internal` and peers on `solid-js >=2.0`; under 1.9.20 `vite build` fails with `"./internal" is not exported ... from package solid-js`. The deps commit therefore pins `virtua` back to `^0.55.0`.
- **@kobalte/core**: installed 0.13.15 peers on `solid-js ^1.9.8`; Solid 2 support is in 2.1.1 (`solid-js ^2.0.0`, `@solidjs/web ^2.0.0`). 8 files import `@kobalte/core`.
- **@solidjs/router**: installed 1.0.3 (`v1-latest`) peers on `solid-js ^1.8.6`; Solid 2 needs 2.0.1 (`solid-js ^2.0.0`, `@solidjs/web ^2.0.0`, `filesystem-routing >=0.4.0`).
- **solid-toast**: latest is still 0.5.0 and peers on `solid-js ^1.5.4`; there is no Solid 2 release (only the stale `0.5.0-alpha.0` tag). Used for all user-facing toasts (`src/App.tsx`, `src/components/ui/myToast.tsx`, SyncModal, Game pages, Settings, store), so it must be replaced or forked.
- **vite-plugin-solid**: latest 2.11.17 peers on `solid-js ^1.7.2`; Solid 2 support only exists in the 3.0.0-next.27 prerelease. v2 also wires solid-refresh for HMR, which is Solid 1 only.
- **@solid-primitives/i18n**: 3.0.1 already declares peers `solid-js ^2.0.0` + `@solidjs/web ^2.0.0` while the tree runs 1.9.20 (`pnpm peers check` already reports it; builds only because the used surface still works). `@solidjs/web@2.0.4` is pulled in and imports `solid-js/internal`.
- `solid-icons` 2.0.0 already accepts `>=1.7.0 || ^2.0.0`, no blocker.

Renovate: `.github/renovate.json` disables auto-updates for `solid-js`, `@solidjs/web`, `@kobalte/core`, `@solidjs/router`, `solid-toast`, `solid-icons`, `@solid-primitives/i18n`, `vite-plugin-solid` and `virtua` until this upgrade lands; re-enable them in the same commit that migrates.

Migration surface in this repo:
- 51 src files import from `solid-js`, `solid-js/web` (`render`, `Dynamic` x4), or `solid-js/store` (`createStore`/`produce`/`reconcile`/`unwrap` in store/index.tsx and edit modals).
- `pnpm peers check` also flags `unocss-preset-scrollbar-hide@1.0.1` wanting `unocss ^0.40.0` (unrelated to Solid 2).

Next slice: audit Solid 2 breaking changes against these imports, then upgrade solid-js + @solidjs/web together with kobalte 2.x, router 2.x, vite-plugin-solid 3.x, restore virtua 0.56, and settle solid-toast (replace/fork) before running `pnpm verify`.
