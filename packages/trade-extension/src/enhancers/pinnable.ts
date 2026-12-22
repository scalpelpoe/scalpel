import type { Enhancer } from '../content/enhancers'
import { t } from '../messages'
import { PINS_CAP, type PinsState } from '../pins/store'
import type { PersistedStore } from '../storage/persist'
import { createButton, createDecoHost, removeHosts } from './row-ui'

const ATTR = 'data-st-pin'

interface Entry {
  host: HTMLElement
  button: HTMLButtonElement
  id: string
}

/** One pin button per row, inside the site's details buttons. State follows the shared pins store. */
export function createPinnable(pins: PersistedStore<PinsState>): Enhancer {
  const entries = new Set<Entry>()
  let pinned = new Set(pins.getState().pins.map((p) => p.listingId))

  const paint = (e: Entry) => {
    const s = pins.getState()
    const on = pinned.has(e.id)
    const writable = s.ready && !s.readOnly
    e.button.textContent = on ? t('pin_button_pinned') : t('pin_button')
    e.button.setAttribute('aria-pressed', String(on))
    e.button.disabled = !writable
    e.button.title = !s.ready
      ? t('pin_not_ready')
      : s.readOnly
        ? t('pin_read_only')
        : on
          ? t('pin_title_unpin')
          : pinned.size >= PINS_CAP
            ? t('pin_title_pin_full', { cap: PINS_CAP })
            : t('pin_title_pin')
  }

  pins.subscribe((s, prev) => {
    if (s.pins !== prev.pins) pinned = new Set(s.pins.map((p) => p.listingId))
    for (const e of entries) {
      if (e.host.isConnected) paint(e)
      else entries.delete(e)
    }
  })

  return {
    name: 'pinnable',
    apply(row, listing, ctx) {
      for (const e of [...entries]) if (row.contains(e.host)) entries.delete(e)
      removeHosts(row, ATTR)
      const anchor = row.querySelector<HTMLElement>(ctx.selectors.detailsButtons)
      if (!anchor) return
      const { host, root } = createDecoHost(row, ATTR)
      const button = createButton(row.ownerDocument, '', '')
      const entry: Entry = { host, button, id: listing.id }
      button.addEventListener('click', (ev) => {
        ev.stopPropagation()
        try {
          const s = pins.getState()
          if (pinned.has(entry.id)) s.unpin(entry.id)
          else
            s.pin({
              listingId: entry.id,
              game: ctx.location.game,
              listing,
              pinnedAt: new Date().toISOString(),
              searchSlug: ctx.location.slug,
              league: ctx.location.league,
            })
        } catch {
          // not ready or read-only: the button is already disabled with the reason
        }
        paint(entry)
      })
      paint(entry)
      root.append(button)
      entries.add(entry)
      anchor.append(host)
    },
    cleanup(row) {
      for (const e of [...entries]) if (row.contains(e.host)) entries.delete(e)
      removeHosts(row, ATTR)
    },
  }
}
