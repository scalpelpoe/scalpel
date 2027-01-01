import { CloseSmall, Down, Search } from '@icon-park/react'
import { ScrubInput } from '@renderer/components/primitives/ScrubInput'
import { SettingToggleBox } from '@renderer/components/primitives/SettingToggleBox'
import { IP } from '@renderer/shared/icon-config'
import { InfoChip } from '@renderer/shared/InfoChip'
import { ThemePresetGrid } from '@renderer/shared/ThemePresetGrid'
import { useState } from 'react'
import { useStore } from 'zustand'
import { serializeAll } from '../../bookmarks/bt-format'
import { type MessageKey, t } from '../../messages'
import { FONT_SCALE_MAX, FONT_SCALE_MIN, FONT_SCALE_PRESETS, type Settings } from '../../settings/store'
import { paletteOf, THEME_CHOICES, type ThemeChoice, themeFor } from '../../settings/theme'
import { useEnv } from '../env'
import { attempt, usePage, useStoreStatus } from '../hooks'
import { FIELD, GHOST_ICON_BTN, SMALL_BTN } from '../ui/classes'
import { StoreBanners } from '../ui/StoreBanners'
import { ExportDialog, ImportDialog, type ImportResult, ImportResultBanner } from './ImportExportDialog'

type EnhancerKey = keyof Settings['enhancers']
const ALL_SECTIONS = ['enhancers', 'search', 'page', 'appearance', 'backup'] as const
type SectionId = (typeof ALL_SECTIONS)[number]

interface ToggleRow {
  key:
    | 'fuzzyStats'
    | 'itemMods'
    | 'tierEntry'
    | 'rollSliders'
    | 'wheelNumbers'
    | 'scrubNumbers'
    | 'compactHeader'
    | 'tabTitle'
  name: MessageKey
  desc: MessageKey
}

const SEARCH_ROWS: readonly ToggleRow[] = [
  { key: 'fuzzyStats', name: 'settings_fuzzyStats', desc: 'settings_fuzzyStats_desc' },
  { key: 'itemMods', name: 'settings_itemMods', desc: 'settings_itemMods_desc' },
  { key: 'tierEntry', name: 'settings_tierEntry', desc: 'settings_tierEntry_desc' },
  { key: 'rollSliders', name: 'settings_rollSliders', desc: 'settings_rollSliders_desc' },
  { key: 'wheelNumbers', name: 'settings_wheelNumbers', desc: 'settings_wheelNumbers_desc' },
  { key: 'scrubNumbers', name: 'settings_scrubNumbers', desc: 'settings_scrubNumbers_desc' },
]

const PAGE_ROWS: readonly ToggleRow[] = [
  { key: 'tabTitle', name: 'settings_tabTitle', desc: 'settings_tabTitle_desc' },
  { key: 'compactHeader', name: 'settings_compactHeader', desc: 'settings_compactHeader_desc' },
]

const ENHANCER_ROWS: ReadonlyArray<{ key: EnhancerKey; name: MessageKey; desc: MessageKey }> = [
  { key: 'equivalentPricing', name: 'feature_equivalent_pricing', desc: 'settings_equivalentPricing_desc' },
  { key: 'highlightStats', name: 'feature_highlight_stats', desc: 'settings_highlightStats_desc' },
  { key: 'regroupSimilars', name: 'feature_regroup_similars', desc: 'settings_regroupSimilars_desc' },
  { key: 'maxSockets', name: 'feature_max_sockets', desc: 'settings_maxSockets_desc' },
  { key: 'pinnable', name: 'feature_pinnable', desc: 'settings_pinnable_desc' },
  { key: 'tierBadges', name: 'feature_tier_badges', desc: 'settings_tierBadges_desc' },
  { key: 'itemLinks', name: 'feature_item_links', desc: 'settings_itemLinks_desc' },
  { key: 'magebloodLegacies', name: 'feature_mageblood_legacies', desc: 'settings_magebloodLegacies_desc' },
  { key: 'addMods', name: 'feature_add_mods', desc: 'settings_addMods_desc' },
  { key: 'oneLine', name: 'feature_one_line', desc: 'settings_oneLine_desc' },
]

const THEME_NAMES: Record<ThemeChoice, MessageKey> = {
  charcoal: 'settings_theme_charcoal',
  game: 'settings_theme_game',
  navy: 'settings_theme_navy',
  mono: 'settings_theme_mono',
}

/** A section's settings as full-width rows with alternating shades. Each one is a `setting-box`, whose own box would
 *  be a card in the section's card. */
const ROWS =
  '[&>.setting-box]:mt-0 [&>.setting-box]:rounded-none [&>.setting-box]:bg-transparent [&>.setting-box:nth-child(even)]:bg-white/[0.025]'

/** A row with its controls under the label. */
const STACKED_ROW = 'setting-box flex-col items-stretch gap-2 !cursor-default'

function Section({
  title,
  open,
  locked = false,
  onToggle,
  count,
  children,
}: {
  title: string
  open: boolean
  locked?: boolean
  onToggle: () => void
  count?: number
  children: React.ReactNode
}): JSX.Element {
  return (
    <section className="rounded border border-border bg-black/20 overflow-hidden" aria-label={title}>
      <h2 className="m-0">
        <button
          type="button"
          aria-expanded={open}
          disabled={locked}
          onClick={onToggle}
          className={`menu-row w-full flex items-center gap-2 px-3 py-2 text-left ${locked ? 'cursor-default' : ''}`}
        >
          <span className="settings-section-title flex-1 min-w-0 truncate">{title}</span>
          {count !== undefined && (
            <InfoChip size="sm" color="var(--text-dim)">
              {count}
            </InfoChip>
          )}
          {!locked && (
            <span className={`text-text-dim transition-transform duration-150 ${open ? 'rotate-180' : ''}`} aria-hidden>
              <Down {...IP} size={12} />
            </span>
          )}
        </button>
      </h2>
      {open && <div className={`flex flex-col border-t border-border ${ROWS}`}>{children}</div>}
    </section>
  )
}

export function SettingsPage({ initialDialog = null }: { initialDialog?: 'import' | 'export' | null }): JSX.Element {
  const env = useEnv()
  const status = useStoreStatus(env.settings)
  const bookmarkStatus = useStoreStatus(env.bookmarks)
  const settings = useStore(env.settings, (s) => s.settings)
  const side = useStore(env.layout, (s) => s.side)
  const { game } = usePage(env)
  const data = useStore(env.bookmarks, (s) => s.data)
  const [dialog, setDialog] = useState<'import' | 'export' | null>(initialDialog)
  const [imported, setImported] = useState<ImportResult | null>(null)
  const [query, setQuery] = useState('')
  // Kept in the layout: switching pages unmounts this one, and opening a bookmark loads a new page.
  const openSections = useStore(env.layout, (s) => s.openSections)
  const expanded = new Set(ALL_SECTIONS.filter((id) => openSections.includes(id)))
  const setExpanded = (ids: Iterable<SectionId>) => env.layout.getState().set({ openSections: [...ids] })
  const [customFontScale, setCustomFontScale] = useState(
    () => !(FONT_SCALE_PRESETS as readonly number[]).includes(settings.fontScale),
  )
  const isCustomFontScale = customFontScale || !(FONT_SCALE_PRESETS as readonly number[]).includes(settings.fontScale)

  const q = query.trim().toLowerCase()
  const searching = q.length > 0

  const toggleSection = (id: SectionId) => {
    if (searching) return
    const next = new Set(expanded)
    if (!next.delete(id)) next.add(id)
    setExpanded(next)
  }
  const matches = (text: string) => text.toLowerCase().includes(q)
  const filterRows = <T extends { name: MessageKey; desc: MessageKey }>(title: string, rows: readonly T[]) => {
    if (!searching || matches(title)) return rows
    return rows.filter((r) => matches(t(r.name)) || matches(t(r.desc)))
  }

  const enhancersTitle = t('settings_enhancers_title')
  const searchTitle = t('settings_search_title')
  const pageTitle = t('settings_page_title')
  const themeTitle = t('settings_theme_title')
  const layoutTitle = t('settings_layout_title')
  const backupTitle = t('settings_backup_title')

  const enhancerRows = filterRows(enhancersTitle, ENHANCER_ROWS)
  const searchRows = filterRows(searchTitle, SEARCH_ROWS)
  const pageRows = filterRows(pageTitle, PAGE_ROWS)
  const showSidebar =
    !searching ||
    matches(layoutTitle) ||
    matches(themeTitle) ||
    THEME_CHOICES.some((c) => matches(t(THEME_NAMES[c]))) ||
    matches(t('settings_textSize_label')) ||
    matches(t('settings_textSize_custom')) ||
    matches(t('settings_side_label')) ||
    matches(t('settings_side_left')) ||
    matches(t('settings_side_right'))
  const showBackup =
    !searching ||
    matches(backupTitle) ||
    matches(t('settings_backup_hint')) ||
    matches(t('settings_backup_import')) ||
    matches(t('settings_backup_export'))

  const anyVisible =
    enhancerRows.length > 0 || searchRows.length > 0 || pageRows.length > 0 || showSidebar || showBackup

  const setEnhancer = (key: EnhancerKey, value: boolean) =>
    attempt(() => env.settings.getState().update({ enhancers: { [key]: value } }))
  const toggle = (r: ToggleRow) => (
    <SettingToggleBox
      key={r.key}
      inlineLabel
      label={t(r.name)}
      hint={t(r.desc)}
      checked={settings[r.key]}
      disabled={!status.writable}
      onChange={(v) => attempt(() => env.settings.getState().update({ [r.key]: v }))}
    />
  )
  const hasBookmarks = data.folders.length > 0

  return (
    <div className="flex flex-col gap-2.5 pb-2">
      <StoreBanners status={status} />

      <div className="flex flex-col gap-2">
        <div className="relative flex items-center">
          <span className="absolute left-2 text-text-dim pointer-events-none flex items-center" aria-hidden>
            <Search {...IP} size={12} />
          </span>
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t('settings_search_placeholder')}
            aria-label={t('settings_search_placeholder')}
            className={`${FIELD} pl-7 pr-7`}
          />
          {query && (
            <button
              type="button"
              aria-label={t('settings_search_clear')}
              onClick={() => setQuery('')}
              className={`${GHOST_ICON_BTN} absolute right-1`}
            >
              <CloseSmall {...IP} size={12} />
            </button>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            className={SMALL_BTN}
            disabled={searching || expanded.size === ALL_SECTIONS.length}
            onClick={() => setExpanded(ALL_SECTIONS)}
          >
            {t('settings_expand_all')}
          </button>
          <button
            type="button"
            className={SMALL_BTN}
            disabled={searching || expanded.size === 0}
            onClick={() => setExpanded([])}
          >
            {t('settings_collapse_all')}
          </button>
        </div>
      </div>

      {!anyVisible && <p className="p-4 text-center text-text-dim text-xs">{t('settings_search_empty')}</p>}

      {enhancerRows.length > 0 && (
        <Section
          title={enhancersTitle}
          open={searching || expanded.has('enhancers')}
          locked={searching}
          onToggle={() => toggleSection('enhancers')}
          count={enhancerRows.length}
        >
          {enhancerRows.map((r) => (
            <SettingToggleBox
              key={r.key}
              inlineLabel
              label={t(r.name)}
              hint={t(r.desc)}
              checked={settings.enhancers[r.key]}
              disabled={!status.writable}
              onChange={(v) => setEnhancer(r.key, v)}
            />
          ))}
        </Section>
      )}

      {searchRows.length > 0 && (
        <Section
          title={searchTitle}
          open={searching || expanded.has('search')}
          locked={searching}
          onToggle={() => toggleSection('search')}
          count={searchRows.length}
        >
          {searchRows.map(toggle)}
        </Section>
      )}

      {pageRows.length > 0 && (
        <Section
          title={pageTitle}
          open={searching || expanded.has('page')}
          locked={searching}
          onToggle={() => toggleSection('page')}
          count={pageRows.length}
        >
          {pageRows.map(toggle)}
        </Section>
      )}

      {showSidebar && (
        <Section
          title={layoutTitle}
          open={searching || expanded.has('appearance')}
          locked={searching}
          onToggle={() => toggleSection('appearance')}
        >
          <div className={STACKED_ROW}>
            <span className="value">{themeTitle}</span>
            <ThemePresetGrid
              presets={THEME_CHOICES.map((c) => ({
                id: c,
                name: t(THEME_NAMES[c]),
                palette: paletteOf(themeFor(c, game)),
              }))}
              selectedId={settings.theme}
              onSelect={(id) => attempt(() => env.settings.getState().update({ theme: id as ThemeChoice }))}
            />
          </div>
          <div role="group" aria-label={t('settings_textSize_label')} className={STACKED_ROW}>
            <span className="value">{t('settings_textSize_label')}</span>
            <div className="flex flex-wrap items-center gap-1.5">
              {FONT_SCALE_PRESETS.map((scale) => (
                <button
                  key={scale}
                  type="button"
                  aria-pressed={!isCustomFontScale && settings.fontScale === scale}
                  disabled={!status.writable}
                  className={`${SMALL_BTN} ${!isCustomFontScale && settings.fontScale === scale ? '!bg-accent text-bg-solid' : 'text-text-dim'}`}
                  onClick={() => {
                    setCustomFontScale(false)
                    attempt(() => env.settings.getState().update({ fontScale: scale }))
                  }}
                >
                  {Math.round(scale * 100)}%
                </button>
              ))}
              <button
                type="button"
                aria-pressed={isCustomFontScale}
                disabled={!status.writable}
                className={`${SMALL_BTN} ${isCustomFontScale ? '!bg-accent text-bg-solid' : 'text-text-dim'}`}
                onClick={() => setCustomFontScale(true)}
              >
                {t('settings_textSize_custom')}
              </button>
              {isCustomFontScale && status.writable && (
                <ScrubInput
                  label={t('settings_textSize_label')}
                  value={Math.round(settings.fontScale * 100)}
                  onChange={(v) => {
                    if (v != null) {
                      setCustomFontScale(true)
                      attempt(() => env.settings.getState().update({ fontScale: v / 100 }))
                    }
                  }}
                  min={Math.round(FONT_SCALE_MIN * 100)}
                  max={Math.round(FONT_SCALE_MAX * 100)}
                  step={5}
                  suffix="%"
                />
              )}
            </div>
          </div>
          <div role="radiogroup" aria-label={t('settings_side_label')} className="setting-box gap-2 !cursor-default">
            <span className="value">{t('settings_side_label')}</span>
            <div className="flex items-center gap-1.5">
              {(['left', 'right'] as const).map((s) => (
                <button
                  key={s}
                  type="button"
                  className={`${SMALL_BTN} ${side === s ? 'bg-accent text-bg-solid' : 'text-text-dim'}`}
                  role="radio"
                  aria-checked={side === s}
                  onClick={() => env.layout.getState().set({ side: s })}
                >
                  {t(s === 'left' ? 'settings_side_left' : 'settings_side_right')}
                </button>
              ))}
            </div>
          </div>
        </Section>
      )}

      {showBackup && (
        <Section
          title={backupTitle}
          open={searching || expanded.has('backup')}
          locked={searching}
          onToggle={() => toggleSection('backup')}
        >
          <div className={STACKED_ROW}>
            <StoreBanners status={bookmarkStatus} />
            {imported && <ImportResultBanner result={imported} onDismiss={() => setImported(null)} />}
            <p className="text-xs text-text-dim">{t('settings_backup_hint')}</p>
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                className={SMALL_BTN}
                disabled={!bookmarkStatus.writable}
                onClick={() => setDialog('import')}
              >
                {t('settings_backup_import')}
              </button>
              <button type="button" className={SMALL_BTN} disabled={!hasBookmarks} onClick={() => setDialog('export')}>
                {t('settings_backup_export')}
              </button>
            </div>
            {!hasBookmarks && <p className="text-[11px] text-text-dim">{t('settings_backup_none')}</p>}
          </div>
        </Section>
      )}

      {dialog === 'import' && (
        <ImportDialog
          onClose={() => setDialog(null)}
          onImported={(r) => {
            setImported(r)
            setDialog(null)
          }}
        />
      )}
      {dialog === 'export' && (
        <ExportDialog title={t('export_title')} text={serializeAll(data)} onClose={() => setDialog(null)} />
      )}
    </div>
  )
}
