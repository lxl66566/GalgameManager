# Browser e2e tests

The real production frontend bundle runs in Chromium against a **fake Tauri IPC
backend** — no Rust binary is involved. This covers UI/UX regressions that
vitest's pure-function tests cannot see, at a fraction of the cost of full
front-back e2e (tauri-driver / CDP).

## Layout

- `mocks/tauriIpc.ts` — self-contained in-page fake of the Tauri API surface
  (`__TAURI_INTERNALS__`): command handlers, event listeners, and a frozen
  clock (`new Date()` / `Date.now()` return a fixed instant). Unmocked
  commands reject loudly, so missing coverage fails the test instead of
  silently succeeding. No native code, no filesystem, no network — hardcoded
  paths like `~/.config/GalgameManager/...` are never touched.
- `fixtures/` — deterministic Config fixtures plus the expected rendered
  output (labels, durations, colors, widths), all derived from the same
  `timeRange` helpers the page uses.
- `statistics-charts.spec.ts` — the two linked statistics charts (d3 stacked
  chart + per-game progress bars): deterministic rendering (pixel baselines),
  data binding, period navigation, and both hover-linkage directions.
- `*-snapshots/` — committed pixel baselines for `toHaveScreenshot`.

## Running

```sh
pnpm e2e        # build + run headless
pnpm e2e:headed # debug an existing build with a visible browser
```

After an **intentional** rendering change, refresh baselines:

```sh
pnpm exec playwright test -c e2e/playwright.config.ts --update-snapshots
```

## Constraints & caveats

- Playwright must match the locally installed Chromium build
  (`%LOCALAPPDATA%\ms-playwright`); `@playwright/test` is pinned accordingly
  (1.64.x ↔ chromium-1248). Do not blindly upgrade.
- Chromium cannot override the timezone on Windows, so the concrete dates in
  baselines depend on the machine's timezone; the frozen clock only keeps
  them stable over time. Regenerate baselines after a timezone change.
- Each new spec adds baseline maintenance cost — new cases must be deliberate
  and user-specified, not exploratory.
- d3 transitions are not paused by Playwright's animation disabling; wait for
  the transition duration (280 ms) before `toHaveScreenshot`.
