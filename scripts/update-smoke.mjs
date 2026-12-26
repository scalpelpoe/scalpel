#!/usr/bin/env node
// Exercise a real portable upgrade in an isolated profile. NSIS installation
// belongs on a fresh machine since it writes per-user registration and shortcuts.
// npm run test:update -- [--skip-build] [--channel=beta] [--keep] [--break-applier]
import { extractFile } from '@electron/asar'
import { _electron as electron } from '@playwright/test'
import assert from 'node:assert/strict'
import { execSync, execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { cpSync, createReadStream, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { dirname, join, normalize, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { setTimeout as sleep } from 'node:timers/promises'

assert.equal(process.platform, 'win32', 'The portable ZIP is a Windows target')
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const work = join(root, 'dist', 'update-smoke')
const install = join(work, 'old', 'win-unpacked')
const next = join(work, 'new')
const main = join(root, 'out/main/index.js')
const name = 'scalpel-update-smoke'
const profile = join(process.env.APPDATA, name)
const version = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).version
const base = 'http://127.0.0.1:45737'
const api = base + '/repos/scalpelpoe/scalpel/releases'
const arg = (flag) => process.argv.find((a) => a.startsWith('--' + flag + '='))?.split('=')[1]
const has = (flag) => process.argv.includes('--' + flag)
const channel = arg('channel') ?? 'stable'
const digest = (file) => createHash('sha256').update(readFileSync(file)).digest('hex')
const installedAsar = join(install, 'resources/app.asar')
const newAsar = join(next, 'win-unpacked/resources/app.asar')
const marker = join(profile, 'booted.json')

async function until(label, check, ms = 60000) {
  const deadline = Date.now() + ms
  while (Date.now() < deadline) {
    if (await check()) return
    await sleep(400)
  }
  throw Error('Timed out waiting for ' + label)
}

function pack(target, output, buildVersion) {
  execFileSync(
    process.execPath,
    [
      join(root, 'node_modules/electron-builder/cli.js'),
      '--win',
      target,
      '--x64',
      '--publish',
      'never',
      '--config.directories.output=' + output,
      '--config.extraMetadata.name=' + name,
      '--config.extraMetadata.version=' + buildVersion,
    ],
    { cwd: root, stdio: 'inherit' },
  )
}

function build() {
  if (!has('skip-build')) execSync('npm run build', { cwd: root, stdio: 'inherit' })
  const original = readFileSync(main, 'utf8')
  assert(original.includes('https://api.github.com/repos/scalpelpoe/scalpel/releases'))
  const bundle = original
    .replaceAll('https://api.github.com/repos/scalpelpoe/scalpel/releases', api)
    .replaceAll('https://github.com/scalpelpoe/scalpel', base)
  // The new process is launched by the updater and has no Playwright handle.
  // Have that fixture identify itself and exit after startup.
  const confirm = [
    'require("electron").app.whenReady().then(()=>setTimeout(()=>{',
    'const {app}=require("electron");',
    'require("node:fs").writeFileSync(require("node:path").join(app.getPath("userData"),"booted.json"),JSON.stringify({version:app.getVersion()}));',
    'app.quit()},3500))',
  ].join('\n')
  try {
    writeFileSync(main, bundle + '\n;' + confirm)
    pack('zip', next, version)
    if (has('break-applier')) assert(bundle.includes('detached: true'))
    writeFileSync(main, has('break-applier') ? bundle.replaceAll('detached: true', 'detached: false') : bundle)
    pack('dir', join(work, 'old'), '0.0.1-smoke')
  } finally {
    writeFileSync(main, original)
  }
  const override = arg('old-asar')
  if (override) {
    const file = resolve(override)
    const pkg = JSON.parse(extractFile(file, 'package.json').toString())
    assert.equal(pkg.productName ?? pkg.name, name)
    assert(extractFile(file, normalize(pkg.main)).includes(api))
    assert.equal(
      JSON.parse(readFileSync(join(dirname(file), 'manifest.json'), 'utf8')).electronVersion,
      JSON.parse(readFileSync(join(root, 'node_modules/electron/package.json'), 'utf8')).version,
    )
    cpSync(file, installedAsar)
    cpSync(file + '.unpacked', installedAsar + '.unpacked', { recursive: true })
  }
  for (const file of [installedAsar, newAsar]) {
    const pkg = JSON.parse(extractFile(file, 'package.json').toString())
    assert.equal(pkg.productName ?? pkg.name, name, 'isolated smoke profile')
  }
  assert.notEqual(digest(installedAsar), digest(newAsar))
}

function serve() {
  const zip = 'Scalpel-Portable.zip'
  const path = join(next, zip)
  const url = base + '/releases/download/v' + version + '/' + zip
  const release = {
    tag_name: 'v' + version,
    assets: [
      { name: 'latest.yml' },
      { name: zip, browser_download_url: url, digest: 'sha256:' + digest(path), size: statSync(path).size },
    ],
  }
  return createServer((req, res) => {
    const address = base + req.url
    if (address === api + '/latest') return res.end(JSON.stringify(release))
    if (address === api) return res.end(JSON.stringify([release]))
    if (address === url) return createReadStream(path).pipe(res)
    res.writeHead(404).end()
  }).listen(45737, '127.0.0.1')
}

build()
rmSync(profile, { recursive: true, force: true })
mkdirSync(profile, { recursive: true })
writeFileSync(
  join(profile, 'config.json'),
  JSON.stringify({ onboardingCompleted: true, startInTray: false, updateChannel: channel, poeVersion: 1 }),
)
const server = serve()
let old
try {
  old = await electron.launch({ executablePath: join(install, 'Scalpel.exe') })
  const processHandle = old.process()
  let page
  await until('update offer', async () => {
    for (const win of old.windows()) {
      if (
        (await win.evaluate(async () => (await window.api?.getUpdateState())?.updateVersion).catch(() => null)) ===
        version
      ) {
        page = win
        return true
      }
    }
  })
  await page.evaluate(() => window.api.downloadUpdate())
  assert.equal(await page.evaluate(async () => (await window.api.getUpdateState()).updateReady), true)
  page.evaluate(() => window.api.installUpdate()).catch(() => {})
  await until('original app exit', () => processHandle.exitCode !== null)
  old = null
  await until('updated app startup', () => existsSync(marker))
  assert.equal(JSON.parse(readFileSync(marker, 'utf8')).version, version)
  assert.equal(digest(installedAsar), digest(newAsar))
  console.log('UPDATE SMOKE PASSED')
} finally {
  await old?.close().catch(() => {})
  server.close()
  if (!has('keep')) {
    await sleep(1000)
    for (const folder of [work, profile])
      rmSync(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 400 })
  }
}
