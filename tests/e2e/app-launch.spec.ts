import { execFile } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { expect, test } from '@playwright/test'
import { launchScalpelE2E } from './helpers/electron'

test('launches the app window with preload API available', async () => {
  const scalpel = await launchScalpelE2E()
  try {
    await expect(scalpel.window.locator('body')).toBeVisible()
    await expect.poll(() => scalpel.window.evaluate(() => typeof window.api?.getSettings)).toBe('function')
  } finally {
    await scalpel.cleanup()
  }
})

test('a second launch shows the hidden window and exits without starting another session', async () => {
  const scalpel = await launchScalpelE2E()
  try {
    // The E2E harness normally skips the lock. Claim it for this isolated profile
    // and run the second process through the normal startup path.
    const { locked, executable } = await scalpel.app.evaluate(({ app, BrowserWindow }) => {
      BrowserWindow.getAllWindows()[0].hide()
      return { locked: app.requestSingleInstanceLock(), executable: process.execPath }
    })
    expect(locked).toBe(true)

    const { stderr } = await promisify(execFile)(
      executable,
      [join(process.cwd(), 'out/main/index.js'), `--user-data-dir=${scalpel.userDataDir}`],
      {
        env: { ...process.env, SCALPEL_E2E: '0', SCALPEL_USER_DATA_DIR: scalpel.userDataDir },
        timeout: 10_000,
      },
    )

    expect(stderr).not.toMatch(/Unable to move the cache|Unable to create cache|Gpu Cache Creation failed/i)
    await expect
      .poll(() => scalpel.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].isVisible()))
      .toBe(true)
    const log = await readFile(join(scalpel.userDataDir, 'diagnostics', 'scalpel.log'), 'utf8')
    expect(log.match(/\[main:breadcrumb\] session-start/g)).toHaveLength(1)
  } finally {
    await scalpel.cleanup()
  }
})

test('clamps off-screen saved position on startup when onboarding completed', async () => {
  const scalpel = await launchScalpelE2E({
    seedConfig: {
      onboardingCompleted: true,
      startInTray: false,
      appWindowPosition: { x: 99999, y: 99999 },
    },
  })
  try {
    const page = scalpel.window
    await expect(page.locator('body')).toBeVisible()
    await expect.poll(() => page.evaluate(() => typeof window.api?.getSettings)).toBe('function')

    const state = await scalpel.app.evaluate(({ BrowserWindow, screen }) => {
      const win = BrowserWindow.getAllWindows()[0]
      const b = win.getBounds()
      const wa = screen.getPrimaryDisplay().workArea
      return {
        visible: win.isVisible(),
        bounds: b,
        workArea: wa,
      }
    })

    expect(state.visible).toBe(true)
    expect(state.bounds.x).toBeGreaterThanOrEqual(state.workArea.x)
    expect(state.bounds.y).toBeGreaterThanOrEqual(state.workArea.y)
    expect(state.bounds.x + state.bounds.width).toBeLessThanOrEqual(state.workArea.x + state.workArea.width)
    expect(state.bounds.y + state.bounds.height).toBeLessThanOrEqual(state.workArea.y + state.workArea.height)
  } finally {
    await scalpel.cleanup()
  }
})
