import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { compareVersions, findBrickedMatch } from '../src/shared/version-match.ts'

const { version } = JSON.parse(readFileSync('package.json', 'utf8'))
const { version: electronVersion } = JSON.parse(readFileSync('node_modules/electron/package.json', 'utf8'))
const dir = process.argv[2] ?? join('dist', `v${version}`)
const sha512 = (p) => createHash('sha512').update(readFileSync(p)).digest('base64')

// The shipped clients display an advisory first, then independently compare
// versions. The notice must also prevent the old updater offering an ASAR.
const legacy = JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8'))
const current = JSON.parse(readFileSync(join(dir, 'manifest-v2.json'), 'utf8'))
for (const installed of ['1.1.0', '1.1.1-rc1']) {
  assert(findBrickedMatch(legacy.brickedReleases, installed), `v${installed} displays the installer notice`)
  assert(compareVersions(legacy.version, installed) <= 0, `v${installed} cannot stage the new ASAR`)
}
assert(legacy.brickedMessage.includes('Scalpel-Setup.exe'), 'notice names the installer')
if (current.version.includes('-')) assert(legacy.brickedMessage.includes(current.version), 'notice names the prerelease')
assert(current.electronVersion === electronVersion, 'v2 targets the packaged Electron runtime')
assert(current.asarSha512 === sha512(join(dir, 'app.asar')), 'v2 ASAR hash matches')
assert(current.unpackedSha512 === sha512(join(dir, 'app.asar.unpacked.zip')), 'v2 native archive hash matches')
