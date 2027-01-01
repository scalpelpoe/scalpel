import { THEME_CSS, type ThemeId } from '../settings/theme'
import addModsCss from './add-mods.css?inline'
import itemModsCss from './item-mods-chip.css?inline'
import rollSliderCss from './roll-slider.css?inline'
import rowCss from './row.css?inline'
import shellCss from './shell.css?inline'
import tierListCss from './tier-list.css?inline'

/**
 * Which sheet a shadow root starts with (R24). Row decorations take the minimal `row` sheet;
 * the chip in the stat box, the tier list, the roll slider, and the + and - on mods add their own few rules to that
 * (`item-mods`, `tier-list`, `roll-slider`, `add-mods`);
 * the sidebar host takes `shell` (tokens and the plain-DOM rail), and the sidebar bundle adds
 * its Tailwind sheet with `adoptCss` once React loads.
 */
export type SheetKind = 'row' | 'add-mods' | 'item-mods' | 'roll-slider' | 'tier-list' | 'shell'

const CSS: Record<SheetKind, string> = {
  row: `${rowCss}\n${THEME_CSS}`,
  'add-mods': `${rowCss}\n${addModsCss}\n${THEME_CSS}`,
  'item-mods': `${rowCss}\n${itemModsCss}\n${THEME_CSS}`,
  'roll-slider': `${rowCss}\n${rollSliderCss}\n${THEME_CSS}`,
  'tier-list': `${rowCss}\n${tierListCss}\n${THEME_CSS}`,
  shell: `${shellCss}\n${THEME_CSS}`,
}

const sheets = new Map<string, CSSStyleSheet>()
/** Set once the engine has refused an adopted sheet; every later root goes straight to <style>. */
let adoptRefused = false

export const getSheetCss = (kind: SheetKind): string => CSS[kind]

export function supportsAdoptedSheets(root: ShadowRoot): boolean {
  return (
    typeof CSSStyleSheet !== 'undefined' && 'replaceSync' in CSSStyleSheet.prototype && 'adoptedStyleSheets' in root
  )
}

/** One constructable stylesheet per CSS text, built once and shared by every root that adopts it. */
export function sharedSheet(css: string): CSSStyleSheet {
  let sheet = sheets.get(css)
  if (!sheet) {
    sheet = new CSSStyleSheet()
    sheet.replaceSync(css)
    sheets.set(css, sheet)
  }
  return sheet
}

/**
 * Adds `css` to a shadow root, shared when the engine supports adopted sheets, otherwise as a
 * per-root <style> (older engines, jsdom). `first` puts it ahead of the root's other sheets,
 * so later ones win ties.
 */
export function adoptCss(root: ShadowRoot, css: string, opts: { first?: boolean } = {}): void {
  if (!adoptRefused && supportsAdoptedSheets(root)) {
    try {
      const sheet = sharedSheet(css)
      if (root.adoptedStyleSheets.includes(sheet)) return
      root.adoptedStyleSheets = opts.first ? [sheet, ...root.adoptedStyleSheets] : [...root.adoptedStyleSheets, sheet]
      return
    } catch {
      // Firefox content scripts can refuse a sheet built in the extension's compartment
      // ("Sheets can't be shared across documents"). Use <style> from now on, without retrying.
      adoptRefused = true
    }
  }
  if ([...root.children].some((el) => el.tagName === 'STYLE' && el.textContent === css)) return
  const style = (root.ownerDocument ?? document).createElement('style')
  style.textContent = css
  if (opts.first) root.prepend(style)
  else root.appendChild(style)
}

let theme: ThemeId = 'charcoal'

/** Colors every host on the page, and the ones made from now on. */
export function setTheme(doc: Document, id: ThemeId): void {
  theme = id
  for (const host of doc.querySelectorAll<HTMLElement>('[data-st-host]')) host.dataset.theme = id
}

export function createShadowHost(
  doc: Document,
  id?: string,
  kind: SheetKind = 'row',
  tag: 'div' | 'span' = 'div',
): { host: HTMLElement; root: ShadowRoot } {
  const host = doc.createElement(tag)
  if (id) host.id = id
  host.setAttribute('data-st-host', '')
  host.dataset.theme = theme
  const root = host.attachShadow({ mode: 'open' })
  adoptCss(root, CSS[kind])
  return { host, root }
}
