// Only the original Windows clients need an app-only update. Reuse the
// packaged 32.3.3 ASAR and never give those clients an incompatible runtime.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { copyFileSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { compareVersions } from '../src/shared/version-match.ts'

const json = (file) => JSON.parse(readFileSync(file, 'utf8'))
const dist = process.argv[2] ?? 'dist'
const { version } = json('package.json')
const electronVersion = json('node_modules/electron/package.json').version
if (process.env.GITHUB_REF_TYPE === 'tag') assert.equal(process.env.GITHUB_REF_NAME, 'v' + version)
const app = join(dist, 'app.asar')
const digest = () => createHash('sha512').update(readFileSync(app)).digest('base64')
const modules = {
  'electron-overlay-window': '4.1.0',
  'uiohook-napi': '1.5.4',
  '@coooookies/windows-smtc-monitor': '1.0.12',
  koffi: '3.1.6',
}
let legacy
if (electronVersion === '32.3.3') {
  // The old updater keeps app.asar.unpacked. Its native dependencies must match.
  for (const [name, expected] of Object.entries(modules)) {
    assert.equal(json(join('node_modules', name, 'package.json')).version, expected, name)
  }
  copyFileSync(join(dist, 'win-unpacked/resources/app.asar'), app)
  legacy = {
    bridge: true,
    version,
    electronVersion,
    nativeModules: modules,
    asarSha512: digest(),
    asarSize: statSync(app).size,
    asarUrl: 'v' + version + '/app.asar',
  }
} else {
  legacy = json(join(dist, 'bridge/manifest.json'))
  assert.equal(legacy.bridge, true, 'Publish a stable Electron 32 bridge before changing runtimes')
  assert.equal(legacy.electronVersion, '32.3.3')
  assert.deepEqual(legacy.nativeModules, modules)
  assert.match(legacy.version, /^\d+\.\d+\.\d+$/)
  assert(compareVersions(legacy.version, '1.1.1-rc1') > 0 && compareVersions(version, legacy.version) > 0)
  copyFileSync(join(dist, 'bridge/app.asar'), app)
  assert.equal(digest(), legacy.asarSha512)
  legacy.continueTo = version
}
const advisory = json('bricked-releases.json')
// Oldest verified full migration from a published installer.
legacy.brickedReleases = ['<1.0.9', ...(advisory.brickedReleases ?? [])]
legacy.brickedMessage = advisory.brickedMessage ?? 'Please update from GitHub Releases.'
writeFileSync(join(dist, 'manifest.json'), JSON.stringify(legacy, null, 2))
