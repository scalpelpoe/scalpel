/** Thrown by main when the trade API refuses a search as too complex for a guest. IPC keeps only an error's
 *  message, so the price check compares against this to show a login card in place of the text. */
export const TRADE_TOO_COMPLEX_ERROR =
  'This trade is too complicated for the API unless you are logged in. Blame Greg. Log in.'
