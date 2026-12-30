import { FORM_ANSWER_EVENT, FORM_ASK_EVENT, type FormAnswer, type FormAsk } from '../page/messages'
import { field } from '../page/vue'

const isString = (id: unknown): id is string => typeof id === 'string'

/** Asks the page script about the site's search form, or to change it. Null when the form can't be used. */
export function askForm(doc: Document, ask: FormAsk): FormAnswer | null {
  let answer: FormAnswer | null = null
  const onAnswer = (event: Event) => {
    try {
      const data: unknown = JSON.parse((event as CustomEvent<string>).detail)
      const on = field(data, 'on')
      const not = field(data, 'not')
      if (Array.isArray(on) && Array.isArray(not))
        answer = { on: on.filter(isString), not: not.filter(isString), known: field(data, 'known') === true }
    } catch {
      // the page can send anything
    }
  }
  doc.addEventListener(FORM_ANSWER_EVENT, onAnswer)
  try {
    doc.dispatchEvent(new CustomEvent(FORM_ASK_EVENT, { detail: JSON.stringify(ask) }))
  } finally {
    doc.removeEventListener(FORM_ANSWER_EVENT, onAnswer)
  }
  return answer
}
