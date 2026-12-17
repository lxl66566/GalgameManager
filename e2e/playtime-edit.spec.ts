/// Daily-playtime editor e2e against the production bundle: the exact flow
/// reported as "saving has no effect" — edit one day's hours in
/// DailyPlaytimeEditModal, save, then verify (a) the wire patch carries the
/// merged dailyPlaytime + delta-adjusted useTime, and (b) the page's derived
/// numbers (row duration, range total) update from the store without any
/// backend echo (`patch_config` emits nothing; the store is optimistic).
/// Also covers the game-edit dialog's total-useTime edit on the Game page.

import { expect, test, type Page } from '@playwright/test'

import {
  formatDuration,
  localeFirstWeekday,
  resolveSelection
} from '../src/pages/Statistics/timeRange'
import { buildStatisticsConfig, FIXED_NOW_MS } from './fixtures/statistics'
import { installTauriMocks } from './mocks/tauriIpc'

// en-US short units, mirroring the en-US dictionary's `unit.*Short`.
const UNITS = { hour: 'h', minute: 'm', second: 's' }

const key = (offset: number, index: number): string =>
  resolveSelection(
    { granularity: 'week', offset },
    localeFirstWeekday('en-US'),
    new Date(FIXED_NOW_MS),
    0
  ).buckets[index]!.key

/** Alpha's current-week playtime in the fixture. */
const K_TUE = key(0, 1)
const K_SAT = key(0, 5)
const K_PREV = key(-1, 1)

let pageErrors: string[] = []

test.beforeEach(async ({ page }) => {
  pageErrors = []
  page.on('pageerror', error => pageErrors.push(String(error)))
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

/** All patch_config invokes so far, wire payloads as recorded by the mock. */
const patchInvokes = (page: Page) =>
  page.evaluate(() =>
    window.__E2E_INVOKES__.filter(i => i.cmd === 'patch_config').map(i => i.args?.patch)
  )

test('editing one day updates the patch payload and the derived UI', async ({ page }) => {
  const editButton = page
    .locator('[data-game-id="1"]')
    .getByTitle("Edit this game's daily playtime")
  await editButton.click()

  const modal = page.getByRole('dialog')
  await expect(modal).toBeVisible()

  // Alpha's Tuesday entry: 3720 s = 1 h 2 m. Bump the hours to 2.
  const tueRow = modal.locator(`[data-date="${K_TUE}"]`)
  await expect(tueRow).toBeVisible()
  const hourInput = tueRow.locator('input[type="number"]').first()
  await expect(hourInput).toHaveValue('1')
  await hourInput.fill('2')

  // Footer preview: draft total 7320+240+1800 = 9360 s.
  await expect(modal.getByText(/Total:/)).toContainText(formatDuration(9360, UNITS))

  await page.getByRole('button', { exact: true, name: 'Save' }).click()

  const patches = await patchInvokes(page)
  expect(patches).toEqual([
    {
      games: [
        {
          id: 1,
          op: 'modify',
          value: {
            dailyPlaytime: { [K_PREV]: 1800, [K_SAT]: 240, [K_TUE]: 7320 },
            useTime: [9360, 0]
          }
        }
      ]
    }
  ])

  // Modal closed, rows re-render from the store: Alpha current-week total
  // 7320+240 = 7560 s; toolbar total 15960-3720+7320 = 19560 s.
  await expect(modal).toBeHidden()
  const alphaRow = page.locator('[data-game-id="1"]')
  await expect(alphaRow).toContainText(formatDuration(7560, UNITS))
  await expect(page.getByText("This week's playtime")).toContainText(
    formatDuration(19560, UNITS)
  )
})

test('editing total useTime in the game dialog updates patch and card', async ({
  page
}) => {
  await page.goto('/')
  await expect(page.getByTitle('Alpha')).toBeVisible()
  await expect(page.getByText('1h36m')).toBeVisible()

  await page.getByTitle('Alpha').locator('..').hover()
  await page.getByTitle('Edit Game Settings').first().click()
  const modal = page.getByRole('dialog')
  await expect(modal).toBeVisible()

  // Only the useTime fields are number inputs in this dialog: 1 h 36 m.
  const hourInput = modal.locator('input[type="number"]').first()
  await expect(hourInput).toHaveValue('1')
  await hourInput.fill('2')
  await expect(hourInput).toHaveValue('2')

  await page.getByRole('button', { exact: true, name: 'Save' }).click()

  // 5760 s (1h36m) -> 2h36m = 9360 s; the diff ships only useTime.
  const patches = await patchInvokes(page)
  expect(patches).toEqual([
    { games: [{ id: 1, op: 'modify', value: { useTime: [9360, 0] } }] }
  ])
  await expect(modal).toBeHidden()
  await expect(page.getByText('2h36m')).toBeVisible()
})
