// @vitest-environment jsdom
import { act, fireEvent, render, screen } from '@testing-library/react'
import type { RuntimeSettings } from '@shared/types'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { PriceCheckTab } from './PriceCheckTab'

const LINK = 'Connect to the Scalpel Trade browser extension'
const NOTIFY = 'Show live search notifications in game'
const SOUND = 'Play a sound for a new live listing'

const update = vi.fn()

async function renderTab(over: Partial<RuntimeSettings> = {}) {
  render(
    <PriceCheckTab
      settings={{ poeVersion: 1, priceCheckHotkey: '', ...over } as unknown as RuntimeSettings}
      update={update}
      updateProfile={vi.fn(async () => {})}
      tryHotkey={() => true}
    />,
  )
  // Let the login check resolve.
  await act(async () => {})
}

const toggle = (label: string): HTMLElement =>
  screen.getByText(label).closest('section')!.querySelector<HTMLElement>('[role="button"]')!
const isDisabled = (label: string): boolean => toggle(label).getAttribute('aria-disabled') === 'true'
const volume = (): HTMLInputElement => screen.getByRole('slider', { name: 'Volume' })

beforeEach(() => {
  update.mockClear()
  ;(window as unknown as { api: unknown }).api = {
    poeCheckAuth: vi.fn(async () => ({ loggedIn: false })),
  }
})

describe('PriceCheckTab live notifications', () => {
  it('are on by default, right under the link toggle', async () => {
    await renderTab()
    const labels = [...document.querySelectorAll('label')].map((l) => l.textContent)
    expect(labels.slice(-4)).toEqual([LINK, NOTIFY, SOUND, 'Volume'])
    expect([NOTIFY, SOUND].map(isDisabled)).toEqual([false, false])
    expect(toggle(NOTIFY).textContent).toBe('Yes')
    expect(toggle(SOUND).textContent).toBe('Yes')
    expect(volume().disabled).toBe(false)
    expect(volume().value).toBe('50')
  })

  it('the three settings are disabled while the link is off', async () => {
    await renderTab({ tradeLinkEnabled: false })
    expect([LINK, NOTIFY, SOUND].map(isDisabled)).toEqual([false, true, true])
    expect(volume().disabled).toBe(true)
  })

  it('sound and volume are disabled while notifications are off', async () => {
    await renderTab({ liveNotifyEnabled: false })
    expect([NOTIFY, SOUND].map(isDisabled)).toEqual([false, true])
    expect(volume().disabled).toBe(true)
  })

  it('volume is disabled while the sound is off', async () => {
    await renderTab({ liveNotifySound: false })
    expect(isDisabled(SOUND)).toBe(false)
    expect(volume().disabled).toBe(true)
  })

  it('writes the toggles, and nothing while they are disabled', async () => {
    await renderTab({ liveNotifyEnabled: false })
    fireEvent.click(toggle(SOUND))
    fireEvent.click(toggle(SOUND).querySelector('.w-7')!)
    expect(update).not.toHaveBeenCalled()
    fireEvent.click(toggle(NOTIFY))
    expect(update).toHaveBeenCalledWith('liveNotifyEnabled', true)
  })

  it('volume writes 0-100', async () => {
    await renderTab({ liveNotifyVolume: 30 })
    expect([volume().min, volume().max]).toEqual(['0', '100'])
    fireEvent.change(volume(), { target: { value: '100' } })
    expect(update).toHaveBeenLastCalledWith('liveNotifyVolume', 100)
    fireEvent.change(volume(), { target: { value: '0' } })
    expect(update).toHaveBeenLastCalledWith('liveNotifyVolume', 0)
  })
})
