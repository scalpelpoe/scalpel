import { describe, expect, it } from 'vitest'
import { planImport } from '../sidebar/import-plan'
import { createMemoryStorage } from '../storage/memory-kv'
import { decodeBase64, parseBackup, serializeAll } from './bt-format'
import { createBookmarksStore } from './store'
import { folderTree } from './tree'

const search = (title: string) => ({
  title,
  game: 'poe1' as const,
  type: 'search' as const,
  slug: `slug-${title}`,
  query: null,
  league: null,
})

async function make() {
  const store = createBookmarksStore(createMemoryStorage())
  await store.hydrate()
  const s = () => store.getState()
  const shape = () =>
    folderTree(s().data.folders).map(({ folder, subs }) => [
      folder.title,
      !!folder.archivedAt,
      subs.map((f) => [
        f.title,
        s()
          .data.trades.filter((t) => t.folderId === f.id)
          .map((t) => t.title),
      ]),
    ])
  const load = (text: string) => {
    const plan = planImport(s().data, parseBackup(text).folders)
    s().importParsed(plan.fresh)
    return { added: plan.fresh.length, duplicates: plan.duplicates }
  }
  return { s, shape, load }
}

/** Two builds, each with its own "Rings", and an archived one. */
async function seeded() {
  const made = await make()
  const { s } = made
  for (const build of ['Bow', 'Spell', 'Old']) {
    const id = s().addFolder('poe1', build, null)
    s().addTrade(id, search(`${build} belt`))
    s().addFolder('poe1', 'Rings', null, id)
    const boots = s().addFolder('poe1', 'Boots', null, id)
    s().addTrade(boots, search(`${build} boots`))
    if (build === 'Old') s().archiveFolder(id, true)
  }
  return made
}

describe('subfolders in a backup', () => {
  it('come back in their own folder', async () => {
    const from = await seeded()
    const to = await make()
    const text = serializeAll(from.s().data)
    expect(to.load(text)).toEqual({ added: 9, duplicates: 0 })
    expect(to.shape()).toEqual(from.shape())
    expect(to.shape()[2]).toEqual([
      'Old',
      true,
      [
        ['Rings', []],
        ['Boots', ['Old boots']],
      ],
    ])
    // Again: nothing new.
    expect(to.load(text)).toEqual({ added: 0, duplicates: 9 })
  })

  it('a deleted one goes back in the folder that is still there', async () => {
    const { s, shape, load } = await seeded()
    const before = shape()
    const text = serializeAll(s().data)
    const boots = folderTree(s().data.folders)[1].subs[1]
    s().deleteFolder(boots.id)
    expect(load(text)).toEqual({ added: 1, duplicates: 8 })
    expect(shape()).toEqual(before)
  })

  it('are folders with both names in Better Trading', async () => {
    const { s } = await seeded()
    const [, line] = serializeAll(s().data).split('\n')
    expect(JSON.parse(decodeBase64(line.slice(2)))).toMatchObject({ tit: 'Bow / Rings', trs: [] })
  })

  it('stand alone when the folder above them is unreadable or missing', async () => {
    const { s } = await seeded()
    const [first, bow, , spell, rings] = serializeAll(s().data).split('\n')
    const { shape, load } = await make()
    load([first, `3:broken${spell.slice(0, 9)}`, rings].join('\n'))
    load(bow)
    expect(shape()).toEqual([
      ['Bow', false, []],
      ['Spell / Rings', false, []],
      ['Bow / Rings', false, []],
    ])
  })

  it('only the unreadable one is lost', async () => {
    const { s } = await seeded()
    const lines = serializeAll(s().data).split('\n')
    lines[1] = `${lines[1].slice(0, 20)}`
    const { shape, load } = await make()
    load(lines.join('\n'))
    expect(shape()[0]).toEqual(['Bow', false, [['Boots', ['Bow boots']]]])
  })

  it('stay apart when only what is in them tells two folders apart', async () => {
    const from = await make()
    const add = (sub: string, archived: boolean) => {
      const id = from.s().addFolder('poe1', 'Bow', null)
      from.s().addFolder('poe1', sub, null, id)
      if (archived) from.s().archiveFolder(id, true)
    }
    add('Rings', false)
    add('Belts', false)
    add('Boots', true)
    const text = serializeAll(from.s().data)
    const to = await make()
    to.load(text)
    expect(to.shape()).toEqual(from.shape())
    expect(to.load(text)).toEqual({ added: 0, duplicates: 6 })
  })

  it('never go in an archived folder from one that is not', async () => {
    const from = await make()
    from.s().addFolder('poe1', 'Boots', null, from.s().addFolder('poe1', 'Bow', null))
    const to = await make()
    to.s().archiveFolder(to.s().addFolder('poe1', 'Bow', null), true)
    to.load(serializeAll(from.s().data))
    expect(to.shape()).toEqual([
      ['Bow', true, []],
      ['Bow', false, [['Boots', []]]],
    ])
  })

  it('come back from an archived folder without a mark of their own', async () => {
    const { s } = await seeded()
    const to = await make()
    to.load(serializeAll(s().data))
    expect(
      to
        .s()
        .data.folders.filter((f) => f.archivedAt)
        .map((f) => f.title),
    ).toEqual(['Old'])
  })
})
