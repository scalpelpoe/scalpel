/** Turns a packaged path (`folder-icons/x.png`) into a loadable URL. Stories swap this out. */
let resolveAsset: (path: string) => string | null = (path) => {
  const rt = (globalThis as { chrome?: { runtime?: { getURL?: (p: string) => string } } }).chrome?.runtime
  return rt?.getURL ? rt.getURL(`/${path}`) : null
}

export const assetUrl = (path: string): string | null => resolveAsset(path)

/** The Scalpel logo, from the extension's own icon. */
export const logoUrl = (): string | null => resolveAsset('icon/32.png')

export function setAssetResolver(fn: (path: string) => string | null): void {
  resolveAsset = fn
}
