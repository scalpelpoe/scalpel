import { defineConfig } from '@playwright/test'
import electron from '../../playwright.electron.config'

export default defineConfig({
  ...electron,
  testDir: '..',
  testMatch: ['**/e2e/overlay-resize.spec.ts', '**/e2e/price-check-memory.spec.ts', '**/overlay-ux/*.spec.ts'],
  outputDir: '../../playwright-report/overlay-ux',
  updateSnapshots: 'none',
  snapshotPathTemplate:
    '{testDir}/../playwright-report/overlay-baselines/{platform}/{testFilePath}/{testName}/{arg}{ext}',
  timeout: 60_000,
  reporter: [['list'], ['./report.ts']],
})
