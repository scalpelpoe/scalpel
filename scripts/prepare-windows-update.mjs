// Run after electron-builder. Old versions hard-code both asset names and decide
// whether to replace Electron solely from manifest.json. Only ever serve them
// the last compatible 32.3.3 application, without a native ZIP under the old name.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { copyFileSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { compareVersions } from '../src/shared/version-match.ts'

const json = (file) => JSON.parse(readFileSync(file, 'utf8'))
const digest = (file) => {
  const bytes = readFileSync(file)
  return { size: bytes.length, sha512: createHash('sha512').update(bytes).digest('base64') }
}
const dist = process.argv[2] ?? 'dist'
const version = process.argv[3] ?? json('package.json').version
const dir = join(dist, `v${version}`)
const current = json(join(dir, 'manifest-v2.json'))
assert.equal(current.version, version)
assert.equal(current.electronVersion, json('node_modules/electron/package.json').version)
if (process.env.GITHUB_REF_TYPE === 'tag') assert.equal(process.env.GITHUB_REF_NAME, `v${version}`)
current.windows = {
  installer: digest(join(dist, 'Scalpel-Setup.exe')),
  portable: digest(join(dist, 'Scalpel-Portable.zip')),
}

const app = join(dir, 'app.asar')
const zip = join(dir, 'app.asar.unpacked.zip')
assert.equal(digest(app).sha512, current.asarSha512)
assert.equal(digest(zip).sha512, current.unpackedSha512)
renameSync(zip, join(dir, 'app-v2.asar.unpacked.zip'))
current.unpackedUrl = `v${version}/app-v2.asar.unpacked.zip`

let legacy
if (current.electronVersion === '32.3.3') {
  legacy = {
    bridge: true, version, electronVersion: current.electronVersion,
    nativeModules: current.nativeModules, asarSha512: current.asarSha512, asarSize: current.asarSize,
    asarUrl: current.asarUrl,
    brickedReleases: ['<1.1.0'],
    brickedMessage: 'Please update from GitHub Releases. On Windows run Scalpel-Setup.exe or extract the portable ZIP.',
  }
} else {
  // The latest stable release carries the same bridge even after the first migration.
  // Never publish Electron 45 under the names understood by the original updater.
  legacy = json(join(dist, 'bridge', 'manifest.json'))
  assert.equal(legacy.bridge, true, 'Publish the stable Electron 32 bridge before changing runtimes')
  assert.equal(legacy.electronVersion, '32.3.3')
  assert.match(legacy.version, /^\d+\.\d+\.\d+$/)
  assert(compareVersions(legacy.version, '1.1.1-rc1') > 0 && compareVersions(version, legacy.version) > 0)
  renameSync(app, join(dir, 'app-v2.asar'))
  current.asarUrl = `v${version}/app-v2.asar`
  copyFileSync(join(dist, 'bridge', 'app.asar'), app)
  legacy.continueTo = version
}
// Omitting the legacy ZIP is safe only while the bridge can reuse the native
// modules in the two published 32.3.3 clients.
assert.deepEqual(legacy.nativeModules, {
  'electron-overlay-window': '4.1.0',
  'uiohook-napi': '1.5.4',
  '@coooookies/windows-smtc-monitor': '1.0.12',
  koffi: '3.1.6',
})
assert.equal(digest(app).sha512, legacy.asarSha512)
writeFileSync(join(dir, 'manifest.json'), JSON.stringify(legacy, null, 2))
writeFileSync(join(dir, 'manifest-v2.json'), JSON.stringify(current, null, 2))
