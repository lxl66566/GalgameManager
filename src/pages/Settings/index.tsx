import { Tabs } from '@components/ui/tabs'
import { createSignal, Match, Switch, type Component } from 'solid-js'

import { useI18n } from '~/i18n'

import { DeviceTab } from './DeviceTab'
import { GameTab } from './GameTab'
import { PreferencesTab } from './PreferencesTab'
import { StorageTab } from './StorageTab'

type TabKey = 'device' | 'game' | 'general' | 'preferences'

// Module-level signal: survives SettingsPage mount/unmount cycles caused by
// route changes, so switching away and back keeps the active sub-page.
// (Resets on full reload, which is fine for ephemeral UI state.)
// Note: URL query (`?tab=`) was considered but the sidebar's `<A href="/Settings">`
// strips the query on every navigation, so it can't survive sidebar clicks.
const [activeTab, setActiveTab] = createSignal<TabKey>('general')

export const SettingsPage: Component = () => {
  const { t } = useI18n()

  return (
    <div class="flex h-full flex-col text-gray-900 dark:text-gray-100">
      <div class="flex flex-shrink-0 flex-col bg-white px-5 pt-3 pb-0 dark:bg-gray-900">
        <h1 class="text-2xl font-bold">{t('settings.self')}</h1>

        <Tabs
          items={[
            { key: 'general', label: t('settings.tabs.general') },
            { key: 'game', label: t('settings.tabs.game') },
            { key: 'device', label: t('settings.tabs.device') },
            { key: 'preferences', label: t('settings.tabs.preferences') }
          ]}
          onChange={setActiveTab}
          value={activeTab()}
        />
      </div>

      <main class="flex-1 overflow-y-auto p-6 sm:p-8">
        <div class="mx-auto max-w-4xl">
          <Switch>
            <Match when={activeTab() === 'general'}>
              <StorageTab />
            </Match>
            <Match when={activeTab() === 'game'}>
              <GameTab />
            </Match>
            <Match when={activeTab() === 'device'}>
              <DeviceTab />
            </Match>
            <Match when={activeTab() === 'preferences'}>
              <PreferencesTab />
            </Match>
          </Switch>
        </div>
      </main>
    </div>
  )
}

export default SettingsPage
