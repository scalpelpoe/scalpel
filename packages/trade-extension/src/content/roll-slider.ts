import { isUniqueRollsRequest, type UniqueRollsRequest } from '../background/unique-rolls'
import { t } from '../messages'
import { field } from '../page/vue'
import type { Game } from '../site/location'
import type { StatRoll } from '../unique-rolls/resolve'
import { type Bound, boundFor, percentToValue, type RollScale, rollScale, valueToPercent } from '../unique-rolls/scale'
import { minMax, SCRUBBING_ATTR, setNumber } from './number-fields'
import { createShadowHost } from './shadow'
import { askStatFields, type StatFieldsWatch, watchStatFields } from './stat-fields'
import { MIN_MAX } from './tier-entry'

/** On each slider, and on the row that has one. The room under that row is in roll-slider-row.css. */
const HOST_ATTR = 'data-st-roll-slider'
const ROW_ATTR = 'data-st-rolls'
/** A change that the site makes itself, such as with Clear or a mod added from a listing, comes with a click. */
const CLICK_MS = 100
/** The site's box that adds a stat to the search. */
const STAT_SELECT = '.multiselect.filter-select-mutate'
/** A row that comes this soon after a pick in that box is the picked one. */
const PICK_MS = 1000

export interface RollSlidersDeps {
  /** The setting, on a trade page. */
  on(): boolean
  /** Null off trade pages. */
  game(): Game | null
  /** Asks the background how far the mods of a unique roll. */
  request(m: UniqueRollsRequest): Promise<unknown>
}

export type RollSliders = StatFieldsWatch

/** Removes what any copy of this has put in the page. */
export function removeRollSliders(doc: Document): void {
  for (const host of doc.querySelectorAll(`[${HOST_ATTR}]`)) host.remove()
  for (const row of doc.querySelectorAll(`[${ROW_ATTR}]`)) row.removeAttribute(ROW_ATTR)
}

const isRoll = (v: unknown): v is StatRoll => {
  const [min, max, decimals] = [field(v, 'min'), field(v, 'max'), field(v, 'decimals')]
  return [min, max, decimals].every(Number.isFinite) && (min as number) < (max as number)
}

function rollsIn(reply: unknown): Map<string, StatRoll> | null {
  const rolls = field(reply, 'rolls')
  if (field(reply, 'status') !== 'rolls' || typeof rolls !== 'object' || rolls === null) return null
  return new Map(Object.entries(rolls).filter((entry): entry is [string, StatRoll] => isRoll(entry[1])))
}

const numberIn = (box: HTMLInputElement): number | null => (box.value === '' ? null : Number(box.value))

interface Slider {
  host: HTMLElement
  /** Takes over the stat, and where the boxes are. */
  update(scale: RollScale): void
  /** Moves the handles to what is in the boxes. */
  read(): void
  /** Puts all that the mod can be, but for an under-roll, in the boxes when they are empty. */
  fill(): void
  stop(): void
}

function createSlider(win: Window, row: Element, [minBox, maxBox]: HTMLInputElement[]): Slider {
  const doc = win.document
  const boxes: Record<Bound, HTMLInputElement> = { min: minBox, max: maxBox }
  const { host, root } = createShadowHost(doc, undefined, 'roll-slider')
  host.setAttribute(HOST_ATTR, '')
  // The boxes do the same for a keyboard and a screen reader.
  host.setAttribute('aria-hidden', 'true')

  const element = (className: string, ...children: Node[]) => {
    const el = doc.createElement('div')
    el.className = className
    el.append(...children)
    return el
  }
  const all = element('st-line st-all')
  const chosen = element('st-line st-chosen')
  const handles = { min: element('st-handle'), max: element('st-handle') }
  const track = element('st-track', all, chosen, handles.min, handles.max)
  root.append(track)

  let scale: RollScale
  let endDrag: (() => void) | null = null

  /** Where each handle is, in percent. An empty box has no limit, so its handle is at the far end. */
  const positions = (): Record<Bound, number> => {
    const [min, max] = [numberIn(minBox), numberIn(maxBox)]
    return { min: min === null ? 0 : valueToPercent(min, scale), max: max === null ? 100 : valueToPercent(max, scale) }
  }

  const read = () => {
    const at = positions()
    for (const bound of ['min', 'max'] as const) {
      handles[bound].style.left = `${at[bound]}%`
      const isCorrupted = at[bound] < scale.under || at[bound] > 100 - scale.over
      handles[bound].toggleAttribute('data-corrupted', isCorrupted)
    }
    chosen.style.clipPath = `inset(0 ${100 - at.max}% 0 ${at.min}%)`
    host.toggleAttribute('data-off', minBox.disabled)
  }

  const set = (bound: Bound, value: number) => {
    const other = numberIn(boxes[bound === 'min' ? 'max' : 'min'])
    setNumber(boxes[bound], String(boundFor(bound, value, other)))
    read()
  }

  const onDown = (e: MouseEvent) => {
    // The focus stays where it is, and the site's row notices nothing.
    e.preventDefault()
    e.stopPropagation()
    if (e.button !== 0 || minBox.disabled) return
    endDrag?.()
    // A box being typed in would hand the site its old text later, over this.
    ;(doc.activeElement as HTMLElement | null)?.blur?.()
    read()
    const percentAt = (clientX: number) => {
      const { left, width } = track.getBoundingClientRect()
      return width ? ((clientX - left) / width) * 100 : 0
    }
    const start = positions()
    const pressed = percentAt(e.clientX)
    const isGrab = (e.composedPath()[0] as HTMLElement).classList?.contains('st-handle')
    let held: { bound: Bound; offset: number } | null = null
    const hold = (bound: Bound) => {
      // A grabbed handle moves with the pointer. A press on the track brings the handle to it.
      held = { bound, offset: isGrab ? pressed - start[bound] : 0 }
      handles[bound].setAttribute('data-held', '')
      return held
    }
    // Handles on one value: the way the mouse goes says which.
    if (!isGrab || start.min !== start.max) {
      const { bound } = hold(pressed < (start.min + start.max) / 2 ? 'min' : 'max')
      if (!isGrab) set(bound, percentToValue(pressed, scale))
    }

    doc.documentElement.setAttribute(SCRUBBING_ATTR, '')
    let lastX = e.clientX
    const onMove = (me: MouseEvent) => {
      // The button came up where we couldn't see it.
      if (me.buttons === 0) return endDrag?.()
      if (me.clientX === lastX) return
      const { bound, offset } = held ?? hold(me.clientX < lastX ? 'min' : 'max')
      lastX = me.clientX
      set(bound, percentToValue(percentAt(me.clientX) - offset, scale))
    }
    const onUp = () => {
      endDrag?.()
      // The browser follows a drag with a click on whatever both ends of it are in.
      const swallow = (ce: MouseEvent) => {
        ce.stopPropagation()
        ce.preventDefault()
      }
      win.addEventListener('click', swallow, { capture: true, once: true })
      setTimeout(() => win.removeEventListener('click', swallow, true), 0)
    }
    endDrag = () => {
      endDrag = null
      doc.documentElement.removeAttribute(SCRUBBING_ATTR)
      for (const handle of Object.values(handles)) handle.removeAttribute('data-held')
      win.removeEventListener('mousemove', onMove, true)
      win.removeEventListener('mouseup', onUp, true)
    }
    win.addEventListener('mousemove', onMove, true)
    win.addEventListener('mouseup', onUp, true)
  }
  host.addEventListener('mousedown', onDown)

  return {
    host,
    read,
    update(next) {
      scale = next
      const { range, limits, under, over } = scale
      const normal = t('roll_slider_range', { min: range.min, max: range.max })
      const corrupted = t('roll_slider_corrupted', { min: limits.min, max: limits.max })
      host.title = under || over ? `${normal}\n${corrupted}` : normal
      track.style.setProperty('--under', `${under}%`)
      track.style.setProperty('--over', `${100 - over}%`)
      // The title of the row stretches with the page and the boxes don't, so it holds on to the right.
      const [whole, from, to] = [row, minBox, maxBox].map((el) => el.getBoundingClientRect())
      host.style.right = `${whole.right - to.right}px`
      host.style.width = `${to.right - from.left}px`
      read()
    },
    fill() {
      if (minBox.value !== '' || maxBox.value !== '' || minBox.disabled) return
      setNumber(minBox, String(scale.range.min))
      setNumber(maxBox, String(scale.limits.max))
      read()
    },
    stop() {
      endDrag?.()
      host.remove()
      row.removeAttribute(ROW_ATTR)
    },
  }
}

/**
 * A slider under the min and max boxes of each mod that a unique rolls: two handles on its range, with an end for what
 * only corruption reaches. It fills in the site's own boxes, also when the user picks such a mod, and searching stays with
 * the user.
 */
export function startRollSliders(win: Window, deps: RollSlidersDeps): RollSliders {
  const doc = win.document
  const sliders = new Map<Element, Slider>()
  /** The rolls of the unique that was asked for last. */
  let known: { key: string; rolls: Map<string, StatRoll> } | null = null
  /** Counts the looks at the form. A reply for an earlier one is late. */
  let round = 0
  let timer: ReturnType<typeof setTimeout> | null = null
  /** Every row so far: one that isn't in here is new. */
  const seen = new WeakSet<Element>()
  /** The rows that the user just added, until they have their numbers. */
  const picked = new Set<Element>()
  let pickedAt = -Infinity

  const clear = () => {
    for (const slider of sliders.values()) slider.stop()
    sliders.clear()
  }

  const draw = (stats: unknown[], rolls: Map<string, StatRoll>) => {
    const found = [...doc.querySelectorAll<HTMLInputElement>(MIN_MAX)]
    const rows = new Map<Element, RollScale>()
    if (found.length === stats.length) {
      found.forEach((box, i) => {
        const [row, statId] = [box.closest('.filter'), stats[i]]
        const roll = typeof statId === 'string' ? rolls.get(statId) : undefined
        if (row && roll && minMax(box).length === 2) rows.set(row, rollScale(statId as string, roll))
      })
    }
    for (const [row, slider] of sliders) {
      if (rows.has(row) && slider.host.parentElement === row) continue
      slider.stop()
      sliders.delete(row)
    }
    for (const [row, scale] of rows) {
      let slider = sliders.get(row)
      if (!slider) {
        slider = createSlider(win, row, minMax(row.querySelector(MIN_MAX) as HTMLInputElement))
        sliders.set(row, slider)
        row.setAttribute(ROW_ATTR, '')
        // Not at the end: the site draws the last button of a row 1px narrower, and the boxes would move.
        row.insertBefore(slider.host, row.lastElementChild)
      }
      slider.update(scale)
      if (picked.has(row)) slider.fill()
    }
    picked.clear()
  }

  const look = () => {
    const isPick = Date.now() - pickedAt < PICK_MS
    for (const box of doc.querySelectorAll(MIN_MAX)) {
      const row = box.closest('.filter')
      if (!row || seen.has(row)) continue
      seen.add(row)
      if (isPick) picked.add(row)
    }
    const mine = ++round
    const answer = askStatFields(doc)
    const request = { type: 'uniqueRolls', game: deps.game(), name: answer?.item.name }
    // Only a unique is selected by name.
    if (!answer || !isUniqueRollsRequest(request)) {
      picked.clear()
      return clear()
    }
    const key = `${request.game} ${request.name}`
    if (known?.key === key) return draw(answer.stats, known.rolls)
    clear()
    known = null
    void (async () => {
      let rolls: Map<string, StatRoll> | null = null
      try {
        rolls = rollsIn(await deps.request(request))
      } catch {
        // no background, or the extension was updated under the page
      }
      if (mine !== round || !rolls) return
      known = { key, rolls }
      draw(answer.stats, rolls)
    })()
  }

  /** A search that the site loads brings its own numbers, and its empty boxes are meant to be empty. */
  const onPick = (e: Event) => {
    if (e.type === 'keydown' && (e as KeyboardEvent).key !== 'Enter') return
    if ((e.target as Element | null)?.closest?.(STAT_SELECT)) pickedAt = Date.now()
  }

  const readAll = () => {
    for (const slider of sliders.values()) slider.read()
  }
  const onInput = (e: Event) => {
    if ((e.target as Element | null)?.matches?.(MIN_MAX)) readAll()
  }
  const onClick = () => {
    if (!sliders.size) return
    timer ??= setTimeout(() => {
      timer = null
      readAll()
    }, CLICK_MS)
  }

  doc.addEventListener('input', onInput, true)
  doc.addEventListener('click', onClick, true)
  doc.addEventListener('click', onPick, true)
  doc.addEventListener('keydown', onPick, true)
  const form = watchStatFields(win, {
    on: deps.on,
    look,
    off() {
      round++
      clear()
    },
  })

  return {
    sync: form.sync,
    stop() {
      if (timer !== null) clearTimeout(timer)
      form.stop()
      doc.removeEventListener('input', onInput, true)
      doc.removeEventListener('click', onClick, true)
      doc.removeEventListener('click', onPick, true)
      doc.removeEventListener('keydown', onPick, true)
    },
  }
}
