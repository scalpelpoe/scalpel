import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import packageJson from '../../package.json'
import { launchScalpelE2E } from './helpers/electron'

const PLUGIN_ID = 'app-events-fixture'
const manifest = JSON.stringify({
  manifestVersion: 1,
  id: PLUGIN_ID,
  version: '1.0.0',
  name: 'App Events Fixture',
  description: 'app events e2e fixture',
  author: 'scalpel',
  scalpelMinVersion: '>=0.0.0',
})
const pluginSource = `export default function activate(ctx) {
  ctx.registerOverlay({ title: 'Fixture', mode: 'annotation' }, () => {
    window.heard = { version: ctx.scalpelVersion, events: [] }
    ctx.filter.onChange(() => window.heard.events.push('filter'))
    window.stopFirst = ctx.onAppEvent(() => {})
    window.stopSecond = ctx.onAppEvent((event) => window.heard.events.push(event))
  })
}`
const FILTER = [
  'Show # $type->currency $tier->t1',
  '\tBaseType == "Divine Orb" "Chaos Orb" "Exalted Orb"',
  '',
  'Show # $type->currency $tier->t2',
  '\tBaseType == "Orb of Alchemy"',
  '',
].join('\r\n')

test("a plugin's own overlay hears of a tier move, before the filter change it causes", async () => {
  const dir = await mkdtemp(join(tmpdir(), 'scalpel-app-events-'))
  const filterPath = join(dir, 'fixture.filter')
  await writeFile(filterPath, FILTER)
  const scalpel = await launchScalpelE2E({
    seedConfig: { onboardingCompleted: true, startInTray: false, poeVersion: 1, filterPath, reloadOnSave: false },
    seedFiles: {
      'plugins/installed.json': JSON.stringify([PLUGIN_ID]),
      [`plugins/${PLUGIN_ID}/manifest.json`]: manifest,
      [`plugins/${PLUGIN_ID}/plugin.js`]: pluginSource,
    },
  })
  try {
    const app = scalpel.window
    await expect.poll(() => app.evaluate(() => typeof window.api?.reloadFilter)).toBe('function')
    expect(await app.evaluate(() => window.api.reloadFilter())).toMatchObject({ ok: true })

    // The e2e app boots without overlays, so open the plugin's window ourselves.
    const opening = scalpel.app.waitForEvent('window')
    await scalpel.app.evaluate(
      async ({ BrowserWindow }, { out, pluginId }) => {
        const win = new BrowserWindow({
          webPreferences: { preload: `${out}/preload/index.js`, sandbox: false, contextIsolation: true },
        })
        await win.loadFile(`${out}/renderer/plugin-annotation-overlay.html`)
        win.webContents.send('plugin-overlay:init', pluginId)
      },
      { out: join(process.cwd(), 'out'), pluginId: PLUGIN_ID },
    )
    const overlay = await opening
    const heard = () =>
      overlay.evaluate(() => (window as unknown as { heard?: { version: string; events: unknown[] } }).heard)
    await expect.poll(heard).toEqual({ version: packageJson.version, events: [] })

    const move = (base: string) => app.evaluate((name) => window.api.moveItemTier(name, 0, 1, ''), base)
    const chaos = [{ type: 'tier-changed', baseTypes: ['Chaos Orb'], direction: 'down' }, 'filter']
    expect(await move('Chaos Orb')).toMatchObject({ ok: true })
    await expect.poll(async () => (await heard())?.events).toEqual(chaos)

    // One handler stopping, even twice, leaves the other one listening.
    await overlay.evaluate(() => {
      const { stopFirst } = window as unknown as { stopFirst: () => void }
      stopFirst()
      stopFirst()
    })
    expect(await move('Exalted Orb')).toMatchObject({ ok: true })
    await expect.poll(async () => (await heard())?.events.length).toBe(4)
  } finally {
    await scalpel.cleanup()
    await rm(dir, { recursive: true, force: true })
  }
})
