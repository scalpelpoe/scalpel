import { describe, expect, it } from 'vitest'
import { folderTree } from './tree'
import type { BookmarkFolder } from './types'

const folder = (id: string, order: number, over: Partial<BookmarkFolder> = {}): BookmarkFolder => ({
  id,
  title: id,
  game: 'poe1',
  icon: null,
  archivedAt: null,
  order,
  ...over,
})
const shape = (folders: BookmarkFolder[]) => folderTree(folders).map((b) => [b.folder.id, b.subs.map((s) => s.id)])

describe('folderTree', () => {
  it('puts subfolders in their folder, both in saved order', () => {
    const folders = [
      folder('b', 3),
      folder('a2', 2, { parentId: 'a' }),
      folder('a1', 0, { parentId: 'a' }),
      folder('a', 1),
    ]
    expect(shape(folders)).toEqual([
      ['a', ['a1', 'a2']],
      ['b', []],
    ])
  })

  it('leaves no folder out, whatever its parent says', () => {
    const folders = [
      folder('gone', 0, { parentId: 'nowhere' }),
      folder('self', 1, { parentId: 'self' }),
      folder('other', 2, { parentId: 'two', game: 'poe1' }),
      folder('two', 3, { game: 'poe2' }),
      folder('x', 4, { parentId: 'y' }),
      folder('y', 5, { parentId: 'x' }),
      folder('top', 6),
      folder('sub', 7, { parentId: 'top' }),
      folder('deep', 8, { parentId: 'sub' }),
      folder('in-gone', 9, { parentId: 'gone' }),
    ]
    const ids = folderTree(folders).flatMap((b) => [b.folder.id, ...b.subs.map((s) => s.id)])
    expect(ids.sort()).toEqual(folders.map((f) => f.id).sort())
    expect(shape(folders)).toContainEqual(['gone', ['in-gone']])
    expect(shape(folders)).toContainEqual(['deep', []])
  })
})
