import { Label } from '@renderer/components/primitives/Label'
import { t } from '../../messages'
import type { Game } from '../../site/location'
import { iconsFor } from '../folder-icons'
import { FolderIcon } from '../ui/FolderIcon'

const label = (key: string) =>
  key
    .replace(/^poe2-/, '')
    .split('-')
    .map((w) => (w === 'of' ? w : w[0].toUpperCase() + w.slice(1)))
    .join(' ')

function Swatch({ icon, selected, onPick }: { icon: string | null; selected: boolean; onPick: () => void }) {
  const name = icon ? label(icon) : t('editor_icon_none')
  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      aria-label={name}
      title={name}
      onClick={onPick}
      className={`p-0 w-[30px] h-[30px] inline-flex items-center justify-center ${selected ? '!bg-accent-dim' : ''}`}
    >
      <FolderIcon icon={icon} size={22} />
    </button>
  )
}

/** Icon grid for a folder: the game's currency/item icons, then ascendancies grouped by class. */
export function IconPicker({
  game,
  value,
  onChange,
}: {
  game: Game
  value: string | null
  onChange: (icon: string | null) => void
}): JSX.Element {
  const { items, ascendancies } = iconsFor(game)
  return (
    <div role="radiogroup" aria-label={t('editor_icon_label')} className="flex flex-col gap-[8px]">
      <div>
        <Label>{t('editor_icons_items')}</Label>
        <div className="flex flex-wrap gap-[4px]">
          <Swatch icon={null} selected={value === null} onPick={() => onChange(null)} />
          {items.map((k) => (
            <Swatch key={k} icon={k} selected={value === k} onPick={() => onChange(k)} />
          ))}
        </div>
      </div>
      <div>
        <Label>{t('editor_icons_classes')}</Label>
        <div className="grid grid-cols-2 gap-x-[8px] gap-y-[4px]">
          {ascendancies.map((g) => (
            <div key={g.cls} className="flex flex-wrap gap-[4px]" title={g.cls}>
              {g.icons.map((k) => (
                <Swatch key={k} icon={k} selected={value === k} onPick={() => onChange(k)} />
              ))}
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
