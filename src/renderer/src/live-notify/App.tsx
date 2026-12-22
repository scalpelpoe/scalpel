import { useEffect, useLayoutEffect, useReducer, useRef } from 'react'
import { m } from '@shared/paraglide/messages.js'
import { playChime } from '../features/live-hits/chime'
import { LiveHitCard } from '../features/live-hits/LiveHitCard'
import { changeQueue, EMPTY_QUEUE, moreCount, nextExpiry, places, type QueueChange } from './card-queue'

/** How often to ask main if the pointer is really still here. */
const POINTER_CHECK_MS = 1000
/** A click can move the pointer this far, in px, without dragging the window. */
const DRAG_FROM_PX = 4

/** Reads the settings now, so a change counts from the next card on. */
async function chime(): Promise<void> {
  const s = await window.api.getSettings()
  if (s.liveNotifySound) playChime(s.liveNotifyVolume)
}

/** The in-game cards for new live-search results. Main shows the window only while there is a card. */
export function App(): JSX.Element | null {
  const [queue, dispatch] = useReducer(changeQueue, EMPTY_QUEUE)
  const rootRef = useRef<HTMLDivElement>(null)
  const stackRef = useRef<HTMLDivElement>(null)
  /** The user went to the browser or the login window. Handing the keyboard to the game now could
   *  put the game in front of it. */
  const goneElsewhere = useRef(false)
  const press = useRef<{ x: number; y: number; dragging: boolean } | null>(null)
  const change = (c: QueueChange): void => dispatch({ ...c, now: performance.now() })

  const handFocus = (): void => {
    goneElsewhere.current = false
    window.api.liveNotifyHandFocus()
  }

  const onPressMove = (e: React.PointerEvent): void => {
    const p = press.current
    if (!p) return
    // The release can go missing, when another window takes the pointer.
    if (!(e.buttons & 1)) return endPress()
    if (!p.dragging) {
      if (Math.hypot(e.screenX - p.x, e.screenY - p.y) < DRAG_FROM_PX) return
      p.dragging = true
      // So the window keeps up with a fast pointer, and the page sees the release.
      e.currentTarget.setPointerCapture?.(e.pointerId)
      window.api.liveNotifyDrag('start')
    }
    window.api.liveNotifyDrag('move')
  }

  const endPress = (): void => {
    if (press.current?.dragging) window.api.liveNotifyDrag('end')
    press.current = null
  }

  const pointerLeft = (): void => {
    change({ type: 'leave' })
    // A click gives this window the keyboard, so hand it back once the pointer is done here.
    if (!goneElsewhere.current) window.api.liveNotifyHandFocus()
  }

  useEffect(() => {
    const unsubscribe = [
      window.api.onLiveCards((event) => {
        change({ type: 'cards', event })
        void chime().catch(() => {})
      }),
      window.api.onLiveHitsState((state) => change({ type: 'state', state })),
      window.api.onLiveNotifyGameLeft(() => change({ type: 'leave' })),
    ]
    window.api.liveNotifyReady()

    // A hidden window's timers can sleep. Catch up before the user sees old cards.
    const catchUp = (): void => change({ type: 'tick' })
    document.addEventListener('mouseleave', pointerLeft)
    document.addEventListener('visibilitychange', catchUp)
    return () => {
      for (const off of unsubscribe) off()
      document.removeEventListener('mouseleave', pointerLeft)
      document.removeEventListener('visibilitychange', catchUp)
    }
  }, [])

  useEffect(() => {
    const at = nextExpiry(queue)
    if (at === null) return
    const timer = setTimeout(() => change({ type: 'tick' }), Math.max(0, at - performance.now()))
    return () => clearTimeout(timer)
  }, [queue])

  const list = places(queue)
  const hasCards = list.length > 0
  const frozen = queue.frozen !== null

  // The page can miss the pointer leaving, when the window hides under it for one. The list must not stay frozen.
  useEffect(() => {
    if (!frozen) return
    let current = true
    const timer = setInterval(async () => {
      const inside = await window.api.liveNotifyPointerInside().catch(() => false)
      if (current && !inside) pointerLeft()
    }, POINTER_CHECK_MS)
    return () => {
      current = false
      clearInterval(timer)
    }
  }, [frozen])

  // A layout effect, so the window has its height before the effect below shows it.
  useLayoutEffect(() => {
    const el = rootRef.current
    if (!hasCards || !el) return
    const report = (): void => {
      if (el.offsetHeight > 0) window.api.liveNotifySetContentHeight(el.offsetHeight)
    }
    report()
    const observer = new ResizeObserver(report)
    observer.observe(el)
    return () => observer.disconnect()
  }, [hasCards])

  useEffect(() => {
    window.api.liveNotifySetVisible(hasCards)
  }, [hasCards])

  if (!hasCards) return null
  const more = moreCount(queue)

  return (
    <div ref={rootRef} className="flex flex-col gap-1">
      <div
        ref={stackRef}
        data-live-stack
        className="flex flex-col gap-1 select-none cursor-grab"
        onPointerDown={(e) => {
          if (e.button !== 0 || (e.target as Element).closest('button')) return
          press.current = { x: e.screenX, y: e.screenY, dragging: false }
        }}
        onPointerMove={onPressMove}
        onPointerUp={endPress}
        onPointerCancel={endPress}
        onMouseEnter={() => {
          goneElsewhere.current = false
          change({ type: 'enter' })
        }}
        // After an alt-tab the pointer can still be here, without entering again.
        onMouseMove={() => {
          if (!frozen) change({ type: 'enter' })
        }}
        onMouseLeave={() => change({ type: 'leave' })}
      >
        {list.map((place, i) => {
          if ('gap' in place) return <div key={place.key} style={{ height: place.gap }} />
          const { key, hit } = place
          return (
            <div
              key={key}
              data-live-card
              onMouseEnter={() => change({ type: 'hover', key })}
              // Like the list: the pointer can be here without having entered.
              onMouseMove={() => {
                if (queue.hovered !== key) change({ type: 'hover', key })
              }}
              onMouseLeave={() => change({ type: 'hover', key: null })}
            >
              <LiveHitCard
                hit={hit}
                onAct={(status) => {
                  const running = status?.status === 'pending'
                  change({ type: 'action', key, action: running ? 'running' : status ? 'done' : 'none' })
                  if (running && !hit.loggedIn) goneElsewhere.current = true
                  // The action started, or the login window closed. An outcome needs nothing: it can come much later.
                  else if (running || !status) handFocus()
                }}
                onOpen={async () => {
                  goneElsewhere.current = true
                  const opened = await window.api.liveHitOpen(hit.key).catch(() => false)
                  if (!opened) handFocus()
                  return opened
                }}
                onDismiss={() => {
                  const height = stackRef.current?.children[i]?.getBoundingClientRect().height ?? 0
                  change({ type: 'dismiss', key, height })
                  handFocus()
                }}
              />
            </div>
          )
        })}
      </div>
      {/* Below the cards, so it moves none of them when it comes and goes. */}
      {more > 0 && (
        <div className="self-end px-2 py-[2px] rounded bg-bg text-[11px] text-text-dim select-none">
          {m.live_hit_more({ count: more })}
        </div>
      )}
    </div>
  )
}
