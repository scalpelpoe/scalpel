import { CloseSmall, FullScreen, Minus, Pin } from '@icon-park/react'
import { useEffect, useState } from 'react'
import appIcon from '../../../../resources/icon.png'
import { m } from '@shared/paraglide/messages.js'

interface ChromeProps {
  /** Static window title rendered next to the logo, inside the drag region.
   *  Use this (not `headerContent`) for plain text: headerContent sits in a
   *  no-drag wrapper, so a title there is a dead strip in the middle of the
   *  title bar - it neither drags the window nor resists text selection. */
  title?: string
  /** Optional content rendered to the right of the logo in the header (e.g.
   *  category tabs). Wrapped in no-drag so interactive children stay
   *  clickable - static text belongs in `title` instead. */
  headerContent?: React.ReactNode
  /** Optional content rendered between `headerContent` and the close button --
   *  intended for view-control affordances (size pickers, filters, etc.) that
   *  belong on the right side of the bar. Same drag behavior as headerContent. */
  headerEnd?: React.ReactNode
  /** Body content beneath the header. */
  children: React.ReactNode
  onClose: () => void
  /** Optional minimize handler. When supplied, renders a minimize button
   *  between `headerEnd` and the close button. The caller is responsible for
   *  the actual window resize. `minimized` only controls the icon (and the
   *  tooltip): true shows the restore glyph, false shows the minimize glyph.
   *  Body content is always rendered regardless. */
  onMinimize?: () => void
  minimized?: boolean
  /** When true, squares the left corners and removes the left border so the
   *  card sits flush against a left dock (e.g. the regex remote pad when
   *  mounted against PoE's stash sidebar). Existing consumers are unaffected
   *  because this prop is optional and defaults to false. */
  flushLeft?: boolean
  /** Right-edge twin of flushLeft, for cards mounted against the right side
   *  of the game window. */
  flushRight?: boolean
  /** Drop the Scalpel logo from the header, for narrow cards where the title
   *  needs the room (the regex remote pads). */
  hideLogo?: boolean
}

/** Active-icon gold - matches ACTIVE_COLOR in the cheat-sheets header. */
const PIN_ACTIVE_COLOR = '#fbbf24'

/** Self-contained pin toggle: exempts this window from the in-game Esc hide
 *  sweep. Sender-resolved over IPC, so the component needs no overlay id and
 *  consumers pass nothing. Renders nothing until the state loads (and never,
 *  in bridge-less contexts like Storybook without the stub). */
function PinToggle(): JSX.Element | null {
  const [pinned, setPinned] = useState<boolean | null>(null)
  useEffect(() => {
    let cancelled = false
    void window.api
      ?.getOverlayPinned?.()
      .then((value) => {
        if (!cancelled) setPinned(value)
      })
      // A rejected load leaves `pinned` null, so the button simply never renders.
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [])
  if (pinned === null) return null
  const toggle = (): void => {
    // Optimistic: this window is the only surface showing the state.
    const next = !pinned
    setPinned(next)
    window.api.setOverlayPinned(next)
  }
  return (
    <button
      onClick={toggle}
      title={pinned ? m.chrome_unpin() : m.chrome_pin()}
      className={`btn-ghost shrink-0 w-6 h-6 flex items-center justify-center ${pinned ? '' : 'text-text-dim hover:text-text'}`}
      style={
        {
          WebkitAppRegion: 'no-drag',
          lineHeight: 0,
          color: pinned ? PIN_ACTIVE_COLOR : undefined,
        } as React.CSSProperties
      }
    >
      <Pin size={14} theme="outline" fill="currentColor" />
    </button>
  )
}

/** Standard chrome for a secondary overlay window: rounded translucent card
 *  with a draggable header containing the Scalpel logo, an optional content
 *  slot (tabs, status text, ...), and a square close button. The whole
 *  surface is sized to 100vh so it fills the BrowserWindow.
 *
 *  Consumers compose their body inside <Chrome>...</Chrome>. Interactive
 *  elements anywhere in the chrome should set
 *  `style={{ WebkitAppRegion: 'no-drag' }}` so the title-bar drag doesn't
 *  swallow their clicks. The close button + header buttons handle this
 *  automatically. */
export function Chrome({
  title,
  headerContent,
  headerEnd,
  children,
  onClose,
  onMinimize,
  minimized,
  flushLeft,
  flushRight,
  hideLogo,
}: ChromeProps): JSX.Element {
  const noDrag = { WebkitAppRegion: 'no-drag' } as React.CSSProperties
  const drag = { WebkitAppRegion: 'drag' } as React.CSSProperties
  return (
    <div
      className={`flex flex-col h-screen bg-bg-card-translucent rounded overflow-hidden border border-border${
        flushLeft ? ' rounded-l-none border-l-0' : ''
      }${flushRight ? ' rounded-r-none border-r-0' : ''}`}
    >
      <div
        className="flex items-center justify-between gap-2 px-2 py-1 border-b border-border bg-bg-solid-translucent shrink-0 select-none"
        style={drag}
      >
        <div className="flex items-center gap-2 min-w-0">
          {!hideLogo && <img src={appIcon} alt="Scalpel" className="w-4 h-4 shrink-0" />}
          {title && <span className="text-text text-xs font-semibold truncate">{title}</span>}
          {headerContent && (
            <div className="flex gap-[6px] flex-wrap" style={noDrag}>
              {headerContent}
            </div>
          )}
        </div>
        <div className="flex items-center gap-1 shrink-0">
          {headerEnd && (
            // mr-2 only when there's a minimize button (i.e. the window
            // controls form a distinct group worth visually separating).
            // Without it, headerEnd butts directly against the close button
            // with the parent's default gap-1.
            <div className={`flex items-center gap-[4px] ${onMinimize ? 'mr-2' : ''}`} style={noDrag}>
              {headerEnd}
            </div>
          )}
          <PinToggle />
          {onMinimize && (
            <button
              onClick={onMinimize}
              title={minimized ? m.history_restore() : m.chrome_minimize()}
              className="btn-ghost text-text-dim hover:text-text shrink-0 w-6 h-6 flex items-center justify-center"
              style={{ ...noDrag, lineHeight: 0 }}
            >
              {minimized ? (
                <FullScreen size={14} theme="outline" fill="currentColor" />
              ) : (
                <Minus size={14} theme="outline" fill="currentColor" />
              )}
            </button>
          )}
          <button
            onClick={onClose}
            className="btn-ghost text-text-dim hover:text-text shrink-0 w-6 h-6 flex items-center justify-center"
            style={noDrag}
          >
            <CloseSmall size={14} theme="outline" fill="currentColor" />
          </button>
        </div>
      </div>
      {children}
    </div>
  )
}
