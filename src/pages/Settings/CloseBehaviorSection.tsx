/**
 * CloseBehaviorSection — settings section for the main window close-button
 * behavior. The preference is machine-local (never synced); the "ask" option
 * reflects the unset state and re-enables the first-close dialog.
 */
import type { CloseBehavior } from '@bindings/CloseBehavior'
import { myToast } from '@components/ui/myToast'
import { Select, SettingRow, SettingSection } from '@components/ui/settings'
import { invoke } from '@tauri-apps/api/core'
import { errToStr } from '@utils/log'
import { createResource, type Component } from 'solid-js'

import { useI18n } from '~/i18n'

// Sentinel for the unset ("ask on close") state, which has no Rust-side
// enum member: the backend stores it as file absence.
const ASK_VALUE = 'ask'

export const CloseBehaviorSection: Component = () => {
  const { t } = useI18n()

  const [behavior, { mutate, refetch }] = createResource(
    async () => await invoke<CloseBehavior | null>('get_close_behavior')
  )

  const handleChange = async (value: string) => {
    // value comes from a <select>; the finite option set above makes the
    // cast safe (same pattern as ArchiveAlgo in GameTab).
    const next = value === ASK_VALUE ? null : (value as CloseBehavior)
    mutate(next)
    try {
      await invoke('set_close_behavior', { behavior: next })
    } catch (error) {
      void refetch()
      myToast({ message: errToStr(error), variant: 'error' })
    }
  }

  return (
    <SettingSection title={t('settings.closeBehavior.self')}>
      <SettingRow
        description={t('settings.closeBehavior.desc')}
        label={t('settings.closeBehavior.label')}
      >
        <Select
          onChange={e => {
            void handleChange(e.currentTarget.value)
          }}
          options={[
            { label: t('settings.closeBehavior.ask'), value: ASK_VALUE },
            {
              label: t('settings.closeBehavior.minimizeToTray'),
              value: 'minimizeToTray'
            },
            { label: t('settings.closeBehavior.exit'), value: 'exit' }
          ]}
          value={behavior() ?? ASK_VALUE}
        />
      </SettingRow>
    </SettingSection>
  )
}
