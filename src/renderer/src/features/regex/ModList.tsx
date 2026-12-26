import { Down, Right } from '@icon-park/react'
import { m } from '@shared/paraglide/messages.js'
import { InfoChip } from '../../shared/InfoChip'
import { formatModText, RegexCheckbox, ROW_LABEL_CLASS } from './mapmods-helpers'
import { ScrubInput } from '../../components/primitives/ScrubInput'
import { zebraRowBg } from '../../shared/utils'

type ModId = string | number

export interface ModListMod<Id extends ModId> {
  id: Id
  text: string
  /** Secondary line for map reward percentages or localized subtitle. */
  detail?: React.ReactNode
  detailTitle?: string
  /** Optional control between the roll editor and the badges. */
  indicator?: React.ReactNode
  /** Short labels rendered on the right, in order (e.g. "NM" for nightmare, "P"/"S"
   *  for a map mod's affix). `title` is the hover text spelling out the label. */
  badges?: ModListBadge[]
}

export interface ModListBadge {
  label: string
  color: string
  title?: string
}

export interface ModGroup<Id extends ModId> {
  mods: ModListMod<Id>[]
  label: string
  color: string
  /** Stable key for collapse-state lookup. */
  key: string
}

interface ModListProps<Id extends ModId> {
  /** Pre-grouped + sorted mod groups. */
  grouped: ModGroup<Id>[]
  /** Mods currently checked. */
  selected: ReadonlySet<Id>
  /** Group keys that are collapsed. */
  collapsed: ReadonlySet<string>
  /** Color used for checkbox fill when selected. */
  tabColor: string
  /** Row background tint when selected. */
  selectedTint: string
  toggle: (id: Id) => void
  toggleCollapse: (key: string) => void
  /** Optional per-mod value support (waystones). When omitted, no value inputs render. */
  values?: Record<Id, number>
  /** Returns the placeholder hint (e.g. "20-40") for a ranged mod, or undefined when
   *  the mod has no numeric range and should show no input. */
  rangeHint?: (id: Id) => string | undefined
  /** Called when the user edits a row's value; null clears it. */
  onValueChange?: (id: Id, value: number | null) => void
}

/** The checkbox list of mods underneath a tab. Groups by category with sticky headers +
 *  collapse state; selected rows tint according to the caller-provided selectedTint. */
export function ModList<Id extends ModId>({
  grouped,
  selected,
  collapsed,
  tabColor,
  selectedTint,
  toggle,
  toggleCollapse,
  values,
  rangeHint,
  onValueChange,
}: ModListProps<Id>): JSX.Element {
  return (
    <div className="flex-1 overflow-y-auto bg-bg-card">
      {grouped.map(({ mods, label, color, key }) => {
        const isCollapsed = collapsed.has(key)
        const selectedInGroup = mods.filter((m) => selected.has(m.id)).length
        return (
          <div key={key}>
            {/* role="button" rather than <button>: the header holds block-level InfoChip.
                Same keyboard pattern as the mod rows below. */}
            <div
              role="button"
              tabIndex={0}
              aria-expanded={!isCollapsed}
              className="flex items-center gap-2 px-3 py-[8px] sticky-group-header cursor-pointer select-none sticky top-0 z-[1]"
              onClick={() => toggleCollapse(key)}
              onKeyDown={(event) => {
                if (event.key === ' ' || event.key === 'Enter') {
                  event.preventDefault()
                  toggleCollapse(key)
                }
              }}
            >
              <div className="w-2 h-2 rounded-full shrink-0" style={{ background: color }} />
              <span
                className="text-[11px] uppercase tracking-wider font-bold flex-1 min-w-0 break-words"
                style={{ color }}
              >
                {label}
              </span>
              {selectedInGroup > 0 && (
                <InfoChip color={color}>
                  <span className="font-bold">{selectedInGroup}</span>
                </InfoChip>
              )}
              {isCollapsed ? (
                <Right size={12} theme="two-tone" fill={['currentColor', 'currentColor']} className="text-text-dim" />
              ) : (
                <Down size={12} theme="two-tone" fill={['currentColor', 'currentColor']} className="text-text-dim" />
              )}
            </div>
            {!isCollapsed &&
              mods.map((mod, mi) => {
                const isSelected = selected.has(mod.id)
                const valueHint = rangeHint?.(mod.id)
                return (
                  <div
                    key={mod.id}
                    data-reading-row
                    onClick={() => toggle(mod.id)}
                    role={onValueChange ? undefined : 'checkbox'}
                    aria-checked={onValueChange ? undefined : isSelected}
                    tabIndex={onValueChange ? undefined : 0}
                    onKeyDown={(event) => {
                      if (!onValueChange && (event.key === ' ' || event.key === 'Enter')) {
                        event.preventDefault()
                        toggle(mod.id)
                      }
                    }}
                    className="flex flex-wrap items-center justify-end gap-x-2 gap-y-1 px-3 py-[4px] cursor-pointer select-none transition-colors"
                    style={{
                      background: isSelected ? selectedTint : zebraRowBg(mi),
                    }}
                  >
                    {onValueChange ? (
                      // Let activation bubble to the row, just like a click on its label.
                      // Keep the editor and risk control outside the checkbox.
                      <button
                        type="button"
                        role="checkbox"
                        aria-checked={isSelected}
                        aria-label={formatModText(mod.text)}
                        className="shrink-0 bg-transparent p-0"
                      >
                        <RegexCheckbox checked={isSelected} color={tabColor} />
                      </button>
                    ) : (
                      <RegexCheckbox checked={isSelected} color={tabColor} />
                    )}
                    <span className={`${ROW_LABEL_CLASS} min-w-0 grow basis-[min(12em,70%)] break-words`}>
                      {formatModText(mod.text)}
                      {mod.detail && (
                        <span
                          className="block text-[12px] leading-snug text-text-dim tabular-nums"
                          title={mod.detailTitle ?? m.regex_maps_base_bonuses_title()}
                        >
                          {mod.detail}
                        </span>
                      )}
                    </span>
                    {isSelected && onValueChange && valueHint && (
                      // Wrapper stops the scrubber's mousedown/click from bubbling to the
                      // row's toggle handler, so editing a value doesn't deselect the mod.
                      <span
                        className="shrink-0"
                        onClick={(e) => e.stopPropagation()}
                        onMouseDown={(e) => e.stopPropagation()}
                      >
                        <ScrubInput
                          label={formatModText(mod.text)}
                          value={values?.[mod.id] ?? null}
                          placeholder={valueHint}
                          onChange={(v) => onValueChange(mod.id, v)}
                        />
                      </span>
                    )}
                    {mod.indicator}
                    {mod.badges?.map((b) => (
                      // Same dark pill as InfoChip; the fixed min width keeps one-letter
                      // badges (P/S) stacked in a straight column down the list.
                      <span
                        key={b.label}
                        className="inline-flex items-center justify-center min-h-4 min-w-[16px] px-[3px] rounded-[4px] bg-black/30 text-[10px] font-bold leading-none shrink-0"
                        style={{ color: b.color }}
                        title={b.title}
                      >
                        <span aria-hidden={b.title ? true : undefined}>{b.label}</span>
                        {b.title && <span className="sr-only">{b.title}</span>}
                      </span>
                    ))}
                  </div>
                )
              })}
          </div>
        )
      })}
    </div>
  )
}
