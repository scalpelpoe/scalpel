/** The unpacked build's fixed id, from the manifest `key` (DEV_MANIFEST_KEY) in manifest-config.ts. */
export const DEV_EXTENSION_ID = 'hogiikcobbfloffamjheeefggopahlmd'

/** The ids the stores gave the extension. Chrome Web Store only so far. */
export const STORE_EXTENSION_IDS: readonly string[] = ['cmfpimncnhihbfadlhibckbkoalohhna']

const PINNED = new Set([DEV_EXTENSION_ID, ...STORE_EXTENSION_IDS].map((id) => `chrome-extension://${id}`))

/** True only for an exact `chrome-extension://<pinned id>` origin. */
export function isPinnedOrigin(origin: string | undefined): boolean {
  return origin !== undefined && PINNED.has(origin)
}
