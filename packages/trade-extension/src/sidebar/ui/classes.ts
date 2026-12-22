/** Scalpel's small text button (settings tabs, profile manager): a plain <button> takes the rest of its
 *  look from styles.css; add `primary` for the gold one. */
export const SMALL_BTN = 'text-[11px] px-3 py-1.5 whitespace-nowrap disabled:opacity-40 disabled:cursor-default'

/** The same button with a leading icon. */
export const SMALL_ICON_BTN = `${SMALL_BTN} inline-flex items-center gap-1.5`

/** Borderless square icon button (secondary-overlay Chrome header). */
export const GHOST_ICON_BTN =
  'btn-ghost text-text-dim hover:text-text shrink-0 w-6 h-6 p-0 flex items-center justify-center'

/** Text field of the profile manager and settings forms. */
export const FIELD = 'w-full text-[12px] bg-black/30 rounded px-2 py-[7px] border-none text-text'

/** A link that looks like Scalpel's buttons. styles.css only styles a real <button>, and these stay links so a
 *  middle click or Ctrl+click still opens a new tab. */
const LINK_BTN =
  'inline-flex items-center justify-center font-semibold text-[11px] leading-tight whitespace-nowrap transition-colors duration-100'
export const LINK_BTN_PRIMARY = `${LINK_BTN} rounded-[var(--radius)] bg-accent text-bg-solid hover:bg-[var(--accent-hover)]`
export const LINK_BTN_PLAIN = `${LINK_BTN} rounded-[3px] bg-white/[0.08] text-text hover:bg-bg-hover`
