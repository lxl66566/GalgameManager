/**
 * CloseBehaviorPrompt — one-time dialog for the main window's close-button
 * behavior (hide to tray / quit). Shown when the backend emits
 * `close://prompt`, i.e. the window was closed with no stored preference on
 * this machine. Picking a behavior applies it immediately via `request_close`
 * and, if the remember checkbox is checked, persists it locally (never
 * synced). Dismissing the dialog keeps the window open.
 */
import type { CloseBehavior } from '@bindings/CloseBehavior'
import { Button } from '@components/ui/controls'
import FullScreenMask from '@components/ui/FullScreenMask'
import { myToast } from '@components/ui/myToast'
import { invoke } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'
import { errToStr } from '@utils/log'
import { createSignal, onCleanup, onMount, Show, type Component } from 'solid-js'

import { useI18n } from '~/i18n'

export const CloseBehaviorPrompt: Component = () => {
  const { t } = useI18n()
  const [open, setOpen] = createSignal(false)
  const [remember, setRemember] = createSignal(true)

  onMount(() => {
    let unlisten: (() => void) | undefined
    let disposed = false
    void listen('close://prompt', () => setOpen(true)).then(fn => {
      if (disposed) fn()
      else unlisten = fn
    })
    onCleanup(() => {
      disposed = true
      unlisten?.()
    })
  })

  const choose = async (behavior: CloseBehavior) => {
    setOpen(false)
    try {
      await invoke('request_close', { behavior, remember: remember() })
    } catch (error) {
      myToast({ message: errToStr(error), variant: 'error' })
    }
  }

  return (
    <Show when={open()}>
      <FullScreenMask onClose={() => setOpen(false)}>
        <div class="w-96 rounded-xl border border-gray-200 bg-white p-5 shadow-2xl dark:border-gray-700 dark:bg-gray-800">
          <h2 class="text-lg font-bold text-gray-900 dark:text-white">
            {t('settings.closeBehavior.promptTitle')}
          </h2>
          <p class="mt-2 text-sm leading-relaxed text-gray-500 dark:text-gray-400">
            {t('settings.closeBehavior.promptDesc')}
          </p>
          <label class="mt-4 flex w-fit cursor-pointer items-center gap-2 text-sm text-gray-600 dark:text-gray-300">
            <input
              checked={remember()}
              class="h-4 w-4 cursor-pointer accent-blue-500"
              onChange={e => setRemember(e.currentTarget.checked)}
              type="checkbox"
            />
            {t('settings.closeBehavior.remember')}
          </label>
          <div class="mt-5 flex justify-end gap-2">
            <Button onClick={() => void choose('minimizeToTray')} variant="outline">
              {t('settings.closeBehavior.minimizeToTray')}
            </Button>
            <Button onClick={() => void choose('exit')} variant="primary">
              {t('settings.closeBehavior.exit')}
            </Button>
          </div>
        </div>
      </FullScreenMask>
    </Show>
  )
}
