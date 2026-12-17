import { type Game } from '@bindings/Game'
import { type SteamGameEntry } from '@bindings/SteamGameEntry'
import PathListEditor from '@components/PathListEditor'
import PluginSection from '@components/PluginSection'
import CachedImage from '@components/ui/CachedImage'
import { FieldHint } from '@components/ui/FieldHint'
import { FormField, FormPathInput } from '@components/ui/form'
import FullScreenMask from '@components/ui/FullScreenMask'
import { MODAL_LABEL } from '@components/ui/GameEditLabel'
import HoverExpandButton from '@components/ui/HoverExpandButton'
import { myToast } from '@components/ui/myToast'
import { useNavigate } from '@solidjs/router'
import { open } from '@tauri-apps/plugin-dialog'
import { errToStr } from '@utils/log'
import { refreshBackendOwnedFields } from '@utils/patch'
import { fuckBackslash, getParentPath } from '@utils/path'
import { isWindows } from '@utils/platform'
import { getDeviceVarMap, replaceWithVarNames } from '@utils/resolveVar'
import { dateToInput, durationToForm, inputToDate } from '@utils/time'
import { fetchVnCover } from '@utils/vndb'
import { FaBrandsSteam } from 'solid-icons/fa'
import { FiRefreshCw, FiSearch } from 'solid-icons/fi'
import {
  createEffect,
  createResource,
  createSignal,
  onMount,
  Show,
  Suspense
} from 'solid-js'
import { createStore, unwrap } from 'solid-js/store'

import { Button } from '~/components/ui/controls'
import { Input } from '~/components/ui/Input'
import { InputWithSuffix } from '~/components/ui/InputWithSuffix'
import { useI18n } from '~/i18n'
import { cn } from '~/lib/utils'
import { PLUGIN_REGISTRY } from '~/pages/Plugin/plugins'
import { buildNewInstance } from '~/pages/Plugin/plugins/types'
import { useConfig } from '~/store'

import SteamPickModal from './SteamPickModal'

// ─── Shared style constants for the modal's form fields ───────────────────────

const MODAL_INPUT_BASE =
  'bg-white dark:bg-gray-700 border border-gray-300 dark:border-gray-600 rounded px-2 py-1.5 text-sm text-gray-900 dark:text-white focus:outline-none focus:border-blue-500 transition-colors'

const MODAL_PATH_INPUT = `flex-1 min-w-0 h-auto ${MODAL_INPUT_BASE} truncate`

// ─── Component ─────

interface GameEditModalProps {
  cancel: () => void
  confirm: (game: Game) => void
  editMode?: boolean
  gameInfo?: Game | null
  onDelete: () => void
}

export default function GameEditModal(props: GameEditModalProps) {
  const { t } = useI18n()
  const { config } = useConfig()
  const navigate = useNavigate()

  const isEditMode = () => props.editMode ?? !!props.gameInfo

  // Resolve the current device variable map (cached after first fetch)
  const [currentVariables] = createResource(() => config.devices, getDeviceVarMap)

  // onBulkInput for path fields: replace variable values with {varName}
  // (backslashes are already normalised by FormPathInput before this runs)
  const bulkPathTransform = (v: string): string => {
    const variables = currentVariables()
    return variables ? replaceWithVarNames(v, variables) : v
  }

  // Auto-populate plugins for new games based on autoAdd meta config
  // eslint-disable-next-line solid/reactivity -- used once for initial state
  const baseGame = structuredClone(unwrap(props.gameInfo ?? defaultGame()))
  // eslint-disable-next-line solid/reactivity -- used once for initial state
  if (!isEditMode()) {
    const autoPlugins = PLUGIN_REGISTRY.filter(def => {
      const meta = config.pluginMetadatas[def.metaKey] as Record<string, unknown>
      return meta.autoAdd === true
    }).map(def => buildNewInstance(def, config.pluginMetadatas))
    baseGame.plugins = autoPlugins.length > 0 ? autoPlugins : []
  }

  // A Solid store adopts the object it is given as its backing data: every
  // setLocalGame write would land in `baseGame` itself, corrupting the
  // open-time snapshot `refreshBackendOwnedFields` diffs against at save
  // time — an edit would alias the snapshot, read as "untouched", and be
  // silently replaced with the live store values. Clone so the snapshot
  // stays frozen (the outer structuredClone only decouples the original
  // config store, not this dialog's own draft from its snapshot).

  const [localGame, setLocalGame] = createStore<Game>(structuredClone(baseGame))

  // Buffer the input value so each keystroke doesn't retrigger an image load
  // eslint-disable-next-line solid/reactivity -- used once for initial signal value
  const [temporaryImageUrl, setTemporaryImageUrl] = createSignal(localGame.imageUrl ?? '')

  const [isSearching, setIsSearching] = createSignal(false)
  const [searchId, setSearchId] = createSignal(0)
  const [steamPickerOpen, setSteamPickerOpen] = createSignal(false)

  // eslint-disable-next-line solid/reactivity -- used once for initial signal value
  const [playTime, setPlayTime] = createSignal(durationToForm(localGame.useTime))

  onMount(() => {
    if (!isEditMode() && localGame.name) {
      void handleSearchVnCover()
    }
  })

  // Sync external imageUrl changes (VNDB search / Steam import) into the input
  createEffect(() => {
    setTemporaryImageUrl(localGame.imageUrl ?? '')
  })

  const updateDuration = (h: number, m: number) => {
    setPlayTime({ h, m })
    const [origTotalSecs, origNanos] = localGame.useTime
    const remainingSecs = origTotalSecs % 60
    const totalSecs = h * 3600 + m * 60 + remainingSecs
    setLocalGame('useTime', [totalSecs, origNanos])
  }

  const hasDailyStats = () =>
    isEditMode() &&
    config.settings.launch.dailyStat &&
    Object.keys(localGame.dailyPlaytime ?? {}).length > 0

  // Editing the total here never touches dailyPlaytime, so recommend to go to edit daily playtime instead.
  const handleGoToStats = () => {
    props.cancel()
    navigate(`/Statistics?editPlaytime=${localGame.id}`)
  }

  const commitImageChange = () => {
    const currentInput = temporaryImageUrl().trim()
    if (currentInput !== (localGame.imageUrl ?? '')) {
      setLocalGame('imageUrl', currentInput || null)
      setLocalGame('imageSha256', null)
      // Invalidate the cached accent color so the new cover gets a fresh
      // extraction on its next load.
      setLocalGame('coverColor', null)
    }
  }

  const handleSelectImage = async () => {
    try {
      const selected = await open({
        directory: false,
        filters: [
          {
            extensions: ['png', 'jpg', 'jpeg', 'webp', 'ico', 'bmp', 'svg'],
            name: 'Images'
          }
        ],
        multiple: false
      })
      if (selected && typeof selected === 'string') {
        setLocalGame('imageUrl', fuckBackslash(selected))
        setLocalGame('imageSha256', null)
      }
    } catch (error) {
      console.error(error)
      myToast({
        message: t('hint.selectImageFailed') + ': ' + errToStr(error),
        variant: 'error'
      })
    }
  }

  const handleDelete = () => {
    myToast({
      actions: [
        {
          label: t('ui.cancel'),
          onClick: () => {},
          variant: 'secondary'
        },
        {
          label: t('ui.confirm'),
          onClick: () => {
            props.onDelete()
          },
          variant: 'danger'
        }
      ],
      // Confirmation toasts wait for an explicit decision.
      duration: Infinity,
      message: t('ui.confirm') + ' ' + t('game.edit.deleteGame') + '?',
      title: t('game.edit.deleteGame'),
      variant: 'warning'
    })
  }

  const handleSearchVnCover = async () => {
    if (!localGame.name) return

    if (isSearching()) {
      setIsSearching(false)
      setSearchId(id => id + 1)
      return
    }

    const currentSearchId = searchId() + 1
    setSearchId(currentSearchId)
    setIsSearching(true)

    try {
      const url = await fetchVnCover(localGame.name)
      if (isSearching() && searchId() === currentSearchId) {
        if (url) {
          setTemporaryImageUrl(url)
          setLocalGame('imageUrl', url)
          setLocalGame('imageSha256', null)
        } else {
          myToast({
            message: t('game.edit.searchNotFoundMsg'),
            title: t('game.edit.searchNotFound'),
            variant: 'warning'
          })
        }
      }
    } catch (error) {
      if (isSearching() && searchId() === currentSearchId) {
        myToast({
          message: `${t('game.edit.searchFailedMsg')}: ${errToStr(error)}`,
          title: t('game.edit.searchFailed'),
          variant: 'error'
        })
      }
    } finally {
      if (searchId() === currentSearchId) {
        setIsSearching(false)
      }
    }
  }

  // Prefill the form from a picked Steam library entry. Paths arrive with
  // forward slashes from the backend and are variable-templated here so the
  // config stays portable across devices; the launch path is the `steam://`
  // schema URL resolved by the launch flow. Only these identity fields are
  // replaced — playtime, last-played, save paths, plugins etc. are left
  // untouched, which is what "import into an existing game" wants.
  const handleSteamPick = (entry: SteamGameEntry) => {
    setSteamPickerOpen(false)
    setLocalGame('name', entry.name)
    setLocalGame('excutablePath', `steam://rungameid/${entry.appid}`)
    setLocalGame('steam', {
      appid: entry.appid,
      exePath: entry.exePath ? bulkPathTransform(entry.exePath) : null,
      installDir: bulkPathTransform(entry.installDir)
    })
    setTemporaryImageUrl(entry.coverUrl)
    setLocalGame('imageUrl', entry.coverUrl)
    setLocalGame('imageSha256', null)
    // The Steam CDN cover differs from any previous image — reset the accent
    // color so it gets re-extracted for the new art.
    setLocalGame('coverColor', null)
  }

  // ─── Render ─────

  return (
    <div class="flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-xl border border-gray-200 bg-white p-6 shadow-2xl dark:border-gray-700 dark:bg-zinc-800">
      <div class="flex h-full max-h-[85vh] w-full flex-col">
        {/* Header */}
        <div class="mb-4 flex flex-shrink-0 items-center justify-between">
          <h1 class="text-xl font-bold text-gray-900 dark:text-white">
            {(isEditMode() ? t('game.edit.editTitle') : t('game.edit.addTitle')) +
              ` (ID = ${localGame.id})`}
          </h1>
          <HoverExpandButton
            disabled={!isWindows}
            icon={FaBrandsSteam}
            iconClass={cn(
              'h-5 w-5 text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200',
              isWindows && 'ggm-breathing'
            )}
            label={t('game.edit.importFromSteam')}
            onClick={() => {
              setSteamPickerOpen(true)
            }}
            title={isWindows ? undefined : t('game.edit.importFromSteamUnsupported')}
          />
        </div>

        {/* Body */}
        <div class="flex min-h-0 flex-1 flex-row gap-6">
          {/* Left Column: Image Preview */}
          <div class="flex w-[25%] max-w-50 min-w-20 flex-col gap-3">
            <div class="relative aspect-[2/3] w-full overflow-hidden rounded-lg border border-gray-300 bg-gray-200 shadow-lg dark:border-gray-600 dark:bg-gray-900">
              <Suspense
                fallback={
                  <div class="h-full w-full animate-pulse bg-gray-300 dark:bg-gray-700" />
                }
              >
                <CachedImage
                  class="h-full w-full object-cover"
                  extractColor={!localGame.coverColor}
                  hash={localGame.imageSha256}
                  onColorExtracted={(color: string) => {
                    setLocalGame('coverColor', color)
                  }}
                  onHashUpdate={(newHash: string) => {
                    setLocalGame('imageSha256', newHash)
                  }}
                  url={localGame.imageUrl}
                />
              </Suspense>
              <Show when={!localGame.imageUrl}>
                <div
                  class="absolute inset-0 flex cursor-pointer flex-col items-center justify-center transition-colors hover:bg-black/10 dark:hover:bg-white/10"
                  onClick={handleSelectImage}
                >
                  <span class="text-xs text-gray-400">
                    {t('game.edit.clickToSelectImage')}
                  </span>
                </div>
              </Show>
            </div>
          </div>

          {/* Right Column: Form */}
          <div class="custom-scrollbar flex flex-1 flex-col gap-4 overflow-y-auto pr-2">
            {/* Name */}
            <FormField label={t('game.edit.gameName')} labelClass={MODAL_LABEL}>
              <Input
                onInput={e => {
                  setLocalGame('name', e.currentTarget.value)
                }}
                value={localGame.name}
              />
            </FormField>

            {/* Image Source Input */}
            <FormField label={t('game.edit.imageUrl')} labelClass={MODAL_LABEL}>
              <div class="flex w-full gap-2">
                <Input
                  class="min-w-0"
                  disabled={isSearching()}
                  onBlur={commitImageChange}
                  onInput={e => setTemporaryImageUrl(e.currentTarget.value)}
                  onKeyDown={e => {
                    if (e.key === 'Enter') commitImageChange()
                  }}
                  placeholder={t('game.edit.imageUrlPlaceholder')}
                  value={temporaryImageUrl()}
                />
                <Button
                  class="px-3 py-1.5"
                  disabled={!localGame.name && !isSearching()}
                  onClick={handleSearchVnCover}
                  size="lg"
                  variant={isSearching() ? 'danger' : 'primary'}
                >
                  {isSearching() ? (
                    <>
                      <FiRefreshCw class="h-4 w-4 animate-spin" />
                      {t('ui.cancel')}
                    </>
                  ) : (
                    <>
                      <FiSearch class="h-4 w-4" />
                      VNDB
                    </>
                  )}
                </Button>
              </div>
            </FormField>

            {/* Executable Path */}
            <FormField label={t('game.edit.exePath')} labelClass={MODAL_LABEL}>
              <FormPathInput
                checkPathExist
                class="w-full"
                filters={[
                  { extensions: ['exe', 'lnk', 'bat', 'cmd'], name: 'Executables' }
                ]}
                inputClass={MODAL_PATH_INPUT}
                onBrowse={normalizedPath => {
                  if (!localGame.name) {
                    setLocalGame('name', getParentPath(normalizedPath) ?? '')
                  }
                }}
                onBulkInput={bulkPathTransform}
                onCommit={v => {
                  setLocalGame('excutablePath', v || null)
                  // Editing the launch path away from the `steam://` schema
                  // invalidates the Steam metadata (a plain exe launch
                  // bypasses Steam).
                  if (localGame.steam && !v.startsWith('steam://')) {
                    setLocalGame('steam', null)
                  }
                }}
                placeholder={t('game.edit.exePathPlaceholder')}
                value={localGame.excutablePath ?? ''}
              />
            </FormField>

            <PathListEditor
              checkPathExist
              checkVars
              label={t('game.edit.savePath')}
              onBulkInput={bulkPathTransform}
              onChange={newPaths => {
                setLocalGame('savePaths', newPaths)
              }}
              paths={localGame.savePaths}
            />

            <hr class="my-1 border-gray-300 dark:border-gray-700" />

            {/* Time Settings */}
            <div class="grid grid-cols-2 gap-4">
              <FormField label={t('game.edit.addedTime')} labelClass={MODAL_LABEL}>
                <Input
                  onInput={e => {
                    setLocalGame(
                      'addedTime',
                      inputToDate(e.currentTarget.value) ?? localGame.addedTime
                    )
                  }}
                  type="datetime-local"
                  value={dateToInput(localGame.addedTime)}
                />
              </FormField>

              <FormField label={t('game.edit.lastPlayedTime')} labelClass={MODAL_LABEL}>
                <Input
                  onInput={e => {
                    setLocalGame('lastPlayedTime', inputToDate(e.currentTarget.value))
                  }}
                  type="datetime-local"
                  value={dateToInput(localGame.lastPlayedTime)}
                />
              </FormField>

              <FormField
                class="col-span-2"
                label={t('game.edit.useTime')}
                labelClass={MODAL_LABEL}
              >
                <div class="flex w-full flex-col gap-1">
                  <div class="flex w-full items-center gap-4">
                    <InputWithSuffix
                      min="0"
                      onInput={e => {
                        updateDuration(parseInt(e.currentTarget.value) || 0, playTime().m)
                      }}
                      suffix={t('unit.hour')}
                      type="number"
                      value={playTime().h}
                    />
                    <InputWithSuffix
                      max="59"
                      min="0"
                      onInput={e => {
                        updateDuration(playTime().h, parseInt(e.currentTarget.value) || 0)
                      }}
                      suffix={t('unit.minute')}
                      type="number"
                      value={playTime().m}
                    />
                  </div>
                  <Show when={hasDailyStats()}>
                    <FieldHint class="flex-wrap" variant="tip">
                      {t('game.edit.editInStatsHint')}
                      <button
                        class="cursor-pointer font-medium underline underline-offset-2 hover:text-blue-500 dark:hover:text-blue-400"
                        onClick={handleGoToStats}
                        type="button"
                      >
                        {t('game.edit.goToStats')}
                      </button>
                    </FieldHint>
                  </Show>
                </div>
              </FormField>
            </div>

            <hr class="my-1 border-gray-300 dark:border-gray-700" />

            {/* Plugin Section */}
            <PluginSection
              onChange={plugins => {
                setLocalGame('plugins', plugins)
              }}
              onConfigChange={(index, updated) => {
                setLocalGame('plugins', index, updated)
              }}
              plugins={localGame.plugins ?? []}
            />
          </div>
        </div>

        {/* Footer Actions */}
        <div class="mt-2 flex w-full flex-shrink-0 flex-row items-center justify-between border-t border-gray-300 py-2 dark:border-gray-700">
          <div>
            <Show when={isEditMode()}>
              <Button onClick={handleDelete} size="lg" variant="ghost-danger">
                {t('game.edit.deleteGame')}
              </Button>
            </Show>
          </div>

          <div class="flex gap-3">
            <Button onClick={props.cancel} size="lg" variant="secondary">
              {t('game.edit.cancel')}
            </Button>
            <Button
              onClick={() => {
                // Resolve the live store game by id at save time: a
                // config://updated reconcile while the modal was open
                // replaces the store's game objects, detaching the open-time
                // `props.gameInfo` reference — passing that to
                // refreshBackendOwnedFields would ship stale backend-owned
                // fields and revert the backend's writes.
                const liveGame = isEditMode()
                  ? config.games.find(g => g.id === localGame.id)
                  : undefined
                // Submit with backend-owned fields (useTime, dailyPlaytime,
                // lastPlayedTime, lastUploadTime) taken from the live store
                // unless the user edited them — otherwise a play session
                // that ended while the modal was open would be reverted by
                // the diff in replaceGame.
                props.confirm(
                  liveGame
                    ? refreshBackendOwnedFields(baseGame, localGame, liveGame)
                    : localGame
                )
              }}
              size="lg"
              variant="primary"
            >
              {t('game.edit.confirmSave')}
            </Button>
          </div>
        </div>
      </div>

      {/* Steam import picker — nested mask stacks above this modal */}
      <Show when={steamPickerOpen()}>
        <FullScreenMask onClose={() => setSteamPickerOpen(false)}>
          <SteamPickModal
            onClose={() => setSteamPickerOpen(false)}
            onPick={handleSteamPick}
          />
        </FullScreenMask>
      </Show>
    </div>
  )
}

// Computed on demand: the import-time timestamp of a module-level constant
// would be stale, and constructing it at import would be a side effect.
function defaultGame(): Game {
  return {
    addedTime: new Date().toISOString(),
    excutablePath: null,
    id: 0,
    imageSha256: null,
    imageUrl: null,
    lastPlayedTime: null,
    lastUploadTime: null,
    name: '',
    plugins: [],
    savePaths: [],
    steam: null,
    useTime: [0, 0]
  }
}
