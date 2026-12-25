import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  _resetForTests,
  getLatestFilterHash,
  ingestFilterLogLine,
  onFilterLogEvent,
  parseFilterLogLine,
  seedFilterHashes,
} from './filter-log'

const OLD = 'b46de69f90e809d26c1b335315aeb6d2'
const NEW = 'f6edadfd20f16ef6e66711e567527040'
const line = (body: string, level = 'INFO'): string =>
  `2026/12/25 07:21:32 1225849578 bf0917f7 [${level} Client 3796] ${body}`
const listed = (id: string, hash: string): string =>
  line(`[Item Filter] List contained online filter ${id} with hash: ${hash} (local hash is: ${hash})`)
const loaded = (id: string, hash: string): string =>
  line(`[Item Filter] Finished reloading online filter ${id}. Result: true. Hash: ${hash}. Type: Normal. Message: `)

beforeEach(() => _resetForTests())

describe('parseFilterLogLine', () => {
  it('reads list entries and finished loads', () => {
    expect(parseFilterLogLine(listed('v6QzaYHJ', NEW))).toEqual({ kind: 'listed', id: 'v6QzaYHJ', hash: NEW })
    expect(parseFilterLogLine(loaded('v6QzaYHJ', OLD))).toEqual({ kind: 'loaded', id: 'v6QzaYHJ', hash: OLD })
  })

  it('reads failures, but not a failed list fetch', () => {
    const failed = (what: string): string =>
      line(
        `[Item Filter] Failed to fetch online filter ${what}. Error: Failed to fetch online item filters data`,
        'WARN',
      )
    expect(parseFilterLogLine(failed('v6QzaYHJ'))).toEqual({ kind: 'failed', id: 'v6QzaYHJ' })
    expect(parseFilterLogLine(failed('list'))).toBeNull()
    expect(
      parseFilterLogLine(
        line('[Item Filter] Finished reloading online filter v6QzaYHJ. Result: false. Hash: . Type: '),
      ),
    ).toEqual({ kind: 'failed', id: 'v6QzaYHJ' })
  })

  it('ignores chat that imitates a log line', () => {
    const body = `[Item Filter] List contained online filter v6QzaYHJ with hash: ${NEW}`
    expect(parseFilterLogLine(line(`#Someone: ${body}`))).toBeNull()
    expect(parseFilterLogLine(line(`#Someone: ${listed('v6QzaYHJ', NEW)}`))).toBeNull()
  })
})

describe('latest hashes', () => {
  it('keeps the newest line when seeding from an existing log', () => {
    const path = join(mkdtempSync(join(tmpdir(), 'scalpel-log-')), 'Client.txt')
    writeFileSync(path, [listed('a', OLD), loaded('a', NEW), loaded('b', NEW), listed('b', OLD)].join('\r\n'))
    const cb = vi.fn()
    onFilterLogEvent(cb)
    seedFilterHashes(path)
    expect(cb.mock.calls.map(([e]) => e)).toEqual([
      { kind: 'listed', id: 'a', hash: NEW },
      { kind: 'listed', id: 'b', hash: OLD },
    ])
    expect(getLatestFilterHash('a')).toBe(NEW)
    expect(getLatestFilterHash('b')).toBe(OLD)
    expect(getLatestFilterHash('c')).toBeNull()
  })

  it('survives a missing log', () => {
    expect(() => seedFilterHashes('C:/nope/Client.txt')).not.toThrow()
  })

  it('notifies listeners until they unsubscribe', () => {
    const cb = vi.fn()
    const off = onFilterLogEvent(cb)
    ingestFilterLogLine(listed('a', NEW))
    off()
    ingestFilterLogLine(listed('a', OLD))
    expect(cb).toHaveBeenCalledTimes(1)
    expect(getLatestFilterHash('a')).toBe(OLD)
  })
})
