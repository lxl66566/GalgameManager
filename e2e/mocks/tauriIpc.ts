/// Fake Tauri IPC backend for browser e2e tests (see e2e/README.md).
///
/// Injected via `page.addInitScript(installTauriMocks, opts)` so it runs before
/// any app module — the real app bundle then boots in a plain browser with no
/// native side. Playwright serializes the function source and JSON-encodes the
/// single `opts` argument, so the function must be fully self-contained: no
/// imports, no closures over module scope.
///
/// The system timezone cannot be overridden by Chromium on Windows, so the
/// clock is frozen instead: `new Date()` and `Date.now()` return a fixed
/// instant, making all time-derived UI deterministic across runs.
/// No runtime imports: Playwright serializes this function's source.

import type { Config } from '@bindings/Config'

export interface E2eMockOptions {
  /** Initial Config served by `get_config` / injected as `__INITIAL_CONFIG__`. */
  config: unknown
  /** Fixed value for `new Date()` / `Date.now()`, in epoch ms. */
  fixedNowMs: number
}

declare global {
  interface Window {
    /** Emit a backend event to all listeners (stand-in for Rust `emit`). */
    __E2E_EMIT__: (event: string, payload: unknown) => void
    /** All invoke calls so far, for assertions. */
    __E2E_INVOKES__: { args: Record<string, unknown> | undefined; cmd: string }[]
  }
}

export function installTauriMocks(opts: E2eMockOptions): void {
  const fixedNowMs = opts.fixedNowMs
  const config = opts.config

  // Stands in for the Rust initialization_script (src-tauri/src/lib.rs):
  // both the theme bootstrap in index.html and the config store read it
  // before the bundle runs.
  window.__INITIAL_CONFIG__ = config as Config

  // ── frozen clock ─────────────────────────────────────────────────────
  // `new Date()` reads the native clock (not Date.now), so a subclass is
  // required; explicit-argument constructors stay untouched.
  class FakeDate extends Date {
    constructor(
      ...args:
        | []
        | [value: number | string]
        | [
            year: number,
            monthIndex: number,
            date?: number,
            hours?: number,
            minutes?: number,
            seconds?: number,
            ms?: number
          ]
    ) {
      if (args.length === 0) super(fixedNowMs)
      else if (args.length === 1) super(args[0])
      else
        super(
          args[0],
          args[1],
          ...(args.slice(2) as [number?, number?, number?, number?, number?])
        )
    }

    static override now(): number {
      return fixedNowMs
    }
  }
  // A class cannot express DateConstructor's callable form `Date(): string`,
  // so install via Object.assign (bypasses Window's property typing).
  Object.assign(window, { Date: FakeDate })

  // ── event listener bookkeeping (mirrors mocks.js from @tauri-apps/api) ──
  const callbacks = new Map<number, { fn: (data: unknown) => void; once: boolean }>()
  /** event name -> registered listener eventIds */
  const listeners = new Map<string, number[]>()
  let nextId = 1

  const transformCallback = (fn: (data: unknown) => void, once = false): number => {
    const id = nextId++
    callbacks.set(id, { fn, once })
    return id
  }
  const runCallback = (id: number, data: unknown): void => {
    const cb = callbacks.get(id)
    if (!cb) return
    if (cb.once) callbacks.delete(id)
    cb.fn(data)
  }
  const unregisterListener = (event: string, eventId: number): void => {
    listeners.set(
      event,
      (listeners.get(event) ?? []).filter(id => id !== eventId)
    )
    callbacks.delete(eventId)
  }

  const dispatch = (event: string, payload: unknown): void => {
    for (const id of listeners.get(event) ?? []) {
      // `id` is required: `once()` self-unlistens via `eventData.id`.
      runCallback(id, { event, id, payload })
    }
  }

  // ── command handlers ────────────────────────────────────────────────
  const num = (v: unknown): number => v as number
  const str = (v: unknown): string => v as string

  const handlers: Record<string, (args: Record<string, unknown>) => unknown> = {
    apply_remote_config: () => [null, false],
    check_update: () => ({ current: '1.4.4', type: 'upToDate' }),
    config_was_corrupted: () => false,
    device_id: () => 'e2e-device-0000',
    get_config: () => structuredClone(config),
    log: () => null,
    patch_config: () => null,
    'plugin:dialog|open': () => null,
    'plugin:dialog|save': () => null,
    'plugin:event|emit': args => {
      dispatch(str(args.event), args.payload)
      return null
    },
    'plugin:event|emit_to': args => {
      dispatch(str(args.event), args.payload)
      return null
    },
    'plugin:event|listen': args => {
      const event = str(args.event)
      const handler = num(args.handler)
      listeners.set(event, [...(listeners.get(event) ?? []), handler])
      return handler
    },
    'plugin:event|unlisten': args => {
      unregisterListener(str(args.event), num(args.eventId))
      return null
    },
    prepare_image: () => ['', null],
    running_game_ids: () => [],
    save_config: () => null,
    upload_config: () => 'uploaded'
  }

  const invokes: Window['__E2E_INVOKES__'] = []

  Object.assign(window, {
    __E2E_EMIT__: dispatch,
    __E2E_INVOKES__: invokes,
    __TAURI_EVENT_PLUGIN_INTERNALS__: { unregisterListener },
    __TAURI_INTERNALS__: {
      convertFileSrc: (filePath: string): string =>
        `http://galimg.localhost/${encodeURIComponent(filePath)}`,
      invoke: (cmd: string, args?: Record<string, unknown>): Promise<unknown> => {
        invokes.push({ args, cmd })
        const handler = handlers[cmd]
        // Loud failure: missing coverage must be discovered by the tests
        // instead of silently succeeding.
        if (!handler) {
          return Promise.reject(new Error(`e2e: unmocked tauri command: ${cmd}`))
        }
        try {
          return Promise.resolve(handler(args ?? {}))
        } catch (error) {
          return Promise.reject(error instanceof Error ? error : new Error(String(error)))
        }
      },
      runCallback,
      transformCallback,
      unregisterCallback: (id: number): void => {
        callbacks.delete(id)
      }
    }
  })
}
