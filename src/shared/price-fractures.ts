interface FractureRow {
  id: string
  type: string
  enabled: boolean
  /** Set on the Fractured chip while it follows the fractured rows. Cycling it by hand turns that off. */
  autoFracture?: boolean
  chipState?: string
}

/** Point the Fractured chip at what is being searched: yes with a fractured row ticked, else any.
 *  Leaves it alone once the player has set it, so they can still price any fractured base. */
export function syncFractureChip<T extends FractureRow>(rows: T[]): T[] {
  const chip = rows.find((f) => f.id === 'misc.fractured' && f.autoFracture)
  if (!chip) return rows
  const chipState = rows.some((f) => f.type === 'fractured' && f.enabled) ? 'yes' : undefined
  if (chip.chipState === chipState) return rows
  return rows.map((f) => (f === chip ? { ...f, chipState } : f))
}
