import { describe, expect, it } from 'vitest'
import { grantedSkillSockets } from './granted-skill-sockets'

// Shapes captured from the live trade2 API on 2026-12-29.
const skill = (text: string) => ({ name: 'Grants Skill', values: [[text, 25]] })
const gem = (typeLine: string, sockets?: number) => ({
  typeLine,
  frameTypeId: 'Gem',
  ...(sockets ? { gemSockets: Array(sockets).fill('W') } : {}),
})
const rune = (socket: number) => ({ typeLine: 'Greater Iron Rune', frameTypeId: 'Currency', socket })

describe('grantedSkillSockets', () => {
  it('counts the sockets of the granted gem', () => {
    const item = { grantedSkills: [skill('Level 16 Shadow Illusion')], socketedItems: [gem('Shadow Illusion', 4)] }
    expect(grantedSkillSockets(item)).toEqual([4])
  })

  it('pairs skills by order, so a gem with another name still counts', () => {
    const item = {
      grantedSkills: [skill('Spear Throw'), skill('Level 17 Skeletal Warrior Minion')],
      socketedItems: [gem('Spear Throw'), gem('Skeletal Warrior', 4)],
    }
    expect(grantedSkillSockets(item)).toEqual([0, 4])
  })

  it('leaves socketed runes out', () => {
    const item = { grantedSkills: [skill('Raise Shield')], socketedItems: [rune(0), rune(1), gem('Raise Shield')] }
    expect(grantedSkillSockets(item)).toEqual([0])
  })

  it('gives nothing when the skills and gems do not pair up', () => {
    expect(
      grantedSkillSockets({ grantedSkills: [skill('Level 5 A'), skill('Level 5 B')], socketedItems: [gem('A', 2)] }),
    ).toEqual([])
    expect(grantedSkillSockets({ grantedSkills: [skill('Level 5 A')] })).toEqual([])
    expect(grantedSkillSockets({ socketedItems: [rune(0)] })).toEqual([])
    expect(grantedSkillSockets({ grantedSkills: [skill('Level 5 A')], socketedItems: [null] })).toEqual([])
  })
})
