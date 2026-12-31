// A site deploy replaces every hosted file, so building without the tree files, or with an old
// copy left in another checkout, would break or roll back the Tree tab for every viewer.
import { existsSync, readFileSync } from 'node:fs'

const LIVE = 'https://live.scalpel.fourth.party/tree/index.json'
const at = (name) => new URL(`../web/public/tree/${name}`, import.meta.url)
const fail = (why) => {
  console.error(`${why} Run: npm run sync:tree --prefix packages/stream-viewer`)
  process.exit(1)
}

if (!existsSync(at('index.json'))) fail('web/public/tree is missing.')
const index = JSON.parse(readFileSync(at('index.json'), 'utf8'))
if (!existsSync(at(index.data)) || !existsSync(at(index.art)) || !index.images) fail('web/public/tree is incomplete.')

const order = (version) => version.split('_').reduce((n, part) => n * 1000 + Number.parseInt(part, 10), 0)
let live = null
try {
  live = await (await fetch(LIVE, { signal: AbortSignal.timeout(5000) })).json()
} catch {
  // Not deployed yet (the site answers with its HTML page), or offline.
}
if (live?.version && order(live.version) > order(index.version)) {
  fail(`web/public/tree has tree ${index.version}, but the site already has ${live.version}.`)
}
