import { useEffect, useRef } from 'react'
import dustIcon from '../../assets/currency/thaumaturgic-dust.png'
import { Button } from '../../components/primitives/Button'
import { CurrencyIcon } from '../../shared/CurrencyIcon'
import { InfoHint } from '../../shared/InfoHint'
import { usePoeVersion } from '../../shared/poe-version-context'
import { AuditRow } from './AuditRow'
import type { AuditZone } from './audit-split'
import { type AuditItem, formatDust, formatThreshold } from './constants'
import { MoveBar } from './MoveBar'
import { FilterModeToggle, PriceSlider, DustSlider } from './SliderControls'
import type { AuditState } from './useAuditState'
import { m } from '@shared/paraglide/messages.js'

interface AuditTierControlsProps {
  state: AuditState
  /** The audited tier is already hidden. */
  hidden: boolean
}

export function AuditTierControls({ state, hidden }: AuditTierControlsProps): JSX.Element | null {
  // With no prices at all there is nothing to split. The list says so instead.
  if (state.isEmpty || state.loading || !(state.hasPrices || state.justMoved)) return null

  return (
    <div className="flex flex-col gap-2 border-t border-border" style={{ padding: '10px 12px' }}>
      <div className="flex items-center">
        <span className="section-title">{m.audit_title()}</span>
        <InfoHint text={state.isUniqueTier ? m.audit_desc_unique() : m.audit_desc_normal()} />
      </div>
      <div className="flex items-center gap-[6px]">
        <FilterModeToggle state={state} />
        {state.mode !== 'dust' && <PriceSlider state={state} />}
        {state.mode !== 'price' && <DustSlider state={state} />}
      </div>
      <MoveBar state={state} fromHidden={hidden} />
    </div>
  )
}

const ZONE_TINT: Partial<Record<AuditZone, string>> = { above: 'var(--match)', below: 'var(--danger)' }

function rowBackground(zone: AuditZone, i: number): string {
  const tint = ZONE_TINT[zone]
  if (!tint) return i % 2 === 0 ? 'rgba(0,0,0,0.25)' : 'rgba(0,0,0,0.15)'
  return `color-mix(in srgb, ${tint} ${i % 2 === 0 ? 11 : 7}%, transparent)`
}

/** The line in the list where the split falls. */
function SplitLine({ state }: { state: AuditState }): JSX.Element {
  const baseline = usePoeVersion() === 2 ? 'exalted' : 'chaos'
  const { split, mode, divineRate, mirrorRate } = state
  const price = formatThreshold(split.price ?? 0, divineRate, mirrorRate, baseline)
  return (
    <div className="flex items-center gap-2 px-3 h-6 bg-black/30 shrink-0">
      <span className="flex-1 h-px bg-accent opacity-40" />
      <span className="flex items-center gap-2 text-[11px] font-mono font-semibold text-accent">
        {mode !== 'dust' && (
          <span className="flex items-center gap-[3px]">
            {price.text}
            <CurrencyIcon name={price.currency} className="w-3 h-3" />
          </span>
        )}
        {mode !== 'price' && (
          <span className="flex items-center gap-[3px]">
            {formatDust(split.dust ?? 0)}
            <img src={dustIcon} alt="" className="w-3 h-3" />
          </span>
        )}
      </span>
      <span className="flex-1 h-px bg-accent opacity-40" />
    </div>
  )
}

function missingLabel(mode: AuditState['mode']): string {
  if (mode === 'dust') return m.audit_no_dust_data()
  if (mode === 'both') return m.audit_no_both_data()
  return m.audit_no_price_data()
}

interface PriceAuditProps {
  state: AuditState
  itemClass: string
  onSelectItem?: () => void
}

export function PriceAudit({ state, itemClass, onSelectItem }: PriceAuditProps): JSX.Element {
  const { items, loading, loadFailed, isEmpty, zones, split, active, mode, baseTypes } = state
  const showList = state.hasPrices || state.justMoved
  const list = useRef<HTMLDivElement>(null)
  const line = useRef<HTMLDivElement>(null)
  const shown = useRef({ split, mode })

  // Follow the split while the slider moves, so the rows it is about to cut are
  // the ones on screen. Opening a tier leaves the list at the top.
  useEffect(() => {
    if (shown.current.split === split && shown.current.mode === mode) return
    shown.current = { split, mode }
    if (list.current && line.current)
      list.current.scrollTop = line.current.offsetTop - (list.current.clientHeight - line.current.offsetHeight) / 2
    else if (list.current) list.current.scrollTop = 0
  }, [split, mode])

  const rows = (zone: AuditZone, zoneItems: AuditItem[]): JSX.Element[] =>
    zoneItems.map((it, i) => (
      <div key={it.name} style={{ background: rowBackground(zone, i), opacity: active && zone === 'middle' ? 0.5 : 1 }}>
        <AuditRow
          item={it}
          upTo={state.isUniqueTier}
          divineRate={state.divineRate}
          mirrorRate={state.mirrorRate}
          itemClass={itemClass}
          onSelectItem={onSelectItem}
        />
      </div>
    ))

  return (
    <div className="bg-bg-card rounded overflow-hidden flex flex-col flex-1 min-h-0">
      {!isEmpty && loading && (
        <div className="px-3 py-4 text-center text-[11px] text-text-dim">
          {m.audit_fetching_prices({ count: baseTypes.length })}
        </div>
      )}

      {isEmpty && (
        <div className="flex-1 flex items-center justify-center p-6 text-text-dim text-[12px]">
          {m.audit_empty_tier()}
        </div>
      )}

      {!isEmpty && loadFailed && (
        <div className="flex-1 flex flex-col items-center justify-center gap-2 p-6 text-center">
          <div className="text-[12px] text-text">{m.audit_load_failed()}</div>
          <Button size="sm" onClick={state.retry}>
            {m.audit_retry()}
          </Button>
        </div>
      )}

      {!isEmpty && !loading && items.length > 0 && !showList && (
        <div className="flex-1 flex flex-col items-center justify-center gap-1 p-6 text-center">
          <div className="text-[12px] text-text">{m.audit_unavailable_title()}</div>
          <div className="text-[10px] text-text-dim leading-[1.4] max-w-[260px]">{m.audit_unavailable_desc()}</div>
        </div>
      )}

      {!isEmpty && !loading && showList && (
        <div ref={list} className="flex-1 min-h-0 overflow-y-auto relative">
          {rows('above', zones.above)}
          {active && (
            <div ref={line}>
              <SplitLine state={state} />
            </div>
          )}
          {rows('middle', zones.middle)}
          {active && mode === 'both' && zones.middle.length > 0 && zones.below.length > 0 && (
            <div className="h-px bg-accent opacity-40" />
          )}
          {rows('below', zones.below)}
          {zones.missing.length > 0 && (
            <>
              <div className="text-[11px] text-text-dim px-3 pt-2 pb-1">{missingLabel(mode)}</div>
              {rows('missing', zones.missing)}
            </>
          )}
        </div>
      )}
    </div>
  )
}
