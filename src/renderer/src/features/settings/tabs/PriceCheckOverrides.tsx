import { CloseSmall, Down, Right } from '@icon-park/react'
import { type ReactNode, useCallback, useEffect, useRef, useState } from 'react'
import type { ListedOverride, OverrideListEntry, OverrideScopeKind } from '@shared/price-check-overrides'
import { Button } from '@renderer/components/primitives/Button'
import { ToggleSwitch } from '@renderer/components/primitives/ToggleSwitch'
import { RemoveButton } from '@renderer/components/RemoveButton'
import { LearnedIcon } from '@renderer/features/price-check/LearnedIcon'
import { CollapsibleSection } from '@renderer/shared/CollapsibleSection'
import { IP } from '@renderer/shared/constants'
import { renderSelectOptions, type SelectOption } from '@renderer/shared/select-options'
import { m } from '@shared/paraglide/messages.js'
import {
  arrangeOverrides,
  byItem,
  matchesSearch,
  overrideKey,
  overrideScopeLabel,
  type OverrideSort,
  type OverrideShow,
  passesShow,
} from './override-list'

const GROUP_LABELS: Record<OverrideScopeKind, () => string> = {
  all: m.settings_pc_overrides_group_all,
  class: m.settings_pc_overrides_group_class,
  base: m.settings_pc_overrides_group_base,
  unique: m.settings_pc_overrides_group_unique,
}

// Built on render, because the language can change while the tab is open.
const showOptions = (): Array<SelectOption<OverrideShow>> => [
  { value: 'everything', label: m.settings_pc_overrides_show_everything() },
  { value: 'mine', label: m.settings_pc_overrides_show_mine() },
  { value: 'learned', label: m.settings_pc_overrides_show_learned() },
  { value: 'on', label: m.settings_pc_overrides_show_on() },
  { value: 'off', label: m.settings_pc_overrides_show_off() },
  { value: 'all', label: m.settings_pc_overrides_show_all() },
  { value: 'class', label: m.settings_pc_overrides_show_class() },
  { value: 'base', label: m.settings_pc_overrides_show_base() },
  { value: 'unique', label: m.settings_pc_overrides_show_unique() },
]

const sortOptions = (): Array<SelectOption<OverrideSort>> => [
  { value: 'item', label: m.settings_pc_overrides_sort_item() },
  { value: 'filter', label: m.settings_pc_overrides_sort_filter() },
  { value: 'latest', label: m.settings_pc_overrides_sort_latest() },
]

/** The saved overrides and learned preferences for the current game. Main picks the game, `poeVersion` says when to ask again. */
export function PriceCheckOverrides({ poeVersion }: { poeVersion: number }): JSX.Element | null {
  const [entries, setEntries] = useState<OverrideListEntry[] | null>(null)
  // Bumped when the game changes or the tab closes, so a late answer is dropped.
  const generation = useRef(0)

  const show = useCallback((request: Promise<OverrideListEntry[]>, onFail?: () => void) => {
    const asked = generation.current
    request.then(
      (list) => {
        if (asked === generation.current) setEntries(list)
      },
      () => {
        if (asked === generation.current) onFail?.()
      },
    )
  }, [])

  const load = useCallback(() => show(window.api.listPriceCheckOverrides(), () => setEntries([])), [show])

  useEffect(() => {
    setEntries(null)
    load()
    return () => {
      generation.current++
    }
  }, [load, poeVersion])

  // Main can wait for the stat names, and "0" would be wrong until it answers.
  if (!entries) return null

  return (
    <div className="mt-3">
      <CollapsibleSection
        title={<span className="settings-section-title">{m.settings_pc_overrides({ count: entries.length })}</span>}
      >
        <OverrideRows
          entries={entries}
          onOpen={load}
          onUpdate={(entry) => show(window.api.updatePriceCheckOverride(entry))}
          onRemove={(gone) => show(window.api.removePriceCheckOverrides(gone))}
        />
      </CollapsibleSection>
    </div>
  )
}

function OverrideRows({
  entries,
  onOpen,
  onUpdate,
  onRemove,
}: {
  entries: OverrideListEntry[]
  onOpen: () => void
  onUpdate: (entry: ListedOverride) => void
  onRemove: (entries: ListedOverride[]) => void
}): JSX.Element {
  const [query, setQuery] = useState('')
  const [show, setShow] = useState<OverrideShow>('everything')
  const [sort, setSort] = useState<OverrideSort>('item')
  const [closed, setClosed] = useState<OverrideScopeKind[]>([])
  // A flipped row can stop matching the filter. It stays until the filter changes, so a misclick can be undone.
  const [flipped, setFlipped] = useState<string[]>([])

  // The app window can stay on this tab while the overlay saves new overrides.
  useEffect(onOpen, [onOpen])

  if (entries.length === 0) {
    return <div className="mt-[6px] text-[11px] text-text-dim">{m.settings_pc_overrides_empty()}</div>
  }

  const searching = query.trim() !== ''
  const shown = entries.filter(
    (e) => (passesShow(e, show) || flipped.includes(overrideKey(e))) && (!searching || matchesSearch(e, query)),
  )
  const row = (entry: OverrideListEntry, showScope: boolean): JSX.Element => (
    <OverrideRow
      key={overrideKey(entry)}
      entry={entry}
      showScope={showScope}
      onFlip={(enabled) => {
        setFlipped([...flipped, overrideKey(entry)])
        onUpdate({ ...withoutName(entry), enabled })
      }}
      onRemove={() => onRemove([withoutName(entry)])}
    />
  )

  return (
    <div className="mt-[6px] rounded bg-black/30 overflow-hidden">
      <div className="flex flex-col gap-[6px] p-2 border-b border-border">
        <div className="relative">
          <input
            type="text"
            value={query}
            placeholder={m.settings_pc_overrides_search()}
            aria-label={m.settings_pc_overrides_search()}
            onChange={(e) => setQuery(e.target.value)}
            className="w-full text-[11px] bg-black/30 rounded px-[10px] py-[5px] border-none pr-6"
          />
          {query && (
            <button
              type="button"
              aria-label={m.settings_pc_overrides_clear_search()}
              onClick={() => setQuery('')}
              className="absolute right-1 top-1/2 -translate-y-1/2 flex !p-0 !bg-transparent border-none cursor-pointer text-text-dim hover:text-text"
            >
              <CloseSmall size={14} theme="outline" fill="currentColor" className="flex" />
            </button>
          )}
        </div>
        <div className="flex gap-[6px]">
          <ListSelect
            label={m.settings_pc_overrides_show()}
            value={show}
            options={showOptions()}
            onChange={(next) => {
              setShow(next)
              setFlipped([])
            }}
          />
          <ListSelect label={m.settings_pc_overrides_sort()} value={sort} options={sortOptions()} onChange={setSort} />
        </div>
      </div>

      {shown.length === 0 && (
        <div className="px-3 py-2 text-[11px] text-text-dim">{m.settings_pc_overrides_no_match()}</div>
      )}
      {arrangeOverrides(shown, sort).map(({ kind, entries: rows }) => {
        if (!kind) return <OverrideUl key="flat">{rows.map((e) => row(e, true))}</OverrideUl>
        // What was asked for would look missing in a closed group.
        const held = searching || show === kind
        const open = held || !closed.includes(kind)
        return (
          <div key={kind}>
            <button
              type="button"
              aria-expanded={open}
              disabled={held}
              className="flex items-center gap-[6px] w-full !rounded-none !px-3 !py-[5px] !bg-[color:color-mix(in_srgb,var(--accent)_18%,transparent)] border-none text-[11px] font-semibold text-text enabled:hover:!bg-[color:color-mix(in_srgb,var(--accent)_28%,transparent)] enabled:cursor-pointer disabled:cursor-default focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent"
              onClick={() => setClosed(open ? [...closed, kind] : closed.filter((k) => k !== kind))}
            >
              {open ? <Down size={12} {...IP} /> : <Right size={12} {...IP} />}
              {GROUP_LABELS[kind]()}
              <span className="ml-auto font-normal text-text-dim">{rows.length}</span>
            </button>
            {open &&
              byItem(rows).map((sameItem) => (
                <div key={sameItem[0].value}>
                  {/* A heading per item, so the names below it get the full width. */}
                  {kind !== 'all' && (
                    <div className="px-3 pt-[6px] text-[11px] font-semibold text-accent">{sameItem[0].value}</div>
                  )}
                  <OverrideUl>{sameItem.map((e) => row(e, false))}</OverrideUl>
                </div>
              ))}
          </div>
        )
      })}
      {shown.length > 0 && (
        <RemoveShownButton
          count={shown.length}
          filtered={searching || show !== 'everything'}
          onConfirm={() => onRemove(shown.map(withoutName))}
        />
      )}
    </div>
  )
}

function ListSelect<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string
  value: T
  options: Array<SelectOption<T>>
  onChange: (next: T) => void
}): JSX.Element {
  return (
    <select
      aria-label={label}
      value={value}
      onChange={(e) => onChange(e.target.value as T)}
      className="flex-1 min-w-0 rounded !pl-[10px] !pr-[22px] !py-[5px] !text-[11px] text-ellipsis focus-visible:ring-2 focus-visible:ring-accent"
    >
      {renderSelectOptions(options)}
    </select>
  )
}

function withoutName({ name: _, ...override }: OverrideListEntry): ListedOverride {
  return override
}

function OverrideUl({ children }: { children: ReactNode }): JSX.Element {
  return <ul className="list-none m-0 px-0 py-[3px]">{children}</ul>
}

function OverrideRow({
  entry,
  showScope,
  onFlip,
  onRemove,
}: {
  entry: OverrideListEntry
  showScope: boolean
  onFlip: (enabled: boolean) => void
  onRemove: () => void
}): JSX.Element {
  const scope = overrideScopeLabel(entry)
  // One filter can be saved at several scopes, so its name alone doesn't identify a row.
  const label = `${entry.name}, ${scope}`
  return (
    <li className="group flex items-center gap-2 px-3 py-[4px] hover:bg-white/[0.03]">
      {entry.learned && (
        <span className="flex text-accent" title={m.price_check_learned_tooltip()}>
          <LearnedIcon />
        </span>
      )}
      <span className="flex-1 min-w-0 truncate text-[12px]" title={entry.name}>
        {entry.name}
      </span>
      {showScope && (
        <span className="max-w-[35%] truncate text-[11px] text-text-dim" title={scope}>
          {scope}
        </span>
      )}
      {/* Dimmed like in the right-click menu: this state isn't the player's own choice. Flipping makes it so. */}
      <ToggleSwitch
        label={label}
        checked={entry.enabled}
        dimmed={entry.learned}
        title={entry.learned && m.price_check_learned_tooltip()}
        onChange={onFlip}
      />
      {/* Faint until the row is in use, or a long list is a column of crosses. */}
      <span className="flex opacity-40 group-hover:opacity-100 focus-within:opacity-100">
        <RemoveButton
          label={
            entry.learned
              ? m.settings_pc_overrides_forget({ name: label })
              : m.settings_pc_overrides_remove({ name: label })
          }
          onClick={onRemove}
        />
      </span>
    </li>
  )
}

/** Removes only what the search and filters show, so nothing goes that the player can't see. */
function RemoveShownButton({
  count,
  filtered,
  onConfirm,
}: {
  count: number
  filtered: boolean
  onConfirm: () => void
}): JSX.Element {
  const [confirming, setConfirming] = useState(false)
  const label = filtered ? m.settings_pc_overrides_remove_shown() : m.settings_pc_overrides_remove_all()
  const confirm = filtered
    ? m.settings_pc_overrides_confirm_shown({ count })
    : m.settings_pc_overrides_confirm({ count })
  return (
    <div className="flex justify-end p-2 border-t border-border">
      <Button
        size="sm"
        variant={confirming ? 'danger' : 'secondary'}
        onClick={() => {
          setConfirming(!confirming)
          if (confirming) onConfirm()
        }}
        onPointerLeave={() => setConfirming(false)}
        onBlur={() => setConfirming(false)}
      >
        {confirming ? confirm : label}
      </Button>
    </div>
  )
}
