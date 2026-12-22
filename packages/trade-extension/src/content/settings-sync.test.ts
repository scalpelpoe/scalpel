import { describe, expect, it, vi } from 'vitest'
import { createSettingsStore } from '../settings/store'
import { createMemoryStorage } from '../storage/memory-kv'
import { syncEnhancerSettings } from './settings-sync'

async function setup() {
  const mem = createMemoryStorage()
  const settings = createSettingsStore({ kv: mem.kv, hub: mem.hub })
  await settings.hydrate()
  const onChange = vi.fn()
  syncEnhancerSettings(settings, onChange)
  return { settings, onChange }
}

describe('syncEnhancerSettings', () => {
  it('turning a feature off refreshes rows with nothing to prepare', async () => {
    const { settings, onChange } = await setup()
    settings.getState().update({ enhancers: { equivalentPricing: false } })
    expect(onChange).toHaveBeenCalledWith([])
  })

  it('turning a feature on names it, so its prepare (skipped while off) runs now', async () => {
    const { settings, onChange } = await setup()
    settings.getState().update({ enhancers: { equivalentPricing: false, tierBadges: false } })
    settings.getState().update({ enhancers: { equivalentPricing: true, tierBadges: true } })
    expect(onChange).toHaveBeenLastCalledWith(['equivalentPricing', 'tierBadges'])
  })

  it('ignores layout-only changes', async () => {
    const { settings, onChange } = await setup()
    settings.getState().update({ sidebarSide: 'left', sidebarWidth: 400 })
    expect(onChange).not.toHaveBeenCalled()
  })
})
