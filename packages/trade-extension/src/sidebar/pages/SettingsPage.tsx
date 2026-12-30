import { SettingToggleBox } from '@renderer/components/primitives/SettingToggleBox'
import { ThemePresetGrid } from '@renderer/shared/ThemePresetGrid'
import { useState } from 'react'
import { useStore } from 'zustand'
import { serializeAll } from '../../bookmarks/bt-format'
import { type MessageKey, t } from '../../messages'
import type { Settings } from '../../settings/store'
import { paletteOf, THEME_CHOICES, type ThemeChoice, themeFor } from '../../settings/theme'
import { useEnv } from '../env'
import { attempt, usePage, useStoreStatus } from '../hooks'
import { SMALL_BTN } from '../ui/classes'
import { StoreBanners } from '../ui/StoreBanners'
import { ExportDialog, ImportDialog, type ImportResult, ImportResultBanner } from './ImportExportDialog'

type EnhancerKey = keyof Settings['enhancers']

interface ToggleRow {
  key: 'fuzzyStats' | 'itemMods' | 'tierEntry' | 'wheelNumbers' | 'scrubNumbers' | 'compactHeader' | 'tabTitle'
  name: MessageKey
  desc: MessageKey
}

const SEARCH_ROWS: readonly ToggleRow[] = [
  { key: 'fuzzyStats', name: 'settings_fuzzyStats', desc: 'settings_fuzzyStats_desc' },
  { key: 'itemMods', name: 'settings_itemMods', desc: 'settings_itemMods_desc' },
  { key: 'tierEntry', name: 'settings_tierEntry', desc: 'settings_tierEntry_desc' },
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

function Section({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }): JSX.Element {
  return (
    <section>
      <h2 className="settings-section-title">{title}</h2>
      {hint && <p className="text-[11px] text-text-dim mt-[2px]">{hint}</p>}
      <div className="flex flex-col gap-2 mt-[6px]">{children}</div>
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
    <div className="flex flex-col gap-5 pb-2">
      <StoreBanners status={status} />

      <Section title={t('settings_enhancers_title')}>
        {ENHANCER_ROWS.map((r) => (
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

      <Section title={t('settings_search_title')}>{SEARCH_ROWS.map(toggle)}</Section>

      <Section title={t('settings_page_title')}>{PAGE_ROWS.map(toggle)}</Section>

      <Section title={t('settings_theme_title')}>
        <ThemePresetGrid
          presets={THEME_CHOICES.map((c) => ({
            id: c,
            name: t(THEME_NAMES[c]),
            palette: paletteOf(themeFor(c, game)),
          }))}
          selectedId={settings.theme}
          onSelect={(id) => attempt(() => env.settings.getState().update({ theme: id as ThemeChoice }))}
        />
      </Section>

      <Section title={t('settings_layout_title')}>
        <div role="radiogroup" aria-label={t('settings_side_label')} className="flex items-center gap-1.5">
          <span className="text-[11px] text-text-dim mr-1">{t('settings_side_label')}</span>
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
      </Section>

      <Section title={t('settings_backup_title')} hint={t('settings_backup_hint')}>
        <StoreBanners status={bookmarkStatus} />
        {imported && <ImportResultBanner result={imported} onDismiss={() => setImported(null)} />}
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
        {!hasBookmarks && <p className="text-[10px] text-text-dim">{t('settings_backup_none')}</p>}
      </Section>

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
