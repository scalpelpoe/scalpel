/** Pick the release for a list-based channel (beta/experimental) from the full
 *  GitHub releases list (newest-first). Experimental takes the newest installable
 *  release of any kind; beta excludes `-exp`-tagged builds so experimental-only
 *  releases never reach beta users. */
export function selectListRelease<T extends { tag_name: string; assets: Array<{ name: string }> }>(
  channel: 'beta' | 'experimental',
  releases: T[],
  requiredAsset = 'latest.yml',
): T | undefined {
  return releases.find(
    (r) =>
      r.assets.some((asset) => asset.name === requiredAsset) &&
      (channel === 'experimental' || !/-exp/i.test(r.tag_name)),
  )
}
