/** The "+ Add Stat Filter" search box (a Vue multiselect, same markup on every trade site; see test/fixtures). */
const STAT_INPUT = '.multiselect.filter-select-mutate input.multiselect__input'

const statInput = (e: Event): HTMLInputElement | null => {
  const el = e.target as Element | null
  return el?.matches?.(STAT_INPUT) ? (el as HTMLInputElement) : null
}

/**
 * Puts a `~` (the site's fuzzy search) in front of a new stat search. It only acts on an edit that
 * starts the text over (an empty box, or all of it replaced), so a `~` the user deletes stays deleted.
 * Listens in the capture phase: the value changes before the site's own input handler reads it.
 * Returns the stop function.
 */
export function startFuzzyStats(doc: Document, isOn: () => boolean): () => void {
  let fresh: HTMLInputElement | null = null
  const onBeforeInput = (e: Event) => {
    const el = statInput(e)
    fresh = el && el.selectionStart === 0 && el.selectionEnd === el.value.length ? el : null
  }
  const onInput = (e: Event) => {
    const el = statInput(e)
    // Changing the text during an IME composition would break it.
    if (!el || el !== fresh || (e as InputEvent).isComposing) return
    fresh = null
    if (!isOn() || el.value === '' || el.value.startsWith('~')) return
    el.value = `~${el.value}`
    el.setSelectionRange(el.value.length, el.value.length)
  }
  doc.addEventListener('beforeinput', onBeforeInput, true)
  doc.addEventListener('input', onInput, true)
  return () => {
    doc.removeEventListener('beforeinput', onBeforeInput, true)
    doc.removeEventListener('input', onInput, true)
  }
}
