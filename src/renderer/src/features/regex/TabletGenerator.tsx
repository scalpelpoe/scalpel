import { Fragment, forwardRef, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react'
import { Components, AddOne, Search, CloseSmall, Buy, Left } from '@icon-park/react'
import {
  TAB_COLORS,
  RegexCheckbox,
  TabSeparator,
  formatModText,
  useRegexKey,
  usePersistedSet,
  usePersistedString,
  usePersistedNumber,
  usePersistedBool,
  usePersistedJSON,
} from './mapmods-helpers'
import { FilterChip } from '../../components/primitives/FilterChip'
import { ModList } from './ModList'
import { ScrubInput } from '../../components/primitives/ScrubInput'
import { InfoChip } from '../../shared/InfoChip'
import { TABLET_MODS, getTabletMods } from '@shared/data/regex/tablet-mods'
import { matchesLocalizedSearch } from '@shared/data/regex/regex-language'
import { m } from '@shared/paraglide/messages.js'
import { buildTabletRegex } from './tablet-engine'
import { generateTabletPresetTags, TYPE_LABELS, type TabletTagState } from './tablet-preset-tags'
import { useRegexTrade } from './useRegexTrade'
import { TradeResults } from './TradeResults'
import { buildRangeHints } from './selected-option-regex'
import type { RegexPreset } from '@shared/types'
import type { GeneratorHandle, GeneratorProps } from './generator-types'

type CategoryTab = 'affixes' | 'qualifiers'
type WantMode = 'any' | 'all'

/** Tag -> section label + order for the Affixes list. Mods carry raw tags from the
 *  generated data; we render a section per tag a mod belongs to. */
const TAG_SECTIONS: Array<[string, () => string]> = [
  ['default', () => m.regex_tablet_tag_general()],
  ['breach', () => m.regex_tablet_type_breach()],
  ['delirium', () => m.regex_tablet_type_delirium()],
  ['expedition', () => m.regex_tablet_type_expedition()],
  ['ritual', () => m.regex_tablet_type_ritual()],
  ['abyss', () => m.regex_tablet_type_abyss()],
  ['incursion', () => 'Incursion'],
  ['map_boss', () => m.regex_tablet_tag_map_boss()],
]

const TABLET_TYPE_LOCALIZED: Record<string, () => string> = {
  irradiated: () => m.regex_tablet_type_irradiated(),
  ritual: () => m.regex_tablet_type_ritual(),
  delirium: () => m.regex_tablet_type_delirium(),
  breach: () => m.regex_tablet_type_breach(),
  abyss: () => m.regex_tablet_type_abyss(),
  temple: () => m.regex_tablet_type_temple(),
  overseer: () => m.regex_tablet_type_overseer(),
  expedition: () => m.regex_tablet_type_expedition(),
}

const ENGLISH_TEXT_BY_ID = new Map(TABLET_MODS.map((m) => [m.id, formatModText(m.text)]))

export const TabletGenerator = forwardRef<GeneratorHandle, GeneratorProps>(function TabletGenerator(
  {
    onRegexChange,
    onAutoTagsChange,
    sharedSaveChip,
    sharedLoadChip,
    sharedNewChip,
    sharedSavePanel,
    sharedSavedPresets,
    onPanelOpen,
    regexLang = 'en',
  },
  ref,
) {
  const key = useRegexKey()
  const activeMods = useMemo(() => getTabletMods(regexLang), [regexLang])
  const rangeHints = useMemo(() => buildRangeHints(activeMods), [activeMods])
  const tabletRangeHint = (id: string | number): string | undefined => rangeHints.get(Number(id))

  const [want, setWant] = usePersistedSet<number>(key('tablet-want'))
  const [wantMode, setWantMode] = usePersistedString<WantMode>(key('tablet-want-mode'), 'any')
  const [wantValues, setWantValues] = usePersistedJSON<Record<number, number>>(key('tablet-want-values'), {})
  const [collapsed, setCollapsed] = usePersistedJSON<string[]>(key('tablet-collapsed'), [])

  const [normal, setNormal] = usePersistedBool(key('tablet-normal'), false)
  const [magic, setMagic] = usePersistedBool(key('tablet-magic'), false)
  const [rare, setRare] = usePersistedBool(key('tablet-rare'), false)
  const [typeFlags, setTypeFlags] = usePersistedJSON<Record<string, boolean>>(key('tablet-type'), {})
  const [usesEnabled, setUsesEnabled] = usePersistedBool(key('tablet-uses-enabled'), false)
  const [usesValue, setUsesValue] = usePersistedNumber(key('tablet-uses-value'), 1)
  const [round10, setRound10] = usePersistedBool(key('tablet-round10'), false)

  const [tab, setTab] = useState<CategoryTab>('qualifiers')
  const [search, setSearch] = useState('')
  const [searchOpen, setSearchOpen] = useState(false)
  const [showTradeResults, setShowTradeResults] = useState(false)

  // ---- Trade state -----------------------------------------------------------
  const trade = useRegexTrade()
  const [expandedListing, setExpandedListing] = useState<string | null>(null)

  const priceChipMinWidth = useMemo(() => {
    const maxDigits = trade.listings.reduce((max, l) => Math.max(max, l.price ? String(l.price.amount).length : 0), 0)
    return 38 + maxDigits * 9
  }, [trade.listings])

  const type = {
    irradiated: !!typeFlags.irradiated,
    ritual: !!typeFlags.ritual,
    delirium: !!typeFlags.delirium,
    breach: !!typeFlags.breach,
    abyss: !!typeFlags.abyss,
    temple: !!typeFlags.temple,
    overseer: !!typeFlags.overseer,
    expedition: !!typeFlags.expedition,
  }

  const regex = buildTabletRegex({
    mods: activeMods,
    rarity: { normal, magic, rare },
    type,
    uses: { enabled: usesEnabled, value: usesValue },
    selections: { want, wantMode, wantValues },
    round10,
    lang: regexLang,
  })

  useEffect(() => {
    onRegexChange(regex)
  }, [regex, onRegexChange])

  const tagState: TabletTagState = useMemo(
    () => ({ want, rarity: { normal, magic, rare }, type, uses: { enabled: usesEnabled, value: usesValue } }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [want, normal, magic, rare, typeFlags, usesEnabled, usesValue],
  )

  const onAutoTagsChangeRef = useRef(onAutoTagsChange)
  useEffect(() => {
    onAutoTagsChangeRef.current = onAutoTagsChange
  }, [onAutoTagsChange])
  useEffect(() => {
    onAutoTagsChangeRef.current(generateTabletPresetTags(tagState, TABLET_MODS))
  }, [tagState])

  useImperativeHandle(
    ref,
    () => ({
      closePanels: () => {
        setSearchOpen(false)
        setSearch('')
        setShowTradeResults(false)
      },
      getPresetPayload: () => ({
        avoid: [],
        want: [...want],
        wantMode,
        wantValues,
        qualifiers: {
          normal: normal ? 1 : 0,
          magic: magic ? 1 : 0,
          rare: rare ? 1 : 0,
          irradiated: type.irradiated ? 1 : 0,
          ritual: type.ritual ? 1 : 0,
          delirium: type.delirium ? 1 : 0,
          breach: type.breach ? 1 : 0,
          abyss: type.abyss ? 1 : 0,
          temple: type.temple ? 1 : 0,
          overseer: type.overseer ? 1 : 0,
          expedition: type.expedition ? 1 : 0,
          usesEnabled: usesEnabled ? 1 : 0,
          usesValue,
          round10: round10 ? 1 : 0,
        } as Record<string, number>,
      }),
      applyPreset: (preset: RegexPreset) => {
        setWant(new Set(preset.want))
        setWantMode((preset.wantMode as WantMode) ?? 'any')
        setWantValues(preset.wantValues ?? {})
        const q = preset.qualifiers ?? {}
        setNormal(!!q.normal)
        setMagic(!!q.magic)
        setRare(!!q.rare)
        setTypeFlags({
          irradiated: !!q.irradiated,
          ritual: !!q.ritual,
          delirium: !!q.delirium,
          breach: !!q.breach,
          abyss: !!q.abyss,
          temple: !!q.temple,
          overseer: !!q.overseer,
          expedition: !!q.expedition,
        })
        setUsesEnabled(!!q.usesEnabled)
        setUsesValue(q.usesValue && q.usesValue > 0 ? q.usesValue : 1)
        setRound10(!!q.round10)
      },
      matchesPreset: (preset: RegexPreset) => {
        if ((preset.generator ?? 'maps') !== 'tablet') return false
        const fresh = generateTabletPresetTags(tagState, TABLET_MODS)
          .map((t) => t.text)
          .sort()
          .join('|')
        const saved = (preset.tags ?? [])
          .filter((t) => !!t.source && t.source !== 'custom')
          .map((t) => t.text)
          .sort()
          .join('|')
        return fresh === saved
      },
    }),
    [tagState, wantMode, wantValues, round10],
  )

  const toggle = (id: string | number): void => {
    const numId = Number(id)
    setWant((prev) => {
      const next = new Set(prev)
      if (next.has(numId)) next.delete(numId)
      else next.add(numId)
      return next
    })
  }
  const onValueChange = (id: string | number, v: number | null): void => {
    const numId = Number(id)
    setWantValues((prev) => {
      const next = { ...prev }
      if (v == null) delete next[numId]
      else next[numId] = v
      return next
    })
  }
  const toggleCollapse = (k: string): void => {
    setCollapsed((prev) => (prev.includes(k) ? prev.filter((x) => x !== k) : [...prev, k]))
  }
  const setType = (k: string, v: boolean): void => setTypeFlags((prev) => ({ ...prev, [k]: v }))

  // Build tag-grouped affix sections (a mod appears under each tag it carries),
  // filtered by search across localized text, search keywords, and English text.
  const matches = (m: (typeof activeMods)[number]): boolean =>
    matchesLocalizedSearch(search, formatModText(m.text), m.searchText, ENGLISH_TEXT_BY_ID.get(m.id))
  // Tag sections whose tag matches a selected Type qualifier (e.g. Breach) float to
  // the top so the relevant affixes lead the list. Stable sort keeps the original
  // TAG_SECTIONS order within the promoted and non-promoted groups.
  const promotedTags = new Set(TYPE_LABELS.filter(([k]) => type[k]).map(([k]) => k as string))
  const grouped = TAG_SECTIONS.map(([tagKey, getLabel]) => ({
    label: getLabel(),
    key: tagKey,
    color: TAB_COLORS.want,
    mods: activeMods
      .filter((m) => m.tags.includes(tagKey) && matches(m))
      .map((m) => ({
        id: m.id,
        text: m.text,
        ...(regexLang === 'tr' && m.translated === false && m.searchText
          ? { detail: m.searchText, detailTitle: 'Türkçe arama / açıklama' }
          : {}),
      })),
  }))
    .filter((g) => g.mods.length > 0)
    .sort((a, b) => (promotedTags.has(a.key) ? 0 : 1) - (promotedTags.has(b.key) ? 0 : 1))

  const qualifierCount =
    (normal || magic || rare ? 1 : 0) +
    TYPE_LABELS.reduce((n, [k]) => n + (type[k] ? 1 : 0), 0) +
    (usesEnabled ? 1 : 0) +
    (round10 ? 1 : 0)

  return (
    <>
      <div className="flex flex-col px-3 py-2 border-b border-border bg-bg-card">
        <div className="flex items-center gap-[6px]">
          {sharedNewChip}
          <FilterChip
            label={
              <>
                <Search size={12} theme="outline" fill="currentColor" /> {m.regex_search_chip()}
              </>
            }
            active={searchOpen}
            solidInactive
            onClick={() => {
              if (searchOpen) {
                setSearchOpen(false)
                setSearch('')
              } else {
                setShowTradeResults(false)
                setSearchOpen(true)
                onPanelOpen?.()
              }
            }}
          />
          {sharedSaveChip}
          {sharedLoadChip}
          <FilterChip
            label={
              showTradeResults ? (
                <>
                  <Left size={12} theme="outline" fill="currentColor" /> {m.regex_go_back()}
                </>
              ) : (
                <>
                  <Buy size={12} theme="outline" fill="currentColor" /> {m.regex_trade_chip()}
                </>
              )
            }
            active={showTradeResults}
            solidInactive={!showTradeResults && regex.trim().length > 0}
            onClick={async () => {
              if (showTradeResults) {
                setShowTradeResults(false)
                return
              }
              setSearchOpen(false)
              setSearch('')
              const wantTexts = TABLET_MODS.filter((m) => want.has(m.id)).map((m) => m.text)
              setExpandedListing(null)
              await trade.runSearch(() =>
                window.api.tabletRegexTrade({
                  wantTexts,
                  wantMode,
                  wantValues,
                  rarity: { normal, magic, rare },
                  typeFlags,
                  uses: { enabled: usesEnabled, value: usesValue },
                }),
              )
              setShowTradeResults(true)
            }}
          />
        </div>
        <div
          className="overflow-hidden transition-all duration-150"
          style={{
            maxHeight: searchOpen ? 40 : 0,
            marginTop: searchOpen ? 8 : 0,
            opacity: searchOpen ? 1 : 0,
            visibility: searchOpen ? 'visible' : 'hidden',
          }}
        >
          <div className="relative">
            <input
              type="text"
              placeholder={m.regex_search_affixes_placeholder()}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full text-[11px] bg-black/30 rounded px-2 py-[5px] border-none pr-6"
            />
            {search && (
              <div
                onClick={() => setSearch('')}
                className="absolute right-1 top-1/2 -translate-y-1/2 cursor-pointer text-text-dim hover:text-text"
              >
                <CloseSmall size={14} theme="outline" fill="currentColor" />
              </div>
            )}
          </div>
        </div>
        {sharedSavePanel}
      </div>

      {sharedSavedPresets}

      {showTradeResults && (
        <TradeResults
          tradeTotal={trade.total}
          tradeQueryId={trade.queryId}
          tradeLeague={trade.league}
          tradeError={trade.error}
          tradeListings={trade.listings}
          tradeRemainingIds={trade.remainingIds}
          tradeLoadMore={trade.loadMore}
          loadingMore={trade.loadingMore}
          expandedListing={expandedListing}
          setExpandedListing={setExpandedListing}
          priceChipMinWidth={priceChipMinWidth}
          rateLimitTiers={trade.rateLimitTiers}
          itemClass="Tablet"
        />
      )}

      {/* Category tab strip */}
      {!showTradeResults && (
        <div className="flex gap-1 px-2 pt-1 pb-0 bg-bg-card">
          {(
            [
              ['qualifiers', m.regex_subtab_qualifiers(), AddOne, qualifierCount],
              ['affixes', m.regex_subtab_affixes(), Components, want.size],
            ] as const
          ).map(([k, label, Icon, count], i, arr) => {
            const isActive = tab === k
            const showSep = i > 0 && !isActive && tab !== arr[i - 1][0]
            return (
              <Fragment key={k}>
                {showSep && <TabSeparator />}
                <button
                  onClick={() => setTab(k)}
                  className={`flex-1 flex items-center justify-between px-3 text-[11px] py-[5px] border-none cursor-pointer transition-colors relative ${isActive ? 'regex-tab-active' : ''}`}
                  style={{
                    background: isActive ? 'var(--bg-solid)' : 'transparent',
                    color: isActive ? TAB_COLORS.qualifiers : 'var(--text-dim)',
                    fontWeight: 600,
                    borderRadius: isActive ? '6px 6px 0 0' : '6px',
                    padding: isActive ? '5px 12px' : '1px 11px',
                    ...(isActive ? {} : { margin: '4px 1px' }),
                    minHeight: isActive ? 30 : undefined,
                  }}
                  onMouseEnter={(e) => {
                    if (!isActive) e.currentTarget.style.background = 'rgba(255,255,255,0.04)'
                  }}
                  onMouseLeave={(e) => {
                    if (!isActive) e.currentTarget.style.background = 'transparent'
                  }}
                >
                  <span className="flex items-center gap-[6px]">
                    <Icon size={15} theme="two-tone" fill={['currentColor', 'rgba(255,255,255,0.2)']} />
                    {label}
                  </span>
                  {count > 0 && (
                    <span style={{ transform: 'translateY(1px)' }}>
                      <InfoChip color={TAB_COLORS.qualifiers}>
                        <span className="font-bold">{count}</span>
                      </InfoChip>
                    </span>
                  )}
                </button>
              </Fragment>
            )
          })}
        </div>
      )}

      {!showTradeResults && tab === 'affixes' && (
        <div
          className="flex items-center justify-end gap-[6px] px-3 py-[6px] border-b border-border"
          style={{ background: 'var(--bg-solid)' }}
        >
          <FilterChip
            label={m.regex_match_any()}
            active={wantMode === 'any'}
            onClick={() => setWantMode('any')}
            color={TAB_COLORS.want}
          />
          <FilterChip
            label={m.regex_match_all()}
            active={wantMode === 'all'}
            onClick={() => setWantMode('all')}
            color={TAB_COLORS.want}
          />
        </div>
      )}

      {!showTradeResults && tab === 'affixes' && (
        <ModList
          grouped={grouped}
          selected={want as Set<string | number>}
          collapsed={new Set(collapsed)}
          tabColor={TAB_COLORS.want}
          selectedTint="rgba(129,199,132,0.08)"
          toggle={toggle}
          toggleCollapse={toggleCollapse}
          values={wantValues}
          rangeHint={tabletRangeHint}
          onValueChange={onValueChange}
        />
      )}

      {!showTradeResults && tab === 'qualifiers' && (
        <div className="flex-1 overflow-y-auto bg-bg-card">
          <QualifierSection label={m.regex_sec_rarity()}>
            <ToggleRow label={m.regex_rarity_normal()} checked={normal} onChange={setNormal} />
            <ToggleRow label={m.regex_rarity_magic()} checked={magic} onChange={setMagic} alt />
            <ToggleRow label={m.regex_rarity_rare()} checked={rare} onChange={setRare} />
          </QualifierSection>
          <QualifierSection label={m.regex_tablet_sec_type()}>
            {TYPE_LABELS.map(([k, label], i) => (
              <ToggleRow
                key={k}
                label={TABLET_TYPE_LOCALIZED[k]?.() ?? label}
                checked={type[k]}
                onChange={(v) => setType(k, v)}
                alt={i % 2 === 1}
              />
            ))}
          </QualifierSection>
          <QualifierSection label={m.regex_tablet_sec_uses()}>
            <div className="flex items-center gap-2 px-3 py-[6px]">
              <div
                className="flex items-center gap-2 flex-1 cursor-pointer select-none"
                onClick={() => setUsesEnabled(!usesEnabled)}
              >
                <RegexCheckbox checked={usesEnabled} color={TAB_COLORS.qualifiers} />
                <span className="text-[11px]" style={{ color: usesEnabled ? 'var(--text)' : 'var(--text-dim)' }}>
                  {m.regex_tablet_min_uses()}
                </span>
              </div>
              <ScrubInput
                value={usesValue}
                placeholder="1"
                step={1}
                min={1}
                max={18}
                onChange={(v) => setUsesValue(v == null ? 1 : Math.max(1, Math.min(18, v)))}
              />
            </div>
          </QualifierSection>
          <QualifierSection label={m.regex_sec_output()}>
            <ToggleRow label={m.regex_round10_compact()} checked={round10} onChange={setRound10} />
          </QualifierSection>
        </div>
      )}
    </>
  )
})

function QualifierSection({ label, children }: { label: string; children: React.ReactNode }): JSX.Element {
  return (
    <div>
      <div
        className="flex items-center gap-2 px-3 py-[8px] sticky-group-header sticky top-0 z-[1]"
        style={{ height: 39, boxSizing: 'border-box' }}
      >
        <span className="text-[11px] uppercase tracking-wider font-bold flex-1 text-text">{label}</span>
      </div>
      {children}
    </div>
  )
}

function ToggleRow({
  label,
  checked,
  onChange,
  alt = false,
}: {
  label: string
  checked: boolean
  onChange: (b: boolean) => void
  alt?: boolean
}): JSX.Element {
  return (
    <div
      className="flex items-center gap-2 px-3 py-[6px] cursor-pointer select-none"
      style={{ background: alt ? 'rgba(255,255,255,0.02)' : 'transparent' }}
      onClick={() => onChange(!checked)}
    >
      <RegexCheckbox checked={checked} color={TAB_COLORS.qualifiers} />
      <span className="text-[11px] flex-1" style={{ color: checked ? 'var(--text)' : 'var(--text-dim)' }}>
        {label}
      </span>
    </div>
  )
}
