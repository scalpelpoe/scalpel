// React-free and tiny: the content script and the background both import this.

/** Content -> background: "the selector table you hold" (cached or verified remote, else bundled). */
export interface GetSelectorsMessage {
  type: 'getSelectors'
}

export const isGetSelectors = (m: unknown): m is GetSelectorsMessage =>
  typeof m === 'object' && m !== null && (m as { type?: unknown }).type === 'getSelectors'

/**
 * Asks the background for the selector table. The reply is untrusted shape-wise: the caller
 * validates it (`parseSelectorTable`) and keeps the bundled table when it is not usable.
 */
export async function requestSelectors(send: (m: GetSelectorsMessage) => Promise<unknown>): Promise<unknown> {
  return send({ type: 'getSelectors' })
}
