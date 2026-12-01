/// Deterministic Config fixture for the statistics-page e2e test.
///
/// Everything is derived from one fixed instant (FIXED_NOW_MS) through the
/// same timeRange helpers the page uses, so the rendered charts stay
/// byte-identical across runs — only the system timezone influences which
/// concrete week is "current" (Chromium cannot override it on Windows).

import type { Config } from '@bindings/Config'
import type { Game } from '@bindings/Game'
import type { PluginMetadatas } from '@bindings/PluginMetadatas'
import type { Settings } from '@bindings/Settings'

import { goldenColor } from '../../src/pages/Statistics/gameColors'
import {
  addDays,
  dateKey,
  formatDuration,
  localeFirstWeekday,
  resolveSelection,
  type Bucket
} from '../../src/pages/Statistics/timeRange'

/** Fixed "now": midday UTC so the local date matches in most timezones. */
export const FIXED_NOW_MS = Date.parse('2025-07-13T12:00:00Z')

const FIRST_WEEKDAY = localeFirstWeekday('en-US')
/** en-US short units, mirrors the en-US dictionary's `unit.*Short`. */
const UNITS = { hour: 'h', minute: 'm', second: 's' }

const weekBuckets = (offset: number): Bucket[] =>
  resolveSelection(
    { granularity: 'week', offset },
    FIRST_WEEKDAY,
    new Date(FIXED_NOW_MS),
    0
  ).buckets

/** `YYYY-MM-DD - YYYY-MM-DD` header label, exactly as the page renders it. */
const rangeLabel = (offset: number): string => {
  const range = resolveSelection(
    { granularity: 'week', offset },
    FIRST_WEEKDAY,
    new Date(FIXED_NOW_MS),
    0
  )
  return `${dateKey(range.start)} - ${dateKey(addDays(range.end, -1))}`
}

/** dailyPlaytime key of day `index` (0 = week start) at `offset`. */
const key = (offset: number, index: number): string => weekBuckets(offset)[index]!.key

// ── playtime data ─────────────────────────────────────────────────────
// Current week (offset 0) plays three games on distinct days; the previous
// week has sparser data so the navigation test gets a visually different
// chart (minutes unit, fewer rows, different stacking).

interface GameFixture {
  dailyPlaytime: Record<string, number>
  id: number
  name: string
}

const gameData: GameFixture[] = [
  {
    dailyPlaytime: { [key(0, 1)]: 3720, [key(0, 5)]: 240, [key(-1, 1)]: 1800 },
    id: 1,
    name: 'Alpha'
  },
  {
    dailyPlaytime: { [key(0, 0)]: 1200, [key(0, 3)]: 7200, [key(-1, 6)]: 600 },
    id: 2,
    name: 'Beta'
  },
  { dailyPlaytime: { [key(0, 4)]: 3600 }, id: 3, name: 'Gamma' }
]

const game = (g: GameFixture): Game => ({
  addedTime: '2025-01-01T00:00:00.000Z',
  coverColor: undefined,
  dailyPlaytime: g.dailyPlaytime,
  excutablePath: null,
  id: g.id,
  imageSha256: null,
  imageUrl: null,
  lastPlayedTime: null,
  lastUploadTime: null,
  name: g.name,
  plugins: undefined,
  savePaths: [],
  steam: undefined,
  useTime: [Object.values(g.dailyPlaytime).reduce((sum, secs) => sum + secs, 0), 0]
})

const settings: Settings = {
  appearance: {
    extractCoverColor: false,
    language: 'en-US',
    theme: 'light',
    timeDisplay: {
      absoluteFormat: 'YYYY-MM-DD HH:mm',
      format: 'relative',
      language: 'auto'
    }
  },
  archive: {
    algorithm: 'squashfsZstd',
    backupBeforeRestore: false,
    level: 3
  },
  // 0 disables the auto-upload interval service (see AutoUploadService)
  autoCheckUpdate: false,
  autoSyncInterval: 0,
  configDailyBackup: false,
  launch: { dailyStat: true, dayStart: 0, precisionMode: false },
  storage: {
    local: { path: '' },
    provider: 'none',
    s3: { accessKey: '', bucket: '', endpoint: null, region: '', secretKey: '' },
    webdav: { endpoint: '', password: null, rootPath: '', username: '' }
  },
  syncIoTimeoutSecs: 30,
  syncNonIoTimeoutSecs: 10
}

const pluginMetadatas: PluginMetadatas = {
  autoUpload: {
    autoAdd: false,
    configDefaults: { maxKept: 0, retentionScope: 'both' },
    enabled: false
  },
  execute: {
    autoAdd: false,
    configDefaults: {
      cmd: '',
      currentDir: '',
      env: {},
      exitSignal: 'none',
      on: 'beforeGameStart',
      passExePath: false
    },
    enabled: false
  },
  gameWrapper: {
    autoAdd: false,
    configDefaults: { cmd: '', currentDir: '', env: {} },
    enabled: false
  },
  localeEmulator: {
    autoAdd: false,
    configDefaults: { cmd: '' },
    enabled: false
  },
  translator: {
    autoAdd: false,
    configDefaults: { cmd: '', currentDir: '', exitSignal: 'sigterm' },
    enabled: false
  },
  voiceSpeedup: {
    autoAdd: false,
    configDefaults: { arch: 'auto', provider: 'mmdevapi', speed: 1 },
    enabled: false
  },
  voiceZerointerrupt: {
    autoAdd: false,
    configDefaults: { arch: 'auto' },
    enabled: false
  },
  wine: {
    autoAdd: false,
    configDefaults: {
      arch: 'win64',
      dllOverrides: {},
      esync: false,
      extraEnv: {},
      fsync: false,
      killWineserverOnExit: false,
      locale: '',
      prefix: ''
    },
    enabled: false
  }
}

export const buildStatisticsConfig = (): Config => ({
  dbVersion: 1,
  devices: [],
  games: gameData.map(game),
  lastSync: null,
  lastUpdated: '2025-01-01T00:00:00.000Z',
  lastUploaded: null,
  pluginMetadatas,
  settings
})

// ── expected rendered output ───────────────────────────────────────────

export interface ExpectedRow {
  /** duration text, e.g. '2 h 20 m' */
  duration: string
  /** game id shown in `data-game-id` */
  id: number
  /** game display name */
  name: string
  /** bar width as a percentage of the longest row (fraction of 100) */
  widthPct: number
}

interface ExpectedWeek {
  rangeLabel: string
  /** rows sorted descending, as the per-game list renders them */
  rows: ExpectedRow[]
  /** total playtime text shown in the toolbar */
  total: string
}

const expectedRows = (totals: Record<number, number>): ExpectedRow[] => {
  const max = Math.max(...Object.values(totals))
  return (
    gameData
      .map(g => ({ ...g, secs: totals[g.id] ?? 0 }))
      // The list only renders games with playtime in scope.
      .filter(g => g.secs > 0)
      .toSorted((a, b) => b.secs - a.secs)
      .map(g => ({
        duration: formatDuration(g.secs, UNITS),
        id: g.id,
        name: g.name,
        widthPct: (g.secs / max) * 100
      }))
  )
}

/** Current-week totals per game id: Alpha 3960s, Beta 8400s, Gamma 3600s. */
const currentTotals: Record<number, number> = { 1: 3960, 2: 8400, 3: 3600 }
const prevTotals: Record<number, number> = { 1: 1800, 2: 600 }

export const expectedCurrentWeek: ExpectedWeek = {
  rangeLabel: rangeLabel(0),
  rows: expectedRows(currentTotals),
  total: formatDuration(15960, UNITS)
}

export const expectedPrevWeek: ExpectedWeek = {
  rangeLabel: rangeLabel(-1),
  rows: expectedRows(prevTotals),
  total: formatDuration(2400, UNITS)
}

/** Tooltip title of day `index` in the current week, as rendered by d3. */
export const tooltipTitle = (index: number): string => {
  const bucket = weekBuckets(0)[index]!
  const weekday = new Intl.DateTimeFormat('en-US', { weekday: 'short' }).format(
    bucket.start
  )
  return `${dateKey(bucket.start)} ${weekday}`
}

/** Golden-angle fallback color of a game id, in the computed rgb() form
 *  Chromium reports through `getComputedStyle` (extractCoverColor is off). */
export const expectedColorOf = (id: number): string => hslToRgbCss(goldenColor(id))

/** Convert an opaque `hsl(h, s%, l%)` string to the `rgb(r, g, b)` form
 *  Chromium normalizes colors to, so assertions can use getComputedStyle. */
function hslToRgbCss(hsl: string): string {
  const match = /^hsl\(([\d.]+), ([\d.]+)%, ([\d.]+)%\)$/.exec(hsl)
  if (!match) throw new Error(`unparseable hsl color: ${hsl}`)
  const [hRaw, sRaw, lRaw] = match.slice(1) as [string, string, string]
  const s = Number(sRaw) / 100
  const l = Number(lRaw) / 100
  const c = (1 - Math.abs(2 * l - 1)) * s
  const hp = (Number(hRaw) / 60) % 2
  const x = c * (1 - Math.abs(hp - 1))
  const sector = Math.floor(Number(hRaw) / 60) % 6
  const sectorTable: [number, number, number][] = [
    [c, x, 0],
    [x, c, 0],
    [0, c, x],
    [0, x, c],
    [x, 0, c],
    [c, 0, x]
  ]
  const rgb = sectorTable[sector]
  const r = rgb?.[0] ?? 0
  const g = rgb?.[1] ?? 0
  const b = rgb?.[2] ?? 0
  const m = l - c / 2
  const to255 = (v: number): number => Math.round((v + m) * 255)
  return `rgb(${to255(r)}, ${to255(g)}, ${to255(b)})`
}
