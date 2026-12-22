import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const read = (name: string) => readFileSync(resolve(__dirname, '..', name), 'utf8')

describe('store build wiring', () => {
  it('store.env, the zip scripts and wxt.config.ts agree on one variable', () => {
    const name = /^([A-Z_]+)=/m.exec(read('store.env'))?.[1]
    expect(name).toBe('SCALPEL_STORE_BUILD')
    const scripts = (JSON.parse(read('package.json')) as { scripts: Record<string, string> }).scripts
    for (const key of ['zip:chrome', 'zip:firefox']) expect(scripts[key]).toContain('--env-file=store.env')
    const config = read('wxt.config.ts')
    expect(config).toContain(`process.env.${name}`)
    // Store builds get their own folder so they never overwrite the unpacked build that keeps the manifest key.
    expect(config).toMatch(new RegExp(`outDirTemplate:[^\\n]*process\\.env\\.${name}`))
  })
})
