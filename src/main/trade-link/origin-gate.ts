import { isFirefoxOrigin, isPinnedOrigin } from '@shared/trade-link/origins'

export interface OriginGate {
  /** Whether this origin may link. Asks the user about a Firefox install it hasn't seen. */
  check(origin: string | undefined): boolean | Promise<boolean>
  /** Refuses this origin without asking until `reset`. */
  deny(origin: string): void
  /** Forgets every Deny. */
  reset(): void
}

/**
 * Chrome's extension ids are fixed, so those are pinned. Firefox makes up an id per install, so the
 * user allows each one once. One question at a time: any Firefox extension can knock here, and it
 * must not be able to stack up windows.
 */
export function createOriginGate(deps: {
  allowed(): readonly string[]
  remember(origin: string): void
  ask(): Promise<boolean>
}): OriginGate {
  const denied = new Set<string>()
  let open: { origin: string; answer: Promise<boolean> } | null = null

  async function askAbout(origin: string): Promise<boolean> {
    try {
      const ok = await deps.ask()
      if (ok) deps.remember(origin)
      else denied.add(origin)
      return ok
    } catch (err) {
      console.error('[trade-link] could not ask about a new browser', err)
      return false
    } finally {
      open = null
    }
  }

  return {
    check(origin) {
      if (isPinnedOrigin(origin)) return true
      if (!isFirefoxOrigin(origin)) return false
      if (deps.allowed().includes(origin)) return true
      if (denied.has(origin)) return false
      if (open) return open.origin === origin ? open.answer : false
      const answer = askAbout(origin)
      open = { origin, answer }
      return answer
    },
    deny: (origin) => void denied.add(origin),
    reset: () => denied.clear(),
  }
}
