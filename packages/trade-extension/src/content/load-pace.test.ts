// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { LOAD_GAP_MS, startLoadPace } from './load-pace'

let pace: ReturnType<typeof startLoadPace>
let top = 500
/** The site's own listener. */
const site = vi.fn()

beforeEach(() => {
  vi.useFakeTimers()
  document.body.innerHTML = '<div id="list"></div><button class="load-more-btn"></button>'
  const button = document.querySelector('button')!
  button.getBoundingClientRect = () => ({ top }) as DOMRect
  top = 500
  site.mockClear()
  document.addEventListener('scroll', site)
  pace = startLoadPace(document)
})
afterEach(() => {
  pace.stop()
  document.removeEventListener('scroll', site)
  vi.useRealTimers()
})

const scroll = () => document.dispatchEvent(new Event('scroll'))

it('leaves scrolling alone until the site has loaded listings', () => {
  scroll()
  expect(site).toHaveBeenCalledTimes(1)
})

it('holds scrolls back after a batch, then hands over one', () => {
  pace.answered(null)
  for (let i = 0; i < 5; i++) scroll()
  vi.advanceTimersByTime(LOAD_GAP_MS - 1)
  expect(site).not.toHaveBeenCalled()
  vi.advanceTimersByTime(1)
  expect(site).toHaveBeenCalledTimes(1)
  scroll()
  expect(site).toHaveBeenCalledTimes(2)
})

it('sends no scroll of its own when there was none', () => {
  pace.answered(null)
  vi.advanceTimersByTime(LOAD_GAP_MS * 5)
  expect(site).not.toHaveBeenCalled()
})

it('lets through what loads nothing: the button is further down, or another element scrolls', () => {
  pace.answered(null)
  document.querySelector('#list')!.dispatchEvent(new Event('scroll', { bubbles: true }))
  expect(site).toHaveBeenCalledTimes(1)
  top = window.innerHeight + 1
  scroll()
  expect(site).toHaveBeenCalledTimes(2)
  // The site loads for a button above the screen, too.
  top = -50
  scroll()
  expect(site).toHaveBeenCalledTimes(2)
})

it('holds scrolls for the whole wait after a 429, and hands none over by itself', () => {
  pace.answered(null)
  scroll()
  pace.answered(10)
  // An answer to an older request must not shorten the wait.
  pace.answered(null)
  scroll()
  vi.advanceTimersByTime(9_999)
  scroll()
  expect(site).not.toHaveBeenCalled()
  vi.advanceTimersByTime(60_000)
  expect(site).not.toHaveBeenCalled()
  scroll()
  expect(site).toHaveBeenCalledTimes(1)
})

it('stops', () => {
  pace.answered(10)
  pace.stop()
  scroll()
  expect(site).toHaveBeenCalledTimes(1)
})
