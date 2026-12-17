/// Statistics page e2e: the two linked charts (d3 stacked bars + per-game
/// progress bars) must render deterministically and respond to navigation
/// and hover with the right data. The fake IPC backend serves a fixed
/// Config and the clock is frozen (see fixtures/statistics.ts), so both
/// DOM assertions and pixel baselines are stable.

import { expect, test, type Page } from '@playwright/test'

import {
  buildStatisticsConfig,
  expectedColorOf,
  expectedCurrentWeek,
  expectedPrevWeek,
  FIXED_NOW_MS,
  tooltipTitle
} from './fixtures/statistics'
import { installTauriMocks } from './mocks/tauriIpc'

// Uncaught page errors / console errors must stay empty — they are often the
// first symptom of a UI regression.
let pageErrors: string[] = []

test.beforeEach(async ({ page }) => {
  pageErrors = []
  page.on('pageerror', error => {
    pageErrors.push(String(error))
  })
  page.on('console', message => {
    if (message.type() === 'error') pageErrors.push(message.text())
  })

  await page.addInitScript(installTauriMocks, {
    config: buildStatisticsConfig(),
    fixedNowMs: FIXED_NOW_MS
  })
  await page.goto('/Statistics')
  await expect(page.getByRole('heading', { name: 'Statistics' })).toBeVisible()
})

test.afterEach(() => {
  expect(pageErrors).toEqual([])
})

/** The popover trigger showing the selected range, e.g. '2025-07-13 - 2025-07-19'. */
const rangeLabel = (page: Page) => page.getByTitle('Pick a date to jump to its period')

const chart = (page: Page) => page.getByTestId('stats-chart')

const gameBars = (page: Page) => page.getByTestId('stats-game-bars')

const rows = (page: Page) => gameBars(page).locator('[data-game-id]')

test('renders the stacked chart and per-game bars for the current week', async ({
  page
}) => {
  await expect(chart(page)).toBeVisible()
  await expect(gameBars(page)).toBeVisible()

  await expect(rangeLabel(page)).toHaveText(expectedCurrentWeek.rangeLabel)
  await expect(page.getByText("This week's playtime")).toBeVisible()
  await expect(page.getByText(expectedCurrentWeek.total, { exact: true })).toBeVisible()

  await expect(chart(page)).toHaveScreenshot()
  await expect(gameBars(page)).toHaveScreenshot()
})

test('per-game rows sort descending and bind playtime to bar width', async ({ page }) => {
  const list = rows(page)
  await expect(list).toHaveCount(3)

  for (const [index, expected] of expectedCurrentWeek.rows.entries()) {
    const row = list.nth(index)
    await expect(row).toHaveAttribute('data-game-id', String(expected.id))
    await expect(row.getByText(expected.name, { exact: true })).toBeVisible()
    await expect(row.getByText(expected.duration, { exact: true })).toBeVisible()
    // The name span carries the game's chart color.
    await expect(row.locator('span[style]')).toHaveCSS(
      'color',
      expectedColorOf(expected.id)
    )
    // Bar width is bound to playtime; Chromium truncates the serialized
    // percentage, so compare numerically instead of via attribute string.
    const bar = row.locator('[style*="background-color"]')
    const style = await bar.getAttribute('style')
    const widthPct = Number(/width: ([\d.]+)%/.exec(style ?? '')?.[1])
    expect(widthPct).toBeCloseTo(expected.widthPct, 4)
  }
})

test('navigating to the previous week updates both charts', async ({ page }) => {
  await page.getByRole('button', { name: 'Previous period' }).click()

  await expect(rangeLabel(page)).toHaveText(expectedPrevWeek.rangeLabel)
  await expect(page.getByText("That week's playtime")).toBeVisible()
  await expect(page.getByText(expectedPrevWeek.total, { exact: true })).toBeVisible()

  const list = rows(page)
  await expect(list).toHaveCount(2)
  for (const [index, expected] of expectedPrevWeek.rows.entries()) {
    const row = list.nth(index)
    await expect(row).toHaveAttribute('data-game-id', String(expected.id))
    await expect(row.getByText(expected.duration, { exact: true })).toBeVisible()
  }

  // d3 range switches animate (280 ms); settle before taking baselines.
  await page.waitForTimeout(400)
  await expect(chart(page)).toHaveScreenshot()
  await expect(gameBars(page)).toHaveScreenshot()
})

test('hovering a per-game row focuses that game in the stacked chart', async ({
  page
}) => {
  // Beta (id 2) is the longest total in the current week. Row hover only
  // drives the chart's focus mode (re-basing that game's segments); it does
  // NOT dim the other rows — that is chart-segment-hover behavior.
  await rows(page).filter({ hasText: 'Beta' }).hover()

  // d3 re-stacks the focused game onto the baseline; settle first.
  await page.waitForTimeout(400)
  await expect(chart(page)).toHaveScreenshot()
})

test('hovering a chart column scopes the list and shows the tooltip', async ({
  page
}) => {
  // One transparent overlay rect per bucket, in bucket order.
  const overlay = chart(page).locator('svg g.overlay rect')
  await expect(overlay).toHaveCount(7)

  // Day 3 holds Beta's 7200 s session — the only game that day.
  await overlay.nth(3).hover()

  const tipTitle = tooltipTitle(3)
  await expect(page.getByText(tipTitle, { exact: true })).toBeVisible()

  const list = rows(page)
  await expect(list).toHaveCount(1)
  await expect(list.first()).toHaveAttribute('data-game-id', '2')

  // Includes the tooltip (it lives inside the chart container).
  await expect(chart(page)).toHaveScreenshot()
  await expect(gameBars(page)).toHaveScreenshot()
})
