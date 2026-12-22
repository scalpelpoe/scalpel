import { Folder } from '@icon-park/react'
import { IP } from '@renderer/shared/icon-config'
import { CLASS_COLORS, folderIconUrl, GLYPH_ICONS, isItemIcon } from '../folder-icons'

/** A folder's icon: BT art, a class-colored glyph for the PoE2 1.0 ascendancies, or a plain folder. */
export function FolderIcon({ icon, size = 22 }: { icon: string | null; size?: number }): JSX.Element {
  // Own keys only: a stored icon of "constructor" must not find Object.prototype's.
  const glyph = icon && Object.hasOwn(GLYPH_ICONS, icon) ? GLYPH_ICONS[icon] : undefined
  if (glyph) {
    return (
      <span
        aria-hidden
        className="inline-flex items-center justify-center rounded-[6px] font-semibold text-white/90 shrink-0"
        style={{
          width: size,
          height: size,
          fontSize: Math.round(size * 0.38),
          background: (Object.hasOwn(CLASS_COLORS, glyph.cls) && CLASS_COLORS[glyph.cls]) || '#555',
          boxShadow: 'inset 0 0 0 1px rgba(255,255,255,0.15)',
        }}
      >
        {glyph.initials}
      </span>
    )
  }
  const url = folderIconUrl(icon)
  if (url && icon) {
    return (
      <img
        src={url}
        alt=""
        draggable={false}
        className={`shrink-0 ${isItemIcon(icon) ? 'object-contain' : 'object-cover rounded-[6px]'}`}
        style={{ width: size, height: size }}
      />
    )
  }
  return (
    <span
      aria-hidden
      className="inline-flex items-center justify-center shrink-0 text-text-dim"
      style={{ width: size, height: size }}
    >
      <Folder {...IP} size={Math.round(size * 0.75)} />
    </span>
  )
}
