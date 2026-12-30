import type { Enhancer, EnhancerContext } from '../content/enhancers'
import { featureHealth } from '../content/health'
import type { SearchBar } from '../content/search-bar'
import { askForm } from '../content/search-form'
import { createShadowHost } from '../content/shadow'
import { rollsOf } from '../listings/search-value'
import type { Listing } from '../listings/types'
import { t } from '../messages'
import { lineStatId, normalizeModText } from './highlight-stats'
import { removeHosts } from './row-ui'

const NAME = 'addMods'
const ATTR = 'data-st-add-mod'

const SVG = 'http://www.w3.org/2000/svg'
const SIGN = { add: 'M4 0v8M0 4h8', remove: 'M0 4h8' }

/** A drawn sign: the one of a font is not in the middle of its line. */
function createSign(doc: Document, kind: keyof typeof SIGN): SVGElement {
  const svg = doc.createElementNS(SVG, 'svg')
  svg.setAttribute('viewBox', '0 0 8 8')
  svg.setAttribute('aria-hidden', 'true')
  const sign = doc.createElementNS(SVG, 'path')
  sign.setAttribute('d', SIGN[kind])
  svg.append(sign)
  return svg
}

export type AddModsDeps = Pick<SearchBar, 'changed' | 'check'>

interface Row {
  listing: Listing
  ctx: EnhancerContext
}

/**
 * A + on the mod under the pointer, or a - when the search has it. They change the site's search form
 * (page/search-form.ts) and never search. The site's gold line already shows what the search has, so nothing is there
 * without the pointer.
 */
export function createAddMods({ changed, check }: AddModsDeps): Enhancer {
  const stops = new WeakMap<HTMLElement, () => void>()
  /** The line with the button. */
  let hovered: HTMLElement | null = null
  /** The one of a row that is cleaned up: the site's new address makes every row anew, under a pointer that didn't move. */
  let last: HTMLElement | null = null

  const unhover = () => {
    if (hovered) removeHosts(hovered, ATTR)
    hovered = null
  }

  /** The mod of the line, for its number. Several mods can have one stat, so the text decides. */
  const modOf = (line: Element, statId: string, { listing, ctx }: Row) => {
    const text = line.querySelector(`[${ctx.selectors.modStatAttr}]`)?.textContent ?? ''
    const mods = listing.item.mods.filter((mod) => mod.statIds.includes(statId))
    // The site may break a line where the text has a newline or a space.
    const plain = (s: string) => normalizeModText(s).replaceAll(' ', '')
    const mod = mods.find((m) => plain(m.text) === plain(text))
    return { text, rolls: mod ? rollsOf(mod) : [] }
  }

  const click = (line: HTMLElement, statId: string, kind: 'add' | 'remove', row: Row) => {
    const answer = askForm(
      line.ownerDocument,
      kind === 'remove' ? { kind, statId } : { kind, statId, ...modOf(line, statId, row) },
    )
    if (answer?.on.includes(statId) !== (kind === 'add')) {
      featureHealth.getState().report(NAME, "the site's search form didn't take the change")
      return
    }
    featureHealth.getState().clear(NAME)
    changed(statId, kind === 'add' ? 'added' : 'removed')
    unhover()
    hover(line, row)
  }

  const addButton = (line: HTMLElement, statId: string, kind: 'add' | 'remove', row: Row) => {
    const doc = line.ownerDocument
    // Not a div: the site moves the text of a mercenary's mod when a div follows it.
    const { host, root } = createShadowHost(doc, undefined, 'add-mods', 'span')
    host.setAttribute(ATTR, kind)
    const button = doc.createElement('button')
    button.type = 'button'
    button.className = 'st-mod'
    const pill = doc.createElement('span')
    pill.className = 'st-pill'
    const label = doc.createElement('span')
    label.textContent = t(kind === 'add' ? 'add_mod_add_label' : 'add_mod_remove_label')
    pill.append(createSign(doc, kind), label)
    button.append(pill)
    button.title = t(kind === 'add' ? 'add_mod_add' : 'add_mod_remove')
    button.setAttribute('aria-label', button.title)
    root.append(button)
    // The site sorts by a mod that is clicked. The mousedown would also drop a selection.
    host.addEventListener('mousedown', (event) => {
      event.preventDefault()
      event.stopPropagation()
    })
    host.addEventListener('click', (event) => {
      event.preventDefault()
      event.stopPropagation()
    })
    button.addEventListener('click', () => click(line, statId, kind, row))
    line.querySelector(`[${row.ctx.selectors.modStatAttr}]`)?.after(host)
  }

  const hover = (line: HTMLElement, row: Row) => {
    if (line === hovered) return
    unhover()
    hovered = line
    const statId = lineStatId(line, row.ctx.selectors.modStatAttr)
    const form = statId ? askForm(line.ownerDocument, { kind: 'state', statId }) : null
    if (statId && form?.known) addButton(line, statId, form.on.includes(statId) ? 'remove' : 'add', row)
  }

  const cleanup = (el: HTMLElement) => {
    stops.get(el)?.()
    stops.delete(el)
    removeHosts(el, ATTR)
    if (!hovered || !el.contains(hovered)) return
    last = hovered
    hovered = null
  }

  return {
    name: NAME,
    prepare() {
      const form = askForm(document, { kind: 'state' })
      if (form) check(new Set(form.on))
    },
    apply(el, listing, ctx) {
      cleanup(el)
      const row = { listing, ctx }
      const onOver = (event: Event) => {
        const over = (event.target as Element).closest<HTMLElement>(ctx.selectors.modLine)
        if (over) hover(over, row)
        else unhover()
      }
      el.addEventListener('pointerover', onOver)
      el.addEventListener('pointerleave', unhover)
      stops.set(el, () => {
        el.removeEventListener('pointerover', onOver)
        el.removeEventListener('pointerleave', unhover)
      })
      if (!last || !el.contains(last)) return
      if (el.matches(':hover')) hover(last, row)
      last = null
    },
    cleanup,
  }
}
