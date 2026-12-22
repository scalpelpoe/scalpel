import { hexToRgba } from '@shared/theme/derive'
import type { Enhancer, EnhancerContext } from '../content/enhancers'
import type { Listing } from '../listings/types'
import { paletteOf, themeFor } from '../settings/theme'
import { restoreStyle, saveStyle } from './row-ui'

const ATTR = 'data-st-highlight'
/** The site's own elements, so no theme variable reaches them: the color is written out. */
const styleFor = ({ settings, location }: EnhancerContext): string => {
  const { accent } = paletteOf(themeFor(settings.theme, location.game))
  return `background-color: ${hexToRgba(accent, 0.16)}; box-shadow: inset 3px 0 0 ${accent};`
}

/** Bracket markup stripped, whitespace collapsed, lower-cased: the common form of DOM and API mod text (R25). */
export function normalizeModText(s: string): string {
  return s
    .replace(/<<[^>]*>>/g, '')
    .replace(/\[([^\]|]*)\|([^\]]*)\]/g, '$2')
    .replace(/\[([^\]]*)\]/g, '$1')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase()
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null

/** Enabled stat filter ids of the captured query (the POST body's `query`); null when no query is known. */
export function searchedStatIds(q: unknown): Set<string> | null {
  if (!isObj(q)) return null
  // Tolerate the whole body too.
  const query = isObj(q.query) ? q.query : q
  const out = new Set<string>()
  if (!Array.isArray(query.stats)) return out
  for (const group of query.stats) {
    // A "not" group excludes its stats; it must not highlight them.
    if (!isObj(group) || group.type === 'not' || !Array.isArray(group.filters)) continue
    for (const f of group.filters) if (isObj(f) && typeof f.id === 'string' && f.disabled !== true) out.add(f.id)
  }
  return out
}

/** BT's text fallback: "#" in a filter label becomes a number, so the label matches its mod line. */
export function labelPattern(label: string): RegExp | null {
  const text = normalizeModText(label).replace(/[+-]#/g, '#')
  if (!text.includes('#')) return null
  const body = text
    .split('#')
    .map((p) => p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
    .join('[+-]?\\d+(?:\\.\\d+)?')
  return new RegExp(`^${body}$`)
}

const lineText = (line: Element, attr: string): string => {
  const s = line.querySelector(`[${attr}]`) ?? line.querySelector('.s') ?? line
  return normalizeModText(s.textContent ?? '')
}

/** The site writes `stat.<kind>.stat_N` on the mod's text span (R27); null when the line has none. */
const lineStatId = (line: Element, attr: string): string | null =>
  line
    .querySelector(`[${attr}]`)
    ?.getAttribute(attr)
    ?.replace(/^stat\./, '') || null

/** A filter title's own text: the site prefixes it with a mutate-type badge ("explicit"). */
function titleText(el: Element): string {
  let out = ''
  for (const n of el.childNodes) {
    if (n.nodeType === 1 && (n as Element).classList.contains('mutate-type')) continue
    out += n.textContent ?? ''
  }
  return out
}

/** The page's own filter labels as patterns for normalized mod text: for when the query isn't known. */
export function filterLabelPatterns(doc: Document, filterLabel: string): RegExp[] {
  return [...doc.querySelectorAll(filterLabel)]
    .map((el) => labelPattern(titleText(el)))
    .filter((re): re is RegExp => re !== null)
}

/** Per listing: normalized mod text -> stat ids. Built once, since listings are immutable once stored. */
const textIndex = new WeakMap<Listing['item']['mods'], Map<string, string[]>>()
function indexOf(l: Listing): Map<string, string[]> {
  let m = textIndex.get(l.item.mods)
  if (!m) {
    m = new Map()
    for (const mod of l.item.mods) {
      const k = normalizeModText(mod.text)
      m.set(k, [...(m.get(k) ?? []), ...mod.statIds])
    }
    textIndex.set(l.item.mods, m)
  }
  return m
}

function clear(row: HTMLElement): void {
  for (const el of row.querySelectorAll(`[${ATTR}]`)) {
    el.removeAttribute(ATTR)
    restoreStyle(el)
  }
}

export function createHighlightStats(): Enhancer {
  let ids: Set<string> | null = null
  let patterns: RegExp[] = []
  return {
    name: 'highlightStats',
    prepare(ctx: EnhancerContext) {
      ids = searchedStatIds(ctx.searchQuery)
      patterns = []
      if (ids) return
      const doc = (globalThis as { document?: Document }).document
      if (doc) patterns = filterLabelPatterns(doc, ctx.selectors.filterLabel)
    },
    apply(row, listing, ctx) {
      clear(row)
      if (ids ? ids.size === 0 : patterns.length === 0) return
      // Reads.
      const lines = [...row.querySelectorAll<HTMLElement>(ctx.selectors.modLine)]
      if (lines.length === 0) return
      const hits: boolean[] = []
      const attr = ctx.selectors.modStatAttr
      if (ids) {
        const index = indexOf(listing)
        const mods = listing.item.mods
        const sameCount = lines.length === mods.length
        lines.forEach((line, i) => {
          // Exact: the site's own stat id. Text, then order, only for lines without one.
          const own = lineStatId(line, attr)
          let statIds: readonly string[] | undefined = own ? [own] : undefined
          if (!statIds) {
            const byText = index.get(lineText(line, attr))
            statIds = byText?.length ? byText : sameCount ? mods[i].statIds : undefined
          }
          hits.push(!!statIds?.some((id) => ids?.has(id)))
        })
      } else {
        for (const line of lines) {
          const text = lineText(line, attr)
          hits.push(patterns.some((re) => re.test(text)))
        }
      }
      // Writes.
      const style = styleFor(ctx)
      lines.forEach((line, i) => {
        if (!hits[i]) return
        saveStyle(line)
        line.setAttribute(ATTR, '')
        line.setAttribute(
          'style',
          `${line.getAttribute('style') ?? ''}${line.hasAttribute('style') ? '; ' : ''}${style}`,
        )
      })
    },
    cleanup(row) {
      clear(row)
    },
  }
}

export const highlightStats = createHighlightStats()
