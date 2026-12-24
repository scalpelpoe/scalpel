import { describe, expect, it } from 'vitest'
import { playerScale } from './use-player-scale'

describe('playerScale', () => {
  it('grows the panel with the player, and the cards more gently', () => {
    expect(playerScale(480)).toEqual({ panel: 0.76, card: 0.9 })
    expect(playerScale(720)).toEqual({ panel: 1.2, card: 1 })
    expect(playerScale(1080)).toEqual({ panel: 1.8, card: 1.36 })
    expect(playerScale(1440)).toEqual({ panel: 2.4, card: 1.72 })
  })

  it('stops at both ends', () => {
    expect(playerScale(200)).toEqual(playerScale(475))
    expect(playerScale(2160)).toEqual(playerScale(1440))
  })
})
