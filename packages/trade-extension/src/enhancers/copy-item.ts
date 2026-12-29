import type { Enhancer } from '../content/enhancers'
import { t } from '../messages'

const ATTR = 'data-st-copy'
const FEEDBACK_MS = 2000

export interface CopyItemDeps {
  /** The listing's item as the site sent it; undefined when the site has a copy text of its own. */
  getItem(id: string): object | undefined
  /** The item's in-game copy text, or null when there is none. */
  copyText(item: object): Promise<unknown>
  writeClipboard(text: string): Promise<void>
}

/** What the copy text can be made for: normal, magic, rare and unique items, without waystones and relics. */
const isGear = ({ frameType, baseType }: { frameType?: unknown; baseType?: unknown }): boolean =>
  typeof frameType === 'number' && frameType <= 3 && !/^Waystone\b| Relic$/.test(String(baseType))

/**
 * The site's Copy Item button on PoE2 listings. The site hides its own there: its API sends no copy text for PoE2.
 * Ours is a copy of that button, so it gets the site's look and place. Vue never touches it.
 */
export function createCopyItem(deps: CopyItemDeps): Enhancer {
  const cleanup = (row: HTMLElement) => {
    for (const el of row.querySelectorAll(`[${ATTR}]`)) el.remove()
  }
  return {
    name: 'copyItem',
    apply(row, listing, ctx) {
      cleanup(row)
      // Kept here: a new search drops the old listings' items, and this row may still show one.
      const item = deps.getItem(listing.id)
      if (ctx.location.game !== 'poe2' || !item || !isGear(item)) return
      const own = row.querySelector<HTMLElement>(ctx.selectors.copyButton)
      if (!own?.classList.contains('hidden')) return
      const button = own.cloneNode() as HTMLElement
      button.classList.remove('hidden')
      button.style.removeProperty('display')
      button.setAttribute(ATTR, '')
      const title = button.title

      let timer: ReturnType<typeof setTimeout> | undefined
      const say = (state: 'done' | 'failed') => {
        clearTimeout(timer)
        const done = state === 'done'
        // The mark takes the place of the site's icon, which is a background image.
        button.textContent = done ? '✓' : '✕'
        button.style.cssText = `background:none;font-size:18px;color:${done ? '#c8a96e' : '#ef5350'}`
        button.title = t(done ? 'copy_item_done' : 'copy_item_failed')
        timer = setTimeout(() => {
          button.textContent = ''
          button.style.cssText = ''
          button.title = title
        }, FEEDBACK_MS)
      }
      button.addEventListener('click', (ev) => {
        ev.preventDefault()
        ev.stopPropagation()
        void deps
          .copyText(item)
          .then((text) => {
            if (typeof text !== 'string' || !text) throw new Error('no copy text')
            return deps.writeClipboard(text)
          })
          .then(
            () => say('done'),
            () => say('failed'),
          )
      })
      own.after(button)
    },
    cleanup,
  }
}
