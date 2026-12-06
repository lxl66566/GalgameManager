/// Store-level flows for backend-owned game fields: the game-edit dialog's
/// useTime edit (refreshBackendOwnedFields + replaceGame diff) and the
/// statistics daily-playtime editor (editGamePlaytime). Guards the whole
/// TS-side chain: store mutation + the exact patch payload shape sent over
/// IPC (mirrors the Rust round-trip test in `db::tests`).

import type { Config } from '@bindings/Config'
import type { Game } from '@bindings/Game'
import type { ListPatchOp } from '@bindings/ListPatchOp'
import { beforeEach, describe, expect, it, vi } from 'vitest'

type AnyFn = (...args: unknown[]) => unknown

const { invokeMock, myToastMock, toast, toastBase } = vi.hoisted(() => ({
  invokeMock: vi.fn<AnyFn>(),
  myToastMock: vi.fn<AnyFn>(),
  toast: {
    dismiss: vi.fn<AnyFn>(),
    error: vi.fn<AnyFn>(),
    loading: vi.fn<AnyFn>(),
    success: vi.fn<AnyFn>()
  },
  toastBase: vi.fn<AnyFn>()
}))

vi.mock('@tauri-apps/api/core', () => ({ invoke: invokeMock }))
vi.mock('@components/ui/myToast', () => ({ myToast: myToastMock }))
// Real log() fires `invoke('log', ...)` IPC, which would pollute invokeMock.
vi.mock('@utils/log', () => ({
  errToStr: (value: unknown) => (value instanceof Error ? value.message : String(value)),
  log: {
    error: vi.fn<AnyFn>(),
    info: vi.fn<AnyFn>(),
    warn: vi.fn<AnyFn>()
  }
}))
vi.mock('solid-toast', () => ({
  default: Object.assign(toastBase, {
    dismiss: toast.dismiss,
    error: toast.error,
    loading: toast.loading,
    success: toast.success
  })
}))

const game = (id: number, extra: Partial<Game>): Game => ({
  addedTime: '2026-01-01T00:00:00Z',
  excutablePath: null,
  id,
  imageSha256: null,
  imageUrl: null,
  lastPlayedTime: null,
  lastUploadTime: null,
  name: `g${id}`,
  plugins: [],
  savePaths: [],
  steam: null,
  useTime: [0, 0],
  ...extra
})

const loadStore = async (games: Game[]) => {
  vi.resetModules()
  globalThis.__INITIAL_CONFIG__ = {
    games,
    settings: {}
  } as unknown as Config
  // Import @utils/patch from the same (post-reset) module graph so it shares
  // one solid-js instance with the store — cross-instance unwrap() cannot see
  // the other instance's $RAW symbol and leaves store proxies wrapped.
  const store = await import('~/store')
  const patch = await import('@utils/patch')
  return { ...store, patch } as const
}

const lastPatch = () => invokeMock.mock.calls.at(-1)?.[1] as { patch: unknown }

beforeEach(() => {
  vi.clearAllMocks()
  invokeMock.mockResolvedValue(undefined)
})

describe('game-edit dialog useTime edit (replaceGame)', () => {
  it('ships the edited useTime and updates the store', async () => {
    const base = game(1, { dailyPlaytime: { '2026-01-01': 100 }, useTime: [100, 0] })
    const { patch, useConfig } = await loadStore([base])
    const { refreshBackendOwnedFields } = patch
    const { actions, config } = useConfig()

    // Mirror GameEditModal's open/confirm sequence. The store is created
    // directly from the `base` object (no clone), so `base` doubles as the
    // open-time snapshot source; the live reference is the store game
    // resolved by id at save time (as the fixed confirm handler does).
    const baseGame = structuredClone(base)
    const edited = structuredClone(base)
    // updateDuration(h=1, m=30): 3600 + 1800 + (100 % 60)
    edited.useTime = [5400, 0]

    const payload = refreshBackendOwnedFields(
      baseGame,
      edited,
      config.games.find(g => g.id === 1)!
    )
    actions.replaceGame(0, payload)

    expect(config.games[0]!.useTime).toEqual([5400, 0])
    // dailyPlaytime is backend-owned and not editable here: taken from live.
    expect(config.games[0]!.dailyPlaytime).toEqual({ '2026-01-01': 100 })
    expect(invokeMock).toHaveBeenCalledWith('patch_config', {
      patch: { games: [{ id: 1, op: 'modify', value: { useTime: [5400, 0] } }] }
    })
  })

  it('keeps backend writes that landed while the dialog was open', async () => {
    // Backend writes reach the store via a config://updated / get_config
    // reconcile, which replaces the store's game objects wholesale. The
    // open-time `gameInfo` capture would be detached by that; the fixed
    // confirm handler resolves the live game by id instead.
    const base = game(1, { dailyPlaytime: { '2026-01-01': 100 }, useTime: [100, 0] })
    const { patch, useConfig } = await loadStore([base])
    const { diffGame, refreshBackendOwnedFields } = patch
    const { actions, config, refresh } = useConfig()

    const baseGame = structuredClone(base)
    const edited = structuredClone(base)
    edited.name = 'renamed'

    // Game loop bumps useTime + dailyPlaytime after the dialog opened; the
    // store picks it up through a full reconcile (get_config).
    const backend = game(1, {
      dailyPlaytime: { '2026-01-01': 400 },
      useTime: [200, 0]
    })
    invokeMock.mockResolvedValue({ games: [backend], settings: {} })
    await refresh()

    const payload = refreshBackendOwnedFields(
      baseGame,
      edited,
      config.games.find(g => g.id === 1)!
    )
    actions.replaceGame(0, payload)

    expect(config.games[0]!.name).toBe('renamed')
    // Backend-owned fields taken from the reconciled store, not the stale
    // open-time capture — and the patch carries only the user's edit.
    expect(config.games[0]!.useTime).toEqual([200, 0])
    expect(config.games[0]!.dailyPlaytime).toEqual({ '2026-01-01': 400 })
    expect(diffGame(base, config.games[0]!)).toEqual({ name: 'renamed' })
    expect(lastPatch().patch).toEqual({
      games: [{ id: 1, op: 'modify', value: { name: 'renamed' } }]
    })
  })
})

describe('daily-playtime editor (editGamePlaytime)', () => {
  it('replaces dailyPlaytime, adjusts useTime by the delta and patches both', async () => {
    const base = game(1, {
      dailyPlaytime: { '2026-01-01': 3600 },
      useTime: [7200, 0]
    })
    const { useConfig } = await loadStore([base])
    const { actions, config } = useConfig()

    // DailyPlaytimeEditModal handleSave: merged map + delta-adjusted useTime.
    const merged = { '2026-01-01': 7200 }
    const delta = 7200 - 3600
    const useTime: [number, number] = [
      Math.max(0, config.games[0]!.useTime[0] + delta),
      config.games[0]!.useTime[1]
    ]
    actions.editGamePlaytime(1, merged, useTime)

    expect(config.games[0]!.dailyPlaytime).toEqual(merged)
    expect(config.games[0]!.useTime).toEqual([10800, 0])
    const ops = lastPatch().patch as { games: ListPatchOp<Game, unknown, number>[] }
    expect(ops.games[0]).toEqual({
      id: 1,
      op: 'modify',
      value: { dailyPlaytime: merged, useTime: [10800, 0] }
    })
  })
})
