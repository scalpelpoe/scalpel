import { m } from '@shared/paraglide/messages.js'

/** Whether a result belongs to the logged-in player. Compares the full trade account name:
 *  two sellers can share everything before the #1234. */
export function isOwnListing(seller: string, ownAccount: string | undefined): boolean {
  const own = ownAccount?.trim().toLowerCase()
  return !!own && seller.trim().toLowerCase() === own
}

/** Marks the logged-in player's own listing among the results. */
export function OwnListingPill(): JSX.Element {
  return (
    <span className="shrink-0 rounded-full bg-[color:color-mix(in_srgb,var(--accent)_22%,transparent)] px-[6px] text-[10px] font-semibold text-accent">
      {m.trade_own_listing()}
    </span>
  )
}
