const ROUND = [
  2, 3, 5, 10, 15, 20, 25, 30, 40, 50, 75, 100, 150, 200, 300, 400, 500, 750, 1000, 1500, 2000, 3000, 5000, 10000,
]

/**
 * The sizes a stack range can be split at, smallest first. A short range offers
 * every size. A longer one offers round numbers, plus the stack in hand.
 */
export function splitSizes(min: number, max: number, held: number): number[] {
  if (max - min <= 20) return Array.from({ length: Math.max(0, max - min) }, (_, i) => min + 1 + i)
  const inside = (n: number): boolean => n > min && n <= max
  // An open range has no end to aim at, so it offers the next few steps up.
  const round = ROUND.filter(inside).slice(0, max === Infinity ? 7 : undefined)
  return [...new Set([...round, ...(inside(held) ? [held] : [])])].sort((a, b) => a - b)
}
