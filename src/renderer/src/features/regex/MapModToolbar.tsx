import { m } from '@shared/paraglide/messages.js'
import { FilterChip } from '../../components/primitives/FilterChip'
import { TAB_COLORS, loadStorage, usePersistedBool, usePersistedStorage, useRegexKey } from './mapmods-helpers'
import {
  DEFAULT_MAP_MOD_GROUPING,
  parseMapModGrouping,
  serializeMapModGrouping,
  toggleMapModGrouping,
} from './map-mod-groups'

type WantMode = 'any' | 'all'

/** View preferences belong to the game, independent of the current preset and tab. */
export function useMapModView(kind: 'maps' | 'waystones' = 'maps') {
  const key = useRegexKey()
  const canGroupByDanger = kind === 'maps'
  const defaultGrouping = canGroupByDanger ? DEFAULT_MAP_MOD_GROUPING : { danger: false, affix: true }
  const groupingKey = key('map-grouping')
  const [grouping, setGrouping] = usePersistedStorage(
    groupingKey,
    () =>
      loadStorage(groupingKey, defaultGrouping, (raw) => {
        const saved = parseMapModGrouping(raw, defaultGrouping)
        // Migrate old Waystone danger groups to P/S while preserving an explicitly flat list.
        return !canGroupByDanger && saved.danger ? defaultGrouping : saved
      }),
    serializeMapModGrouping,
  )
  const [sortByReward, setSortByReward] = usePersistedBool(key('reward-sort'), false)
  return { grouping, setGrouping, sortByReward, setSortByReward, canGroupByDanger }
}

/** Shared Avoid/Want controls. Maps adds its Nightmare filter between sorting and match mode. */
export function MapModToolbar({
  grouping,
  setGrouping,
  sortByReward,
  setSortByReward,
  canGroupByDanger,
  children,
  wantMode,
  setWantMode,
}: ReturnType<typeof useMapModView> & {
  children?: React.ReactNode
  /** Undefined on Avoid, which has no Match control. */
  wantMode: WantMode | undefined
  setWantMode: (mode: WantMode) => void
}): JSX.Element {
  const label = 'text-[11px] font-semibold text-text-dim'
  return (
    <div
      className="flex flex-wrap items-center gap-x-3 gap-y-[6px] px-3 py-[6px] border-b border-border"
      style={{ background: 'var(--bg-solid)' }}
    >
      <div
        role="group"
        aria-label={m.regex_maps_group_by_aria()}
        className="flex items-center gap-[6px] whitespace-nowrap"
      >
        <span aria-hidden="true" className={label}>
          {m.regex_maps_group_label()}
        </span>
        {canGroupByDanger && (
          <FilterChip
            label={m.regex_maps_danger()}
            active={grouping.danger}
            onClick={() => setGrouping((g) => toggleMapModGrouping(g, 'danger'))}
            title={m.regex_maps_danger_title()}
          />
        )}
        <FilterChip
          label={m.regex_maps_ps()}
          active={grouping.affix}
          onClick={() => setGrouping((g) => toggleMapModGrouping(g, 'affix'))}
          title={m.regex_maps_ps_title()}
        />
      </div>
      <FilterChip
        label={m.regex_maps_sort_reward()}
        active={sortByReward}
        onClick={() => setSortByReward((v) => !v)}
        title={m.regex_maps_sort_reward_title()}
      />
      {children}
      {wantMode && (
        <div
          role="group"
          aria-label={m.regex_match_label()}
          className="ml-auto flex items-center gap-[6px] whitespace-nowrap"
        >
          <span aria-hidden="true" className={label}>
            {m.regex_match_label()}
          </span>
          <FilterChip
            label={m.regex_match_any()}
            active={wantMode === 'any'}
            onClick={() => setWantMode('any')}
            color={TAB_COLORS.want}
            title={m.regex_maps_want_any_title()}
          />
          <FilterChip
            label={m.regex_match_all()}
            active={wantMode === 'all'}
            onClick={() => setWantMode('all')}
            color={TAB_COLORS.want}
            title={m.regex_maps_want_all_title()}
          />
        </div>
      )}
    </div>
  )
}
