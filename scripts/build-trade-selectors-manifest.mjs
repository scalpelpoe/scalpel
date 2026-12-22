#!/usr/bin/env node
/**
 * Write packages/trade-extension/data/selectors-manifest.json
 * ({schemaVersion, hash}; hash = sha256 of selectors.json's bytes).
 *
 * Flow: edit selectors.json -> npm run build-trade-selectors -> commit both.
 */
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const dir = join(dirname(fileURLToPath(import.meta.url)), '..', 'packages', 'trade-extension', 'data')
const bytes = readFileSync(join(dir, 'selectors.json'))
if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf)
  throw new Error('selectors.json starts with a UTF-8 BOM; remove it (Response.text() strips it, hashes would diverge)')
const { schemaVersion } = JSON.parse(bytes.toString('utf8'))
const hash = createHash('sha256').update(bytes).digest('hex')
writeFileSync(join(dir, 'selectors-manifest.json'), `${JSON.stringify({ schemaVersion, hash }, null, 2)}\n`)
console.log(`selectors-manifest.json: schemaVersion ${schemaVersion}, hash ${hash}`)
