import type { TierContextReply, TierContextRequest } from '../background/tiers'
import { type Enhancer, type EnhancerContext, isEnabled } from '../content/enhancers'
import type { Listing } from '../listings/types'
import { t } from '../messages'
import { type BelowTier, belowTier } from '../mod-tiers/searched'
import { createSearchedNumbers, type SearchedNumbers } from '../mod-tiers/searched-numbers'
import { restoreStyle, saveStyle } from './row-ui'
import { type AskSearchedTiers, createSearchedTiers, defaultAskSearchedTiers } from './searched-tiers'

/**
 * Tier context on the site's own tier label (R26). Every mod line already carries a native
 * `S3`/`P5` span with a `[lo—hi]` range child; this enhancer decorates that span instead of
 * adding a second badge:
 *
 * - tint: the prefix/suffix colours of Scalpel's own trade results (MOD_COLORS.tierPrefix/tierSuffix),
 *   bold, stronger tiers more opaque;
 * - hover: "T3 of 8, 92% roll". Roll % comes from the DOM alone (displayed value against
 *   the native range). Rank and ladder size come from the background's tier dataset (R28), asked
 *   once per batch of rows; until it answers, or when it cannot, only the roll % is shown;
 * - below: a searched mod whose number is high enough but whose tier is lower than the one that the number is the lowest
 *   roll of. The line gets an attribute (highlight.css has its color), and the hover says which tier was searched for.
 *
 * Roll % rules: a single value against a single range is its position in the range; a mod with
 * as many numbers as ranges ("Adds 6 to 10", "[4—6 to 9—10]") averages the per-pair positions;
 * anything else, and fixed ranges (lo == hi), have no roll % (never a guessed one).
 */

export interface TierBadgesDeps {
  /** Resolves the batch against the dataset; null or a rejection means "no dataset". */
  getTierContext(req: TierContextRequest): Promise<TierContextReply | null>
  askSearchedTiers?: AskSearchedTiers
  searchedNumbers?: SearchedNumbers
}

/** Asks the background; any failure (no chrome.runtime, rejected message) resolves to null. */
export const defaultGetTierContext = async (req: TierContextRequest): Promise<TierContextReply | null> => {
  try {
    const rt = (globalThis as { chrome?: { runtime?: { sendMessage?: (m: unknown) => Promise<unknown> } } }).chrome
      ?.runtime
    if (!rt?.sendMessage) return null
    const r = await rt.sendMessage(req)
    return cleanReply(r)
  } catch {
    return null
  }
}

/** Keeps only well-formed entries (count a finite positive integer); null when the reply is not an object. */
function cleanReply(r: unknown): TierContextReply | null {
  if (typeof r !== 'object' || r === null) return null
  // Prototype-less: a reply key of "__proto__" must stay a plain key (I2).
  const out: TierContextReply = Object.create(null)
  for (const [id, mods] of Object.entries(r)) {
    if (typeof mods !== 'object' || mods === null) continue
    for (const [statId, v] of Object.entries(mods)) {
      const count = (v as { count?: unknown } | null)?.count
      if (typeof count === 'number' && Number.isInteger(count) && count > 0)
        (out[id] ??= Object.create(null))[statId] = { count }
    }
  }
  return out
}

const MARK = 'data-st-tier'
/** On the line of a searched mod that is below the searched tier. */
const BELOW = 'data-st-below-tier'
const NUM = /-?\d+(?:\.\d+)?/g
const RANGE = /(-?\d+(?:\.\d+)?)\s*\u2014\s*(-?\d+(?:\.\d+)?)/g
const TIER_LABEL = /^\s*[PS](\d+)/
const SERVER_TIER = /^[PS]\d+$/
/** Scalpel's tier label colours as rgb triples (renderer trade-results/mod-colors: #ec7676, #7aaff1). */
const PREFIX = '236, 118, 118'
const SUFFIX = '122, 175, 241'
const MIN_ALPHA = 0.5
const MAX_CACHE = 3000
const BATCH = 100

/** Position of the displayed value inside the native `[lo—hi]` range, 0..100, or null. */
export function rollPercent(modText: string, rangeText: string): number | null {
  // Absolute values: "18% reduced X" shows 18 against a native [-20—-16].
  const ranges = [...rangeText.matchAll(RANGE)].map((m) => [Math.abs(Number(m[1])), Math.abs(Number(m[2]))] as const)
  const values = (modText.match(NUM) ?? []).map((v) => Math.abs(Number(v)))
  if (ranges.length === 0 || values.length !== ranges.length) return null
  let sum = 0
  for (let i = 0; i < ranges.length; i++) {
    const lo = Math.min(ranges[i][0], ranges[i][1])
    const hi = Math.max(ranges[i][0], ranges[i][1])
    if (hi === lo || !Number.isFinite(values[i])) return null
    sum += Math.min(1, Math.max(0, (values[i] - lo) / (hi - lo)))
  }
  return Math.round((sum / ranges.length) * 100)
}

interface Plan {
  el: HTMLElement
  title: string | null
  alpha: number
  rgb: string
  /** The line, when it is below the searched tier. */
  below: HTMLElement | null
}

type ModAnswer = { count: number }

const prevTitle = new WeakMap<Element, string | null>()

const belowText = ({ wanted, isSameList }: BelowTier): string =>
  t(isSameList ? 'tier_hover_searched' : 'tier_hover_can_roll_worse', { tier: `T${wanted}` })

function clearRow(row: Element): void {
  for (const line of row.querySelectorAll(`[${BELOW}]`)) line.removeAttribute(BELOW)
  for (const el of row.querySelectorAll(`[${MARK}]`)) {
    el.removeAttribute(MARK)
    restoreStyle(el)
    if (prevTitle.has(el)) {
      const prev = prevTitle.get(el) as string | null
      prevTitle.delete(el)
      if (prev === null) el.removeAttribute('title')
      else el.setAttribute('title', prev)
    }
  }
}

/** A statId needing the dataset: a rolled affix with a tier label, a range and a base. */
function requestMods(l: Listing): TierContextRequest['items'][number]['mods'] {
  const out: TierContextRequest['items'][number]['mods'] = []
  for (const m of l.item.mods) {
    const statId = m.statIds[0]
    if (!statId || !m.tier || !SERVER_TIER.test(m.tier) || !m.magnitudes?.length) continue
    out.push({
      statId,
      affixName: m.affixName,
      tier: m.tier,
      ranges: m.magnitudes,
      aggregated: m.magnitudes.length === 2 && /^adds\s/i.test(m.text),
    })
  }
  return out
}

export function createTierBadges(deps: TierBadgesDeps = { getTierContext: defaultGetTierContext }): Enhancer {
  const searched = createSearchedTiers(
    deps.askSearchedTiers ?? defaultAskSearchedTiers,
    deps.searchedNumbers ?? createSearchedNumbers(),
  )
  /** listing id -> stat id -> ladder size. Listings are immutable, so answers never expire. */
  const answers = new Map<string, Record<string, ModAnswer>>()
  /** Listing ids already asked about (answered, empty or failed this prepare). */
  const asked = new Set<string>()
  const failed = new Set<string>()
  /** Rows decorated before their answer arrived, by listing id. */
  const waiting = new Map<string, Map<HTMLElement, { listing: Listing; ctx: EnhancerContext }>>()
  const waitingId = new WeakMap<HTMLElement, string>()
  let queue: Array<{ listing: Listing; ctx: EnhancerContext; mods: TierContextRequest['items'][number]['mods'] }> = []
  let queued = false
  let epoch = 0
  let cachedGame: string | null = null

  const remember = (id: string, a: Record<string, ModAnswer>) => {
    answers.set(id, a)
    if (answers.size > MAX_CACHE) answers.delete(answers.keys().next().value as string)
  }

  const decorate = (row: HTMLElement, listing: Listing, ctx: EnhancerContext): void => {
    const sel = ctx.selectors
    const ans = answers.get(listing.id)
    const searchedHere = searched.get(listing.item.baseType ?? '', row, () => {
      if (row.isConnected && row.getAttribute(sel.rowIdAttr) === listing.id) decorate(row, listing, ctx)
    })
    // Reads.
    const plans: Plan[] = []
    for (const line of row.querySelectorAll<HTMLElement>(sel.modLine)) {
      const native = line.querySelector<HTMLElement>(sel.nativeTier)
      if (!native) continue
      const text = native.textContent ?? ''
      const nativeNum = Number(TIER_LABEL.exec(text)?.[1])
      const field = line.querySelector(`[${sel.modStatAttr}]`)
      const statId = field?.getAttribute(sel.modStatAttr)?.replace(/^stat\./, '')
      const hit = statId ? ans?.[statId] : undefined
      const range = text.slice(text.indexOf('['))
      const roll = text.includes('[') ? rollPercent(field?.textContent ?? '', range) : null
      let title: string | null = null
      // The site's tier number is the rank (R29); the dataset only supplies the count.
      const ofN = hit && Number.isFinite(nativeNum) && nativeNum >= 1 && nativeNum <= hit.count ? hit : undefined
      if (ofN && roll !== null) title = t('tier_hover_full', { rank: nativeNum, count: ofN.count, roll })
      else if (ofN) title = t('tier_hover_rank', { rank: nativeNum, count: ofN.count })
      else if (roll !== null) title = t('tier_hover_roll', { roll })
      const tier = statId ? searchedHere?.[statId] : undefined
      const mod = tier && listing.item.mods.find((m) => m.statIds.includes(statId as string))
      const below = tier && mod ? belowTier(mod, tier) : null
      if (below) title = [title, belowText(below)].filter(Boolean).join('. ')
      // Opacity by rank within the ladder; without the dataset, by the site's own tier number.
      let alpha = 1
      if (ofN && ofN.count > 1) alpha = MIN_ALPHA + ((1 - MIN_ALPHA) * (ofN.count - nativeNum)) / (ofN.count - 1)
      else if (Number.isFinite(nativeNum) && nativeNum > 1) alpha = Math.max(MIN_ALPHA, 1 - 0.07 * (nativeNum - 1))
      plans.push({
        el: native,
        title,
        alpha: Math.round(alpha * 100) / 100,
        rgb: /^\s*P/.test(text) ? PREFIX : SUFFIX,
        below: below && line,
      })
    }
    // Writes.
    clearRow(row)
    for (const { el, title, alpha, rgb, below } of plans) {
      below?.setAttribute(BELOW, '')
      saveStyle(el)
      el.setAttribute(MARK, '')
      el.setAttribute(
        'style',
        `${el.getAttribute('style') ?? ''}${el.hasAttribute('style') ? '; ' : ''}color: rgba(${rgb}, ${alpha}); font-weight: 700;`,
      )
      if (title !== null) {
        prevTitle.set(el, el.getAttribute('title'))
        el.setAttribute('title', title)
      }
    }
  }

  const flush = () => {
    queued = false
    const batch = queue
    queue = []
    if (batch.length === 0) return
    const mine = epoch
    for (let i = 0; i < batch.length; i += BATCH) {
      const chunk = batch.slice(i, i + BATCH)
      const req: TierContextRequest = {
        type: 'tierContext',
        game: chunk[0].ctx.location.game,
        items: chunk.map(({ listing, mods }) => ({
          listingId: listing.id,
          baseType: listing.item.baseType ?? '',
          mods,
        })),
      }
      Promise.resolve()
        .then(() => deps.getTierContext(req))
        .catch(() => null)
        .then((reply) => {
          if (mine !== epoch) return
          if (!reply || typeof reply !== 'object') {
            for (const { listing } of chunk) {
              failed.add(listing.id)
              waiting.delete(listing.id)
            }
            return
          }
          for (const { listing } of chunk) {
            const a = (reply as TierContextReply)[listing.id]
            remember(listing.id, a && typeof a === 'object' ? a : {})
            const rows = waiting.get(listing.id)
            waiting.delete(listing.id)
            if (!a || !rows) continue
            // Re-apply only the rows this answer is about.
            for (const [row, w] of rows) {
              if (row.isConnected && row.getAttribute(w.ctx.selectors.rowIdAttr) === listing.id)
                decorate(row, w.listing, w.ctx)
            }
          }
        })
    }
  }

  const self: Enhancer = {
    name: 'tierBadges',
    prepare(ctx) {
      searched.prepare(ctx)
      epoch++
      if (cachedGame !== ctx.location.game) {
        answers.clear()
        asked.clear()
        cachedGame = ctx.location.game
      }
      // In-flight and failed requests are void after a prepare: let their rows ask again.
      for (const id of [...asked]) if (!answers.has(id)) asked.delete(id)
      failed.clear()
      waiting.clear()
      queue = []
    },
    apply(row, listing, ctx) {
      // The row observer only applies enabled features; this keeps the no-traffic-while-off rule local.
      if (!isEnabled(self, ctx)) return
      decorate(row, listing, ctx)
      if (answers.has(listing.id)) return
      if (!asked.has(listing.id)) {
        asked.add(listing.id)
        const mods = requestMods(listing)
        if (mods.length === 0 || !listing.item.baseType) {
          remember(listing.id, {})
          return
        }
        queue.push({ listing, ctx, mods })
        if (!queued) {
          queued = true
          queueMicrotask(flush)
        }
      }
      // Asked but unanswered: remember the row so the answer can reach it.
      let rows = waiting.get(listing.id)
      if (!rows) waiting.set(listing.id, (rows = new Map()))
      rows.set(row, { listing, ctx })
      waitingId.set(row, listing.id)
    },
    cleanup(row) {
      // A disabled or reset row must not be decorated by an answer that arrives later.
      const id = waitingId.get(row)
      if (id !== undefined) waiting.get(id)?.delete(row)
      waitingId.delete(row)
      searched.forget(row)
      clearRow(row)
    },
  }
  return self
}
