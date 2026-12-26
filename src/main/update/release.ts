import { GITHUB_RELEASES_API, GITHUB_REPO_URL } from '@shared/endpoints'
import type { InstallManifest } from '@shared/contracts/updates'
import type { ReleaseAsset } from './portable'
import { selectListRelease } from './select-release'

export const APPIMAGE = 'Scalpel.AppImage'
export const versionPattern = /^\d+\.\d+\.\d+(?:-[\w.-]+)?$/
type Release = { tag_name: string; assets: ReleaseAsset[] }

export function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

async function fetchJson(url: string, signal: AbortSignal): Promise<unknown> {
  const res = await fetch(url, {
    signal,
    headers: { 'Cache-Control': 'no-cache', 'User-Agent': 'Scalpel-Updater', Accept: 'application/json' },
  })
  if (!res.ok) throw new Error('HTTP ' + res.status + ' fetching ' + url)
  return res.json()
}

function parseRelease(value: unknown): Release {
  if (!record(value) || typeof value.tag_name !== 'string' || !Array.isArray(value.assets)) {
    throw new Error('Invalid release')
  }
  const assets = value.assets.map((a: unknown) => {
    if (!record(a) || typeof a.name !== 'string' || typeof a.browser_download_url !== 'string') {
      throw new Error('Invalid release asset')
    }
    return {
      name: a.name,
      browser_download_url: a.browser_download_url,
      size: typeof a.size === 'number' ? a.size : 0,
      digest: typeof a.digest === 'string' ? a.digest : undefined,
    }
  })
  return { tag_name: value.tag_name, assets }
}

function advisory(value: unknown): Pick<InstallManifest, 'brickedReleases' | 'brickedMessage'> {
  if (!record(value)) throw new Error('Invalid update advisory')
  const { brickedReleases, brickedMessage } = value
  if (
    brickedReleases !== undefined &&
    (!Array.isArray(brickedReleases) || !brickedReleases.every((v) => typeof v === 'string' && v.length <= 100))
  )
    throw new Error('Invalid release rules')
  if (brickedMessage !== undefined && (typeof brickedMessage !== 'string' || brickedMessage.length > 2048)) {
    throw new Error('Invalid advisory message')
  }
  return { brickedReleases, brickedMessage }
}

export async function getRelease(channel: string, signal: AbortSignal) {
  const required =
    process.platform === 'darwin' ? 'Scalpel-arm64.dmg' : process.platform === 'linux' ? APPIMAGE : 'latest.yml'
  let release: Release | undefined
  if (channel === 'beta' || channel === 'experimental') {
    const list = await fetchJson(GITHUB_RELEASES_API.replace('/latest', ''), signal)
    if (!Array.isArray(list)) throw new Error('Invalid releases list')
    release = selectListRelease(channel, list.map(parseRelease), required)
  } else {
    release = parseRelease(await fetchJson(GITHUB_RELEASES_API, signal))
  }
  if (!release || !release.assets.some((a) => a.name === required)) return
  const version = release.tag_name.slice(1)
  if (!release.tag_name.startsWith('v') || !versionPattern.test(version)) return
  const url = GITHUB_REPO_URL + '/releases/download/v' + version + '/'
  const assets = release.assets.filter((a) => a.browser_download_url === url + a.name)
  const manifest = assets.find((a) => a.name === 'manifest.json')
  if (release.assets.some((a) => a.name === 'manifest.json') && !manifest)
    throw new Error('Invalid release manifest URL')
  const rules = manifest ? advisory(await fetchJson(manifest.browser_download_url, signal)) : {}
  return { version, url, assets, ...rules }
}
