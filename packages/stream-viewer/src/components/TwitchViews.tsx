import { useEffect, useMemo, useRef, useState } from 'react'
import { TWITCH_AUTH_TIMEOUT_MS, TWITCH_POLL_MS } from '../config'
import type { StreamSource } from '../data/api'
import { twitchVersionSubscriber, useStream } from '../data/use-stream'
import type { TwitchContext, TwitchExt } from '../twitch'
import { CharacterHeader, UpdatedAge } from './CharacterHeader'
import { CompactGear } from './CompactGear'
import { StreamView, useNow } from './StreamView'
import { themeOf, ViewerRoot } from './ViewerRoot'
import { StreamLinks } from './StreamLinks'
import { usePlayerScale } from './use-player-scale'
import { PoweredBy, Window } from './Window'

interface TwitchViewProps {
  ext: TwitchExt | undefined
  /** Reloads the extension. Called when Twitch never sends the channel. */
  reload?: () => void
}

/** Channel id from the helper's onAuthorized, plus the player context. */
function useTwitch({ ext, reload }: TwitchViewProps): { source: StreamSource | null; context: TwitchContext } {
  const [channelId, setChannelId] = useState<string | null>(null)
  const [context, setContext] = useState<TwitchContext>({})
  useEffect(() => {
    if (!ext) return
    ext.onAuthorized((auth) => setChannelId(auth.channelId))
    ext.onContext((ctx) => setContext((prev) => ({ ...prev, ...ctx })))
  }, [ext])
  // The helper introduces itself to Twitch once per page load. When Twitch misses that (switching
  // channels without a page refresh), only a reload makes it try again.
  useEffect(() => {
    if (channelId || !reload) return
    const timer = setTimeout(reload, TWITCH_AUTH_TIMEOUT_MS)
    return () => clearTimeout(timer)
  }, [channelId, reload])
  return { source: channelId ? { kind: 'twitch', channelId } : null, context }
}

function useTwitchStream(props: TwitchViewProps) {
  const { ext } = props
  const { source, context } = useTwitch(props)
  const subscribe = useMemo(() => (ext ? twitchVersionSubscriber(ext) : undefined), [ext])
  const state = useStream(source, { pollMs: TWITCH_POLL_MS, subscribe })
  return { state, context }
}

/** As long as the drawer's slide in styles.css; its contents go once it has left the screen. */
const SLIDE_MS = 280

/** Video overlay: a drawer on the player's left edge, where the PoE1 Armoury's sits. Its "GEAR"
 *  tab is fixed to the panel's right side and slides out with it. The tab fades while the player
 *  controls are hidden so it never sits on the game. */
export function OverlayView({
  initiallyOpen = false,
  ...twitch
}: TwitchViewProps & {
  /** Start with the panel open (stories and screenshots). */
  initiallyOpen?: boolean
}): JSX.Element {
  const { state, context } = useTwitchStream(twitch)
  const [open, setOpen] = useState(initiallyOpen)
  // The panel only exists while some of it is on screen, so a closed drawer loads no item art.
  const [mounted, setMounted] = useState(initiallyOpen)
  useEffect(() => {
    if (open) return
    const timer = setTimeout(() => setMounted(false), SLIDE_MS)
    return () => clearTimeout(timer)
  }, [open])
  const toggle = (): void => {
    setMounted(true)
    setOpen(!open)
  }
  const drawer = useRef<HTMLDivElement>(null)
  const scale = usePlayerScale(drawer)
  const controlsVisible = context.arePlayerControlsVisible !== false
  return (
    <ViewerRoot className="ssv-overlay" theme={themeOf(state)} scale={scale}>
      <div ref={drawer} className="ssv-overlay-panel" data-open={open || undefined}>
        <button
          type="button"
          className={`ssv-edge-tab${!controlsVisible && !open ? ' ssv-dim' : ''}`}
          aria-expanded={open}
          onClick={toggle}
        >
          GEAR
        </button>
        {mounted && <StreamView state={state} placement="side" />}
      </div>
    </ViewerRoot>
  )
}

/** Mobile view: the panel fills the chat area; tapping an item opens its card below. */
export function MobileView(props: TwitchViewProps): JSX.Element {
  const { state } = useTwitchStream(props)
  return (
    <ViewerRoot theme={themeOf(state)} style={{ padding: 6 }}>
      <StreamView state={state} placement="below" />
    </ViewerRoot>
  )
}

/** Panel under the player (318px wide, stays up while offline): a compact list. */
export function PanelView(props: TwitchViewProps): JSX.Element {
  const { state } = useTwitchStream(props)
  const now = useNow()
  if (state.status !== 'ready' || state.head.state === 'hidden') {
    return (
      <ViewerRoot style={{ padding: 6 }}>
        <StreamView state={state} placement="below" />
      </ViewerRoot>
    )
  }
  const { snapshot } = state
  return (
    <ViewerRoot theme={snapshot.theme} style={{ padding: 6 }}>
      <div className="ssv-panel">
        <Window
          title="Scalpel Stream"
          headerEnd={<UpdatedAge snapshot={snapshot} now={now} />}
          footer={
            <>
              <StreamLinks links={snapshot.links} />
              <PoweredBy />
            </>
          }
        >
          <CharacterHeader snapshot={snapshot} />
          <div className="ssv-panel-body">
            <CompactGear snapshot={snapshot} />
          </div>
        </Window>
      </div>
    </ViewerRoot>
  )
}
