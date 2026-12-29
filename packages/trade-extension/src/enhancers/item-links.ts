import { externalLinkUrl } from '@shared/external-link'
import { splitRuneTier } from '@shared/poe-item'
import type { Enhancer } from '../content/enhancers'
import type { Listing } from '../listings/types'
import { t } from '../messages'
import type { Game } from '../site/location'
import { addActions, removeActions } from './row-ui'

const ATTR = 'data-st-links'

/** The name the wiki and PoEDB have a page for: a unique's own, a transfigured gem's own, else the base. */
export function pageName({ name, typeLine, baseType, rarity }: Listing['item']): string {
  if (rarity === 'Unique' && name) return name
  const base = baseType || typeLine
  // "Blade Vortex of the Scythe" has its own page. A magic item's suffix looks the same, but has none.
  if (rarity !== 'Magic' && typeLine.startsWith(`${base} of `)) return typeLine
  return splitRuneTier(base).bare
}

export function itemLinks(item: Listing['item'], game: Game): { wiki: string; poedb: string } | null {
  const name = pageName(item)
  if (!name) return null
  const ref = { name, baseType: name, rarity: item.rarity ?? '' }
  const version = game === 'poe1' ? 1 : 2
  return { wiki: externalLinkUrl('wiki', ref, version), poedb: externalLinkUrl('poedb', ref, version) }
}

/** Links from a listing to its item's wiki and PoEDB pages, beside the Pin button. */
export function createItemLinks(): Enhancer {
  const cleanup = (row: HTMLElement) => removeActions(row, ATTR)
  return {
    name: 'itemLinks',
    apply(row, listing, ctx) {
      cleanup(row)
      const { game } = ctx.location
      const links = itemLinks(listing.item, game)
      if (!links) return
      const button = (url: string, text: string, title: string) => {
        const a = row.ownerDocument.createElement('a')
        a.className = 'st-btn'
        a.href = url
        a.target = '_blank'
        a.rel = 'noopener noreferrer'
        a.textContent = text
        a.title = title
        return a
      }
      const item = pageName(listing.item)
      const db = game === 'poe1' ? 'link_poedb' : 'link_poe2db'
      addActions(row, ctx, ATTR, [
        button(links.wiki, t('link_wiki'), t('link_wiki_title', { item })),
        button(links.poedb, t(db), t(`${db}_title`, { item })),
      ])
    },
    cleanup,
  }
}
