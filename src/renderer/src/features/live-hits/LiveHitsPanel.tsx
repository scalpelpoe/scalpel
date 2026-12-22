import { Remind } from '@icon-park/react'
import type { LiveHit, LiveHitsState } from '@shared/contracts/trade-link'
import { m } from '@shared/paraglide/messages.js'
import { useEffect, useState } from 'react'
import { Notice } from '../../overlay/Notice'
import { IP } from '../../shared/icon-config'
import { useOverlayOnScreen } from '../../shared/use-overlay-on-screen'
import { LiveHitCard } from './LiveHitCard'

const NO_HITS: LiveHitsState = { hits: [], unseen: 0 }

/** The live-search hits of this session, kept current while mounted. */
export function useLiveHitsState(): LiveHitsState {
  const [state, setState] = useState<LiveHitsState | null>(null)
  useEffect(() => {
    let live = true
    const unsubscribe = window.api.onLiveHitsState((s) => setState(s))
    // A change pushed while this was in flight is newer, so it wins.
    void window.api.liveHitsGetState().then((s) => live && setState((prev) => prev ?? s))
    return () => {
      live = false
      unsubscribe()
    }
  }, [])
  return state ?? NO_HITS
}

/** The overlay's Live search hits view: the last hits, newest first, as the notifications show them. */
export function LiveHitsPanel({
  state,
  notify = true,
}: {
  /** From the overlay's one `useLiveHitsState`. */
  state: LiveHitsState
  /** The live search notifications are on. While they are off nothing new comes in. */
  notify?: boolean
}): JSX.Element {
  const onScreen = useOverlayOnScreen()
  /** The list as it was when the pointer came over it, null while the pointer is elsewhere.
   *  Until the pointer leaves, new hits wait: a click must hit the item the user aimed at. */
  const [held, setHeld] = useState<LiveHit[] | null>(null)

  // A hit that waits for the pointer to leave isn't drawn yet.
  const waiting = held !== null
  useEffect(() => {
    if (onScreen && !waiting && state.unseen > 0) window.api.liveHitsMarkSeen()
  }, [onScreen, waiting, state.unseen])

  const [newest] = state.hits
  const empty = !newest

  // The pointer leaves a list that is gone or hidden without an event.
  useEffect(() => {
    if (empty || !onScreen) setHeld(null)
  }, [empty, onScreen])
  useEffect(() => window.api.onOverlayPointerLeft(() => setHeld(null)), [])

  if (!newest) {
    return (
      <Notice
        icon={<Remind size={32} {...IP} />}
        title={m.live_hits_title()}
        body={notify ? m.live_hits_empty() : m.live_hits_off()}
      />
    )
  }

  // The login is the same for every hit, and a held one may have left the list.
  const hits = held?.map((hit) => ({ ...hit, loggedIn: newest.loggedIn })) ?? state.hits
  const hold = (): void => setHeld((prev) => prev ?? state.hits)

  return (
    <ul
      className="flex-1 min-h-0 overflow-y-auto m-0 p-3 list-none grid grid-cols-2 content-start gap-1.5"
      onMouseEnter={hold}
      // After an alt-tab the pointer can still be here, without entering again.
      onMouseMove={hold}
      onMouseLeave={() => setHeld(null)}
    >
      {hits.map((hit) => (
        // The card has the panel's own background, so here it needs an edge.
        <li key={hit.key} className="min-w-0 rounded border border-border">
          <LiveHitCard hit={hit} onAct={() => {}} onOpen={() => window.api.liveHitOpen(hit.key)} />
        </li>
      ))}
    </ul>
  )
}
