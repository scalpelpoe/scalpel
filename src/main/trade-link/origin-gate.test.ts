import { beforeEach, describe, expect, it, vi } from 'vitest'
import { DEV_EXTENSION_ID, STORE_EXTENSION_IDS } from '@shared/trade-link/origins'
import { createOriginGate, type OriginGate } from './origin-gate'

const FF = 'moz-extension://5ca1be1f-0000-4000-8000-00000000f1fe'
const FF2 = 'moz-extension://5ca1be1f-0000-4000-8000-00000000f1ff'

describe('createOriginGate', () => {
  let saved: string[]
  let answers: Array<(ok: boolean) => void>
  const ask = vi.fn(() => new Promise<boolean>((resolve) => answers.push(resolve)))
  let gate: OriginGate

  beforeEach(() => {
    saved = []
    answers = []
    ask.mockClear()
    gate = createOriginGate({ allowed: () => saved, remember: (o) => void saved.push(o), ask })
  })

  it('pinned ids pass without asking', async () => {
    for (const id of [DEV_EXTENSION_ID, ...STORE_EXTENSION_IDS])
      expect(await gate.check(`chrome-extension://${id}`)).toBe(true)
    expect(ask).not.toHaveBeenCalled()
  })

  it('a new Firefox install is asked about once and remembered', async () => {
    const first = gate.check(FF)
    answers[0](true)
    expect(await first).toBe(true)
    expect(saved).toEqual([FF])
    expect(await gate.check(FF)).toBe(true)
    expect(ask).toHaveBeenCalledOnce()
  })

  it('Deny is not asked again until the link is turned off and on', async () => {
    const first = gate.check(FF)
    answers[0](false)
    expect(await first).toBe(false)
    expect(await gate.check(FF)).toBe(false)
    expect(ask).toHaveBeenCalledOnce()
    expect(saved).toEqual([])

    gate.reset()
    void gate.check(FF)
    expect(ask).toHaveBeenCalledTimes(2)
  })

  it('two connections at once ask once and share the answer', async () => {
    const both = [gate.check(FF), gate.check(FF)]
    expect(ask).toHaveBeenCalledOnce()
    answers[0](true)
    expect(await Promise.all(both)).toEqual([true, true])
    expect(saved).toEqual([FF])
  })

  it('another install is refused while a question is open, and can ask afterwards', async () => {
    const first = gate.check(FF)
    expect(await gate.check(FF2)).toBe(false)
    expect(ask).toHaveBeenCalledOnce()
    answers[0](true)
    await first
    void gate.check(FF2)
    expect(ask).toHaveBeenCalledTimes(2)
  })

  it('web pages, other Chrome extensions and near misses are refused without asking', async () => {
    for (const o of [
      undefined,
      '',
      'null',
      'https://pathofexile2.com',
      `chrome-extension://${'a'.repeat(32)}`,
      'moz-extension://',
      `${FF}.evil.com`,
      `${FF}/`,
      `https://${FF}`,
      FF.toUpperCase(),
    ])
      expect(await gate.check(o), String(o)).toBe(false)
    expect(ask).not.toHaveBeenCalled()
  })

  it('a removed install is not asked about again this run', async () => {
    saved = [FF]
    expect(await gate.check(FF)).toBe(true)
    saved = []
    gate.deny(FF)
    expect(await gate.check(FF)).toBe(false)
    expect(ask).not.toHaveBeenCalled()
  })

  it('a question that fails counts as no answer: refused, and asked again next time', async () => {
    ask.mockRejectedValueOnce(new Error('no window'))
    expect(await gate.check(FF)).toBe(false)
    void gate.check(FF)
    expect(ask).toHaveBeenCalledTimes(2)
  })
})
