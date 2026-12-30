import type { Enhancer, EnhancerContext } from '../content/enhancers'
import { featureHealth } from '../content/health'
import type { SearchBar } from '../content/search-bar'
import { askForm } from '../content/search-form'
import { createShadowHost } from '../content/shadow'
import { rollsOf } from '../listings/search-value'
import type { Listing } from '../listings/types'
import { t } from '../messages'
import { type StatUse, statUse } from '../page/messages'
import { lineStatId, normalizeModText } from './highlight-stats'
import { removeHosts } from './row-ui'

const NAME = 'addMods'
const ATTR = 'data-st-add-mod'
/** On the line, for add-mods-line.css: `beside` the buttons, `scroll` when it is too long for that, or `under` them. */
const NAME_ATTR = 'data-st-mod-name'
const NAME_VARS = ['buttons', 'name-right', 'name-room', 'name-scroll', 'name-time'].map((name) => `--st-mod-${name}`)
/** The affix name, which the site shows on hover. */
const AFFIX_NAME = '.lc.r'
const NAME_GAP = 8
/** Less than this shows too little of a name to scroll it. */
const NAME_MIN_ROOM = 80
/** Both ends of a name that scrolls: the fade in add-mods-line.css. */
const NAME_FADE = 10

const SVG = 'http://www.w3.org/2000/svg'
const SIGN = { add: 'M4 0v8M0 4h8', remove: 'M0 4h8' }

type Kind = 'add' | 'not' | 'remove'
/** The buttons for what the search does with the mod. */
const BUTTONS: Record<StatUse, Kind[]> = { out: ['add', 'not'], in: ['remove'], not: ['remove'] }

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

/** Makes room at the right end of the line: the affix name goes left of the buttons, or under them. */
function placeName(line: HTMLElement, host: HTMLElement, { selectors }: EnhancerContext): void {
  const set = (name: string, value: string) => line.style.setProperty(`--st-mod-${name}`, value)
  line.setAttribute(NAME_ATTR, 'beside')
  set('buttons', `${host.getBoundingClientRect().width}px`)
  const field = line.querySelector(`[${selectors.modStatAttr}]`)
  const name = line.querySelector(AFFIX_NAME)
  if (!field || !name) return

  const box = line.getBoundingClientRect()
  const text = field.getBoundingClientRect()
  const tier = line.querySelector(selectors.nativeTier)?.getBoundingClientRect()
  const width = name.getBoundingClientRect().width
  // The compact layouts have the tier between the text and the buttons.
  const end = tier?.width && tier.left > box.left + 1 ? tier.left : host.getBoundingClientRect().left
  const room = end - text.right - NAME_GAP
  set('name-right', `${box.right - end}px`)
  if (width <= room || width === 0) return

  const still = line.ownerDocument.defaultView?.matchMedia?.('(prefers-reduced-motion: reduce)').matches
  if (room < NAME_MIN_ROOM || still) {
    line.setAttribute(NAME_ATTR, 'under')
    return
  }
  const scroll = width + 2 * NAME_FADE - room
  set('name-room', `${room}px`)
  set('name-scroll', `${-scroll}px`)
  // Half of the time it stands still at an end. The rest is 30px a second.
  set('name-time', `${Math.max(2.5, scroll / 15)}s`)
  line.setAttribute(NAME_ATTR, 'scroll')
}

function clearLine(line: HTMLElement): void {
  removeHosts(line, ATTR)
  line.removeAttribute(NAME_ATTR)
  for (const name of NAME_VARS) line.style.removeProperty(name)
  if (!line.getAttribute('style')) line.removeAttribute('style')
}

export type AddModsDeps = Pick<SearchBar, 'changed' | 'check'>

interface Row {
  listing: Listing
  ctx: EnhancerContext
}

/**
 * On the mod under the pointer: a + and a Not for the search, or a - when the search has it. They change the site's search form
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
    if (hovered) clearLine(hovered)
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

  const click = (line: HTMLElement, statId: string, kind: Kind, from: StatUse, row: Row) => {
    const answer = askForm(
      line.ownerDocument,
      kind === 'add' ? { kind, statId, ...modOf(line, statId, row) } : { kind, statId },
    )
    const to = answer && statUse(answer, statId)
    if (!to || to === from) {
      featureHealth.getState().report(NAME, "the site's search form didn't take the change")
      return
    }
    featureHealth.getState().clear(NAME)
    changed(statId, from, to)
    unhover()
    hover(line, row)
  }

  const addButtons = (line: HTMLElement, statId: string, use: StatUse, row: Row) => {
    const doc = line.ownerDocument
    // Not a div: the site moves the text of a mercenary's mod when a div follows it.
    const { host, root } = createShadowHost(doc, undefined, 'add-mods', 'span')
    host.setAttribute(ATTR, use)
    for (const kind of BUTTONS[use]) {
      const button = doc.createElement('button')
      button.type = 'button'
      button.className = 'st-mod'
      button.dataset.kind = kind
      const pill = doc.createElement('span')
      pill.className = 'st-pill'
      const label = doc.createElement('span')
      label.textContent = t(`add_mod_${kind}_label`)
      if (kind !== 'not') pill.append(createSign(doc, kind))
      pill.append(label)
      button.append(pill)
      button.title = t(`add_mod_${kind}`)
      button.setAttribute('aria-label', button.title)
      button.addEventListener('click', () => click(line, statId, kind, use, row))
      root.append(button)
    }
    // The site sorts by a mod that is clicked. The mousedown would also drop a selection.
    host.addEventListener('mousedown', (event) => {
      event.preventDefault()
      event.stopPropagation()
    })
    host.addEventListener('click', (event) => {
      event.preventDefault()
      event.stopPropagation()
    })
    line.querySelector(`[${row.ctx.selectors.modStatAttr}]`)?.after(host)
    placeName(line, host, row.ctx)
  }

  const hover = (line: HTMLElement, row: Row) => {
    if (line === hovered) return
    unhover()
    hovered = line
    const statId = lineStatId(line, row.ctx.selectors.modStatAttr)
    const form = statId ? askForm(line.ownerDocument, { kind: 'state', statId }) : null
    if (statId && form?.known) addButtons(line, statId, statUse(form, statId), row)
  }

  const cleanup = (el: HTMLElement) => {
    stops.get(el)?.()
    stops.delete(el)
    if (!hovered || !el.contains(hovered)) return
    clearLine(hovered)
    last = hovered
    hovered = null
  }

  return {
    name: NAME,
    prepare() {
      const form = askForm(document, { kind: 'state' })
      if (form) check(form)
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
