import { externalLinkUrl } from '@shared/external-link'
import type { Listing } from '../listings/types'
import { t } from '../messages'
import type { Game } from './location'

export interface ExternalLink {
  target: 'wiki' | 'poedb'
  label: string
  title: string
  url: string
}

/** Build Wiki and PoEDB links for a trade listing item. */
export function listingExternalLinks(item: Listing['item'], game: Game): ExternalLink[] {
  const baseType = item.baseType || item.typeLine
  const name = item.name || baseType
  if (!name && !baseType) return []

  const poeVersion: 1 | 2 = game === 'poe2' ? 2 : 1
  const lookup = { name, baseType, rarity: item.rarity ?? '' }

  return [
    {
      target: 'wiki',
      label: t('ext_link_wiki'),
      title: t('ext_link_title_wiki'),
      url: externalLinkUrl('wiki', lookup, poeVersion),
    },
    {
      target: 'poedb',
      label: t('ext_link_poedb'),
      title: t('ext_link_title_poedb'),
      url: externalLinkUrl('poedb', lookup, poeVersion),
    },
  ]
}
