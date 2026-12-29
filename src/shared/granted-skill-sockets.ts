/** The parts of a trade listing's item that say how many support sockets its granted skills have. */
export interface GrantedSkillSource {
  grantedSkills?: unknown
  socketedItems?: unknown
}

interface SocketedEntry {
  frameTypeId?: unknown
  socket?: unknown
  gemSockets?: unknown
}

/**
 * Support gem sockets of each granted skill, in the order of `grantedSkills`; 0 for a skill that
 * takes no supports (Raise Shield, Spear Throw).
 *
 * The API lists each granted skill's gem in `socketedItems`, in the same order as the skills and
 * with no `socket` index (runes have one). They pair up by order because names can differ: "Skeletal
 * Warrior Minion" is granted by the gem "Skeletal Warrior". Different counts mean no safe pairing: [].
 */
export function grantedSkillSockets({ grantedSkills, socketedItems }: GrantedSkillSource): number[] {
  if (!Array.isArray(grantedSkills) || !Array.isArray(socketedItems)) return []
  const gems = (socketedItems as Array<SocketedEntry | null>).filter(
    (s) => s?.frameTypeId === 'Gem' && s.socket === undefined,
  )
  if (gems.length !== grantedSkills.length) return []
  return gems.map((g) => (Array.isArray(g?.gemSockets) ? g.gemSockets.length : 0))
}
