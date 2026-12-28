/** The "+ Add Stat Filter" search box (a Vue multiselect, same markup on every trade site; see test/fixtures). */
export const STAT_INPUT = '.multiselect.filter-select-mutate input.multiselect__input'

const statInput = (e: Event): HTMLInputElement | null => {
  const el = e.target as Element | null
  return el?.matches?.(STAT_INPUT) ? (el as HTMLInputElement) : null
}

const leadingRun = (text: string) => /^[~`]*/.exec(text)![0]

export interface StatPrefixOptions {
  /** Whether a new search gets the `~` (the site's fuzzy search). */
  fuzzy(): boolean
  /** Whether leading backticks are ours to take. */
  backtick(): boolean
  /** Runs once for each edit that had a leading backtick, after the box's value was changed. */
  onBacktick(el: HTMLInputElement): void
}

/**
 * Handles what goes in front of a stat search. A backtick in the leading run of `~` and backticks is
 * taken out and reported. With fuzzy on, a `~` goes in front, but only on an edit that starts the text
 * over (an empty box, or all of it replaced), so a `~` the user deletes stays deleted.
 * Listens in the capture phase: the value changes before the site's own input handler reads it.
 * Returns the stop function.
 */
export function startStatPrefix(doc: Document, opts: StatPrefixOptions): () => void {
  /** The box whose text the current edit started over. */
  let fresh: HTMLInputElement | null = null
  const startingOver = (el: HTMLInputElement | null) =>
    el && el.selectionStart === 0 && el.selectionEnd === el.value.length ? el : null
  const hasBacktick = (el: HTMLInputElement) => opts.backtick() && leadingRun(el.value).includes('`')

  const rewrite = (el: HTMLInputElement, startedOver: boolean) => {
    const ticked = hasBacktick(el)
    const run = ticked ? leadingRun(el.value) : ''
    const text = run.replaceAll('`', '') + el.value.slice(run.length)
    const tilde = startedOver && text !== '' && !text.startsWith('~') && opts.fuzzy() ? '~' : ''
    if (!ticked && !tilde) return
    // Read the selection first: writing the value moves it.
    const moved = (at: number) => at - (run.slice(0, at).split('`').length - 1) + tilde.length
    const start = moved(el.selectionStart!)
    const end = moved(el.selectionEnd!)
    el.value = tilde + text
    el.setSelectionRange(start, end)
    if (!ticked) return
    try {
      opts.onBacktick(el)
    } catch {
      // the site must still get its text
    }
  }

  const onCompositionStart = (e: Event) => {
    fresh = startingOver(statInput(e))
  }
  const onBeforeInput = (e: Event) => {
    // A composition's own edits replace only part of the text; what counts is where it started.
    if (!(e as InputEvent).isComposing) fresh = startingOver(statInput(e))
  }
  const onInput = (e: Event) => {
    const el = statInput(e)
    // Changing the text during an IME composition would break it.
    if (!el || (e as InputEvent).isComposing) return
    const startedOver = el === fresh
    fresh = null
    rewrite(el, startedOver)
  }
  // Chrome sends no `input` after this, so a composed backtick is taken here and the site is told.
  // Firefox does send one; it finds the backtick gone.
  const onCompositionEnd = (e: Event) => {
    const el = statInput(e)
    const startedOver = el === fresh
    fresh = null
    // Other composed text is left as it is.
    if (!el || !hasBacktick(el)) return
    rewrite(el, startedOver)
    el.dispatchEvent(new InputEvent('input', { bubbles: true }))
  }

  const listeners = {
    compositionstart: onCompositionStart,
    beforeinput: onBeforeInput,
    input: onInput,
    compositionend: onCompositionEnd,
  }
  for (const [type, listener] of Object.entries(listeners)) doc.addEventListener(type, listener, true)
  return () => {
    for (const [type, listener] of Object.entries(listeners)) doc.removeEventListener(type, listener, true)
  }
}
