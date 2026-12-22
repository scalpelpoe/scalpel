import type { Game } from './location'

// React-free and tiny: the content script and the background both import this.

/** Content -> background: "a search for what this bookmark title names", or null. */
export interface RebuildQueryMessage {
  type: 'rebuildQuery'
  game: Game
  title: string
}

export const isRebuildQuery = (m: unknown): m is RebuildQueryMessage => {
  if (typeof m !== 'object' || m === null) return false
  const r = m as Record<string, unknown>
  return r.type === 'rebuildQuery' && (r.game === 'poe1' || r.game === 'poe2') && typeof r.title === 'string'
}

export async function requestRebuild(
  send: (m: RebuildQueryMessage) => Promise<unknown>,
  game: Game,
  title: string,
): Promise<unknown> {
  return send({ type: 'rebuildQuery', game, title })
}
