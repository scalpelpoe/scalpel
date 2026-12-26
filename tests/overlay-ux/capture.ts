import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { expect, test, type Locator } from '@playwright/test'

export async function capture(panel: Locator, name: string) {
  const body = await panel.screenshot({ scale: 'css', animations: 'disabled' })
  await test.info().attach(name, { body, contentType: 'image/png' })
  // Goldens are opt-in and local to the machine. Font rasterization varies
  // across platforms. A missing reference should fail until explicitly approved.
  if (process.env.OVERLAY_UX_SNAPSHOTS === '1') {
    expect.soft(body).toMatchSnapshot(name + '.png', { maxDiffPixelRatio: 0.005 })
  }
}

export async function inspect(userDataDir: string, name: string) {
  const executable = process.platform === 'win32' ? 'impeccable.exe' : 'impeccable'
  const installed = join(
    process.env.IMPECCABLE_HOME ?? join(homedir(), '.impeccable'),
    'codex-hooks',
    'bin',
    executable,
  )
  const engine = process.env.IMPECCABLE_BIN || (existsSync(installed) ? installed : executable)
  // Playwright allocates a loopback port per Electron process. Only attach to
  // the synthetic overlay in this test's fresh profile.
  const [port] = (await readFile(join(userDataDir, 'DevToolsActivePort'), 'utf8')).split(/\s/)
  if (!/^\d+$/.test(port)) throw new Error('Missing Electron debugging port')
  const result = await promisify(execFile)(
    engine,
    ['detect', '--cdp', port, '--target', '/renderer/index.html', '--json'],
    {
      windowsHide: true,
      timeout: 20000,
      maxBuffer: 8 * 1024 * 1024,
    },
  ).catch((error) => {
    // The CLI returns 2 for a scan with findings. Keep the full evidence.
    if (error.code === 'ENOENT' && engine === executable && !process.env.IMPECCABLE_BIN) return null
    if (error.code === 2 && error.stdout) return { stdout: String(error.stdout) }
    throw error
  })
  if (!result) return
  const { stdout } = result
  const findings = JSON.parse(stdout)
  if (!Array.isArray(findings)) throw new Error('Unexpected Impeccable output')
  await test.info().attach('Impeccable ' + name, { body: stdout, contentType: 'application/json' })
  const small = findings.filter((item) => item.antipattern === 'undersized-ui-text')
  expect
    .soft(
      small.map((item) => item.snippet),
      'Impeccable found functional text below 11px',
    )
    .toEqual([])
}
