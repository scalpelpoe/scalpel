/** The unpacked build's fixed id, from the manifest `key` (DEV_MANIFEST_KEY) in manifest-config.ts. */
export const DEV_EXTENSION_ID = 'hogiikcobbfloffamjheeefggopahlmd'

/** The ids the stores gave the extension. Chrome Web Store only so far. */
export const STORE_EXTENSION_IDS: readonly string[] = ['cmfpimncnhihbfadlhibckbkoalohhna']

const PINNED = new Set([DEV_EXTENSION_ID, ...STORE_EXTENSION_IDS].map((id) => `chrome-extension://${id}`))

/** True only for an exact `chrome-extension://<pinned id>` origin. */
export function isPinnedOrigin(origin: string | undefined): boolean {
  return origin !== undefined && PINNED.has(origin)
}

/** An extension in Firefox, which gives every install its own random id. Any extension there has one. */
export function isFirefoxOrigin(origin: string | undefined): origin is string {
  return (
    origin !== undefined &&
    /^moz-extension:\/\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(origin)
  )
}
