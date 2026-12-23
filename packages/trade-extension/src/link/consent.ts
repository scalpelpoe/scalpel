/// <reference types="chrome" />

// Firefox only. Mozilla wants a user's OK before an add-on passes page data to another program, even one on
// the same computer. The link stays off until then.

/** `data_collection` is Firefox's own key, so Chrome's types don't know it. */
const LINK_DATA = { data_collection: ['websiteContent'] } as chrome.permissions.Permissions

export const hasLinkConsent = (): Promise<boolean> => chrome.permissions.contains(LINK_DATA)

/** Opens Firefox's own question. Only works straight from a click. */
export const askLinkConsent = (): Promise<boolean> => chrome.permissions.request(LINK_DATA)
