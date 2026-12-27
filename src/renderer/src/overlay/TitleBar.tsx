import { Setting, CloseSmall, ChartHistogram, Flask, Buy, AllApplication, Search, Remind } from '@icon-park/react'
import type { HideableTabKey, OverlayData } from '@shared/types'
import type { GameFeatures } from '@shared/game-features'
import { getCurrencyIcons } from '../shared/icons'
import { DIV_CARD_ICON_URL, divCardArtMap, iconMap, IP } from '../shared/constants'
import dustIconAsset from '../assets/currency/thaumaturgic-dust.png'
import appIcon from '../../../../resources/icon.png'
import poereIcon from '../assets/other/poere-logo.svg'
import type { View } from './view'
import { m } from '@shared/paraglide/messages.js'

interface TitleBarProps {
  panelWidth?: number
  scale?: number
  zoomPercent?: number
  maxHeight?: number
  fontScale?: number
  view: View
  overlayData: OverlayData | null
  poeVersion: 1 | 2 | null
  features: GameFeatures
  hasPriceCheckData: boolean
  hiddenTabs: Set<HideableTabKey>
  hiddenPluginTabIds: Set<string>
  pluginTabs: Array<{ pluginId: string; label: string; icon: string }>
  /** The Scalpel Trade extension has sent live-search hits. */
  showLiveHits: boolean
  /** How many live-search hits the user hasn't seen. */
  unseenLiveHits: number
  onSetView: (view: View | ((prev: View) => View)) => void
  onClose: () => void
  onMouseDown: (e: React.MouseEvent) => void
}

export function TitleBar({
  panelWidth = 540,
  scale = 1,
  zoomPercent,
  maxHeight,
  fontScale = 1,
  view,
  overlayData,
  poeVersion,
  features,
  hasPriceCheckData,
  hiddenTabs,
  hiddenPluginTabIds,
  pluginTabs,
  showLiveHits,
  unseenLiveHits,
  onSetView,
  onClose,
  onMouseDown,
}: TitleBarProps): JSX.Element {
  const fallbackIcon = getCurrencyIcons(poeVersion ?? 1).baseline
  // A hidden tab still shows while its tool is open (a hotkey can open it), so the row
  // always says where you are. The audit and tools belong to the item, so they keep
  // its tab as the way back.
  const showTab = (key: HideableTabKey): boolean =>
    !hiddenTabs.has(key) || view === key || (key === 'item' && (view === 'audit' || view === 'tools'))
  const visiblePluginTabs = pluginTabs.filter(
    (tab) => !hiddenPluginTabIds.has(tab.pluginId) || view === `plugin:${tab.pluginId}`,
  )

  // Reserve the brand, padding and gap, then count 30px tools at a 36px pitch.
  const capacity = Math.floor((panelWidth - 66 - 62 * fontScale) / 36)
  const builtInCount = [
    view === 'tools',
    view === 'audit',
    true, // search is always rendered
    Boolean(overlayData) && showTab('item'),
    showTab('pricecheck'),
    features.dustExplorer && showTab('dust'),
    features.divCards && showTab('divcards'),
    features.regexTool && showTab('regex'),
    showLiveHits,
  ].filter(Boolean).length
  const rightCount = (showTab('extras') ? 1 : 0) + 2 // setup + close
  const compact = capacity < builtInCount + rightCount
  const slots = compact ? Math.floor((panelWidth - 24 - 44 * fontScale) / 34) : capacity
  const pluginSlots = Math.max(0, slots - builtInCount - rightCount)
  const rowOnePluginTabs = visiblePluginTabs.slice(0, pluginSlots)
  const overflowPluginTabs = visiblePluginTabs.slice(pluginSlots)

  const renderPluginTab = (t: { pluginId: string; label: string; icon: string }): JSX.Element => {
    // Clamp every plugin-supplied SVG to the canonical 16x16 title-bar
    // size. The descendant selector picks up SVGs wrapped in any depth of
    // host element from the plugin's markup (iconpark output wraps its
    // svg in an outer span, for example). CSS wins over the SVG's
    // width/height attrs, so plugin authors don't need to set sizing.
    const base = 'btn-bounce w-[30px] h-[30px] flex items-center justify-center [&_svg]:w-4 [&_svg]:h-4 [&_svg]:block'
    const className = view === `plugin:${t.pluginId}` ? `${base} bg-accent text-bg-solid` : base
    return (
      <button
        key={t.pluginId}
        aria-current={view === `plugin:${t.pluginId}` ? 'page' : undefined}
        onClick={() => onSetView(`plugin:${t.pluginId}`)}
        title={t.label}
        className={className}
        dangerouslySetInnerHTML={{ __html: t.icon }}
      />
    )
  }

  return (
    <div
      className={`shrink-0 overflow-y-auto border-b border-border cursor-grab ${compact ? 'px-1.5 py-1.5' : 'px-3.5 py-2.5'}`}
      // Keep navigation at frame scale so zoomed content still has room to scroll.
      style={{ maxHeight, zoom: scale }}
      onMouseDown={onMouseDown}
    >
      <div className="flex items-center gap-3">
        <span className="relative shrink-0 text-accent font-bold">
          {/* Keep the same space throughout the gesture so the toolbar never shifts a row. */}
          <span
            className={`flex items-center gap-1.5 tracking-[1px] ${compact ? 'w-[3em]' : ''} ${zoomPercent != null ? 'invisible' : ''}`}
          >
            <img src={appIcon} alt="" className="w-4 h-4" />
            {!compact && (
              <span className="flex flex-col items-start leading-none">
                Scalpel
                <span className="text-[11px] text-text-dim font-medium tracking-normal mt-0.5">v{__APP_VERSION__}</span>
              </span>
            )}
          </span>
          {zoomPercent != null && (
            <output className="absolute inset-0 flex items-center tabular-nums">{zoomPercent}%</output>
          )}
        </span>
        <div className={`ml-auto flex flex-wrap justify-end items-center ${compact ? 'gap-1' : 'gap-1.5'}`}>
          {/* Tools tab -- only visible when active */}
          {view === 'tools' && (
            <button
              aria-current={view === 'tools' ? 'page' : undefined}
              onClick={() => onSetView('tools')}
              title={m.feature_tools()}
              className="btn-bounce w-[30px] h-[30px] flex items-center justify-center bg-accent text-bg-solid"
            >
              <Flask size={16} {...IP} />
            </button>
          )}
          {/* Audit tab -- only visible when active. Procced by the audit-tier button in the
            filter editor or the openAudit hotkey, never user-toggleable. Click is a no-op
            re-affirm (matches Tools); navigation away clears it. */}
          {view === 'audit' && (
            <button
              aria-current={view === 'audit' ? 'page' : undefined}
              onClick={() => onSetView('audit')}
              title={m.feature_price_audit()}
              className="btn-bounce w-[30px] h-[30px] flex items-center justify-center bg-accent text-bg-solid"
            >
              <ChartHistogram size={16} {...IP} />
            </button>
          )}
          {/* Search tab -- the one button that's always here, in the same slot, whether or
            not anything is copied. Opens the same view a dry-fired hotkey lands on. */}
          <button
            aria-current={view === 'no-item' ? 'page' : undefined}
            onClick={() => onSetView('no-item')}
            title={m.overlay_no_item_title()}
            className="btn-bounce w-[30px] h-[30px] flex items-center justify-center"
            style={{
              background: view === 'no-item' ? 'var(--accent)' : undefined,
              color: view === 'no-item' ? 'var(--bg-solid)' : undefined,
            }}
          >
            <Search size={16} {...IP} />
          </button>
          {/* Item icon -- navigates back to the filter page. Nothing copied means no item
            art and nowhere to navigate, so the tab isn't rendered at all. */}
          {overlayData && showTab('item') && (
            <button
              aria-current={view === 'item' ? 'page' : undefined}
              onClick={() => onSetView('item')}
              title={m.feature_filter_editor()}
              className="btn-bounce p-0.5 w-[30px] h-[30px] flex items-center justify-center"
              style={{
                background: view === 'item' ? 'var(--accent)' : undefined,
                color: view === 'item' ? 'var(--bg-solid)' : undefined,
              }}
            >
              {(() => {
                const isDivCard = overlayData.item.itemClass === 'Divination Cards'
                const divArt = isDivCard
                  ? (divCardArtMap.get(overlayData.item.baseType) ?? divCardArtMap.get(overlayData.item.name))
                  : undefined
                const src = divArt
                  ? `https://web.poecdn.com/image/divination-card/${divArt}.png`
                  : (iconMap[overlayData.item.name] ?? iconMap[overlayData.item.baseType] ?? fallbackIcon)
                return (
                  <img
                    src={src}
                    alt=""
                    className="w-5 h-5 object-contain"
                    style={{
                      imageRendering: 'auto',
                      borderRadius: divArt ? 2 : 0,
                    }}
                  />
                )
              })()}
            </button>
          )}
          {showTab('pricecheck') && (
            <button
              aria-current={view === 'pricecheck' ? 'page' : undefined}
              onClick={() => hasPriceCheckData && onSetView('pricecheck')}
              disabled={!hasPriceCheckData}
              title={hasPriceCheckData ? m.feature_price_checker() : m.titlebar_price_checker_empty()}
              className="btn-bounce w-[30px] h-[30px] flex items-center justify-center disabled:cursor-default"
              style={{
                background: view === 'pricecheck' ? 'var(--accent)' : undefined,
                color: view === 'pricecheck' ? 'var(--bg-solid)' : undefined,
                opacity: hasPriceCheckData ? 1 : 0.35,
              }}
            >
              <Buy size={16} {...IP} />
            </button>
          )}
          {features.dustExplorer && showTab('dust') && (
            <button
              aria-current={view === 'dust' ? 'page' : undefined}
              onClick={() => onSetView('dust')}
              title={m.feature_dust_explorer()}
              className="btn-bounce w-[30px] h-[30px] flex items-center justify-center p-0.5"
              style={{
                background: view === 'dust' ? 'var(--accent)' : undefined,
              }}
            >
              <img src={dustIconAsset} alt="" className="w-[18px] h-[18px] object-contain" />
            </button>
          )}
          {features.divCards && showTab('divcards') && (
            <button
              aria-current={view === 'divcards' ? 'page' : undefined}
              onClick={() => onSetView('divcards')}
              title={m.feature_div_card_explorer()}
              className="btn-bounce w-[30px] h-[30px] flex items-center justify-center p-0.5"
              style={{
                background: view === 'divcards' ? 'var(--accent)' : undefined,
              }}
            >
              {/* The art is near-black, so lift it off the dark button. */}
              <img
                src={DIV_CARD_ICON_URL}
                alt=""
                className="w-[18px] h-[18px] object-contain"
                style={{ filter: view === 'divcards' ? undefined : 'brightness(2)' }}
              />
            </button>
          )}
          {features.regexTool && showTab('regex') && (
            <button
              aria-current={view === 'regex' ? 'page' : undefined}
              onClick={() => onSetView('regex')}
              title={m.feature_regex_tool()}
              className="btn-bounce w-[30px] h-[30px] flex items-center justify-center p-0.5"
              style={{
                background: view === 'regex' ? 'var(--accent)' : undefined,
              }}
            >
              <img
                src={poereIcon}
                alt=""
                className="w-[18px] h-[18px] object-contain"
                style={{ filter: view === 'regex' ? 'brightness(0.1)' : 'none' }}
              />
            </button>
          )}
          {/* Live-search hits -- only once the browser extension has sent some. */}
          {showLiveHits && (
            <button
              aria-current={view === 'livehits' ? 'page' : undefined}
              onClick={() => onSetView('livehits')}
              title={m.live_hits_title()}
              // The dot, for a screen reader.
              aria-label={unseenLiveHits > 0 ? m.live_hits_unseen() : undefined}
              className="btn-bounce relative w-[30px] h-[30px] flex items-center justify-center"
              style={{
                background: view === 'livehits' ? 'var(--accent)' : undefined,
                color: view === 'livehits' ? 'var(--bg-solid)' : undefined,
              }}
            >
              <Remind size={16} {...IP} />
              {unseenLiveHits > 0 && (
                <span
                  aria-hidden
                  className={`absolute top-1 right-1 w-1.5 h-1.5 rounded-full ${
                    view === 'livehits' ? 'bg-bg-solid' : 'bg-accent'
                  }`}
                />
              )}
            </button>
          )}
          {rowOnePluginTabs.map(renderPluginTab)}
          {showTab('extras') && (
            <button
              aria-current={view === 'extras' ? 'page' : undefined}
              onClick={() => onSetView('extras')}
              title={m.feature_extra_features()}
              className="btn-bounce w-[30px] h-[30px] flex items-center justify-center"
              style={{
                background: view === 'extras' ? 'var(--accent)' : undefined,
                color: view === 'extras' ? 'var(--bg-solid)' : undefined,
              }}
            >
              <AllApplication size={16} {...IP} />
            </button>
          )}
          <button
            aria-current={view === 'setup' ? 'page' : undefined}
            onClick={() => onSetView('setup')}
            title={m.settings_title()}
            className="btn-bounce w-[30px] h-[30px] flex items-center justify-center"
            style={{
              background: view === 'setup' ? 'var(--accent)' : undefined,
              color: view === 'setup' ? 'var(--bg-solid)' : undefined,
            }}
          >
            <Setting size={16} {...IP} />
          </button>
          <button
            onClick={onClose}
            aria-label="Close"
            className="btn-bounce btn-ghost w-[30px] h-[30px] flex items-center justify-center"
          >
            <CloseSmall size={16} {...IP} />
          </button>
        </div>
      </div>
      {overflowPluginTabs.length > 0 && (
        // pr-9 keeps the close button's 36px slot (30px button + 6px gap) clear,
        // so the wrapped row ends one slot short of the panel edge, under the gear.
        <nav aria-label="Plugin tabs" className="mt-1.5 flex flex-wrap items-center justify-end gap-1.5 pr-9">
          {overflowPluginTabs.map(renderPluginTab)}
        </nav>
      )}
    </div>
  )
}
