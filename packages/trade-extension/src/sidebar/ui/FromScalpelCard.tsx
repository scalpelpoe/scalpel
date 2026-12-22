import { RemoveButton } from '@renderer/components/RemoveButton'
import { InfoChip } from '@renderer/shared/InfoChip'
import { MOD_COLORS } from '@renderer/shared/trade-results/mod-colors'
import type { HandoffFilter } from '@shared/trade-link/protocol'
import { RARITY_COLORS } from '@shared/rarity-colors'
import { useStore } from 'zustand'
import { t } from '../../messages'
import { useEnv } from '../env'
import { SearchIcon } from './SearchIcon'

function range({ min, max }: HandoffFilter): string | null {
  if (min !== null && max !== null) return t('from_scalpel_range', { min, max })
  if (min !== null) return t('from_scalpel_min', { min })
  if (max !== null) return t('from_scalpel_max', { max })
  return null
}

/** The item Scalpel just price checked, with the filters its search ran with. Every string is text from the link. */
export function FromScalpelCard(): JSX.Element | null {
  const env = useEnv()
  const handoff = useStore(env.fromScalpel, (s) => s.handoff)
  if (!handoff) return null
  const { game, slug, name, baseType, rarity, filters } = handoff
  const title = name || baseType
  // A magic or normal item's name is often its base type: say it once.
  const sub = name && name !== baseType ? baseType : ''
  const color = Object.hasOwn(RARITY_COLORS, rarity) ? RARITY_COLORS[rarity] : undefined
  return (
    <section
      aria-labelledby="st-from-scalpel"
      className="setting-box flex-col items-stretch gap-1.5 !cursor-default mb-[8px]"
    >
      <div className="flex items-center gap-2">
        <div id="st-from-scalpel" className="flex-1 min-w-0 settings-section-title">
          {t('from_scalpel_title')}
        </div>
        <RemoveButton label={t('from_scalpel_dismiss')} onClick={() => env.fromScalpel.getState().dismiss()} />
      </div>
      <div className="flex items-center gap-2">
        <SearchIcon search={{ game, title: `${name} ${baseType}`.trim(), slug, query: null }} size={32} />
        <div className="flex-1 min-w-0">
          <div className="truncate text-xs font-semibold text-text" style={{ color }} title={title}>
            {title}
          </div>
          {sub && (
            <div className="truncate text-[10px] text-text-dim" title={sub}>
              {sub}
            </div>
          )}
        </div>
      </div>
      {filters.length > 0 && (
        <ul className="flex flex-col gap-0.5">
          {filters.map((f, i) => {
            const r = range(f)
            return (
              // eslint-disable-next-line react/no-array-index-key
              <li key={i} className="flex items-center gap-1.5 text-[10px]">
                <span className="flex-1 min-w-0 truncate" style={{ color: MOD_COLORS.explicit }} title={f.text}>
                  {f.text}
                </span>
                {r && <span className="shrink-0 text-text-dim">{r}</span>}
                {f.learned && (
                  <InfoChip size="sm" color="var(--accent)">
                    {t('from_scalpel_learned')}
                  </InfoChip>
                )}
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}
