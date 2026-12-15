/** Outcome of an overlay "Travel to Hideout" / "Whisper" click. `in-demand` is GGG
 *  holding a popular instant-buyout listing: clicking again confirms the request, the
 *  same second click the trade site asks for. */
export type TradeActionResult = { status: 'success' } | { status: 'in-demand' } | { status: 'failed'; message: string }
