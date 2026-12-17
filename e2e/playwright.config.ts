import { defineConfig, devices } from '@playwright/test'

// Browser-only e2e: the real frontend bundle runs in Chromium against a fake
// Tauri IPC backend (see e2e/mocks/tauriIpc.ts) — no Rust binary involved.
// The web server serves the production build via `vite preview`, so run
// `pnpm build` first (or use the `pnpm e2e` script, which does both).
//
// `testDir` is explicit: scanning the project root would pick up vitest
// specs and crash on import.
export default defineConfig({
  expect: {
    toHaveScreenshot: {
      // Charts are mostly flat colors / text; a small pixel budget absorbs
      // antialiasing jitter without hiding real regressions.
      maxDiffPixelRatio: 0.01
    }
  },
  forbidOnly: !!process.env.CI,
  fullyParallel: false,
  outputDir: '.report',
  reporter: [['list']],
  testDir: '.',
  timeout: 30_000,
  use: {
    ...devices['Desktop Chrome'],
    baseURL: 'http://localhost:8377',
    // Pin the locale: weekday labels, date formatting and the UI language
    // all flow through Intl. (The timezone cannot be pinned on Windows; the
    // frozen clock in the mock handles date determinism instead.)
    locale: 'en-US',
    viewport: { height: 800, width: 1280 }
  },
  webServer: {
    // Default webServer cwd is the test dir (e2e/), where vite preview
    // cannot find dist/ — run it from the project root.
    command: 'pnpm exec vite preview --port 8377 --strictPort',
    cwd: '..',
    reuseExistingServer: false,
    timeout: 60_000,
    url: 'http://localhost:8377'
  },
  workers: 1
})
