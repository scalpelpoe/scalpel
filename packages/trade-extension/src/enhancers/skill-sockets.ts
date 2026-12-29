import type { EnhancerContext } from '../content/enhancers'
import type { Listing } from '../listings/types'
import { t } from '../messages'
import { createDecoHost, removeHosts } from './row-ui'

const ATTR = 'data-st-skill-sockets'

/** Puts each granted skill's support sockets at the end of its line. The site only shows them on hover. */
export function addSkillSockets(row: HTMLElement, listing: Listing, ctx: EnhancerContext): void {
  removeHosts(row, ATTR)
  const counts = listing.item.skillSockets
  if (!counts?.some((n) => n > 0)) return
  const lines = row.querySelectorAll<HTMLElement>(ctx.selectors.skillLine)
  if (lines.length !== counts.length) return
  counts.forEach((count, i) => {
    if (count === 0) return
    const { host, root } = createDecoHost(row, ATTR)
    const group = row.ownerDocument.createElement('span')
    group.className = 'st-gem-sockets'
    group.setAttribute('role', 'img')
    // No title: the site's own skill popup already opens on this line.
    group.setAttribute('aria-label', t('skill_sockets_label', { count }))
    for (let n = 0; n < count; n++) group.append(row.ownerDocument.createElement('i'))
    root.append(group)
    lines[i].append(host)
  })
}

export function removeSkillSockets(row: Element): void {
  removeHosts(row, ATTR)
}
