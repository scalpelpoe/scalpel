import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createDownloader, requestHeaders } from './download.mjs'

const URL_OF_MODS = 'https://repoe-fork.github.io/mods.min.json'
const SITE = 'https://www.pathofexile.com/api/trade2/data/stats'

describe('requestHeaders', () => {
  it('gives the token to the API of GitHub and to nothing else', () => {
    expect(requestHeaders('https://api.github.com/repos/a/b', 'T')).toMatchObject({ Authorization: 'Bearer T' })
    for (const url of ['https://raw.githubusercontent.com/a', URL_OF_MODS, SITE]) {
      expect(requestHeaders(url, 'T')).not.toHaveProperty('Authorization')
    }
    expect(requestHeaders('https://api.github.com/repos/a/b')).not.toHaveProperty('Authorization')
  })
})

describe('createDownloader', () => {
  const START = new Date('2026-12-28T06:37:00Z')
  beforeEach(() => vi.useFakeTimers({ now: START }))
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  const status = (code, headers) => () => new Response('', { status: code, headers })
  const body = (text) => () => new Response(text)
  const fails = (error) => () => Promise.reject(error)
  const halfABody = () => ({ ok: true, text: fails(new TypeError('terminated')) })

  /** Downloads once, with these answers in turn: the text or the error, and the second of each request. */
  async function download(answers, options) {
    vi.setSystemTime(START)
    const at = []
    const fetch = vi.fn(async () => {
      at.push((Date.now() - START) / 1000)
      const next = answers[at.length - 1]
      if (!next) throw new Error('One request too many')
      return next()
    })
    vi.stubGlobal('fetch', fetch)
    const result = createDownloader()(URL_OF_MODS, options).then(
      (text) => ({ text }),
      (error) => ({ error }),
    )
    await vi.runAllTimersAsync()
    return { ...(await result), at }
  }

  it('takes the first answer', async () => {
    expect(await download([body('A')])).toEqual({ text: 'A', at: [0] })
  })

  it.each([
    ['a server error', status(503)],
    ['too many requests', status(429)],
    ['a network error', fails(new TypeError('fetch failed'))],
    ['a timeout', fails(new DOMException('The operation was aborted due to timeout', 'TimeoutError'))],
    ['an answer that breaks off', halfABody],
  ])('tries three times after %s, and waits longer each time', async (_, answer) => {
    expect(await download([answer, body('A')])).toEqual({ text: 'A', at: [0, 2] })
    expect(await download([answer, answer, body('A')])).toEqual({ text: 'A', at: [0, 2, 12] })
    const { error, at } = await download([answer, answer, answer])
    expect(at).toEqual([0, 2, 12])
    expect(error.message).toContain(URL_OF_MODS)
    expect(error.isTemporary).toBe(true)
  })

  it.each([404, 403, 410, 400])('takes HTTP %s for an answer, and asks once', async (code) => {
    const { error, at } = await download([status(code)])
    expect(at).toEqual([0])
    expect(error.message).toBe(`HTTP ${code} for ${URL_OF_MODS}`)
    expect(error.isTemporary).toBe(false)
  })

  it.each([
    ['seconds', '30', 30],
    ['a date', 'Mon, 28 Dec 2026 06:37:45 GMT', 45],
    ['over a minute', '3600', 60],
    ['less than the usual wait', '0', 2],
    ['a date that is over', 'Mon, 28 Dec 2026 06:00:00 GMT', 2],
    ['something else', 'soon', 2],
  ])('waits as long as Retry-After says, up to a minute: %s', async (_, value, seconds) => {
    for (const code of [429, 503]) {
      const { at } = await download([status(code, { 'Retry-After': value }), body('A')])
      expect(at).toEqual([0, seconds])
    }
  })

  it('takes a refusal for an answer where the caller has something else, and still tries again after an error', async () => {
    const once = await download([status(429, { 'Retry-After': '1' })], { takesRefusal: true })
    expect(once).toMatchObject({ at: [0], error: { message: `HTTP 429 for ${URL_OF_MODS}` } })
    expect((await download([status(502), body('A')], { takesRefusal: true })).at).toEqual([0, 2])
  })
})
