// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { parseBackup } from '../bookmarks/bt-format'
import type { BookmarkFolder } from '../bookmarks/types'
import type { ListingMod } from '../listings/types'
import { Sidebar } from './Sidebar'
import {
  folder,
  historyEntry,
  liveFind,
  makeStoryEnv,
  pinnedItem,
  POE1_URL,
  sellerListing,
  STORY_RATES,
  trade,
} from './story-env'

const backup = readFileSync(
  join(process.cwd(), 'packages/trade-extension/test/fixtures/backups/bt-full-backup.txt'),
  'utf8',
)

describe('Sidebar bookmarks', () => {
  it('shows item art on a search, and a glyph when there is none or it fails to load', async () => {
    const f = folder('Belts', 'chaos')
    const env = makeStoryEnv({
      folders: [f],
      trades: [trade(f, 'Headhunter'), trade(f, 'stuff')],
      searchIcon: (s) => (s.title === 'Headhunter' ? Promise.resolve('https://web.poecdn.com/hh.png') : null),
    })
    render(<Sidebar env={env} bookmarks={{ initialExpanded: [f.id] }} />)
    await act(async () => {})
    const art = (title: string) => screen.getByRole('link', { name: title }).querySelector('img')
    expect(art('Headhunter')?.src).toBe('https://web.poecdn.com/hh.png')
    expect(art('stuff')).toBeNull()
    fireEvent.error(art('Headhunter') as HTMLImageElement)
    expect(art('Headhunter')).toBeNull()
  })

  it('keeps folders expanded for the page a bookmark loads', () => {
    const f = folder('Rings', 'chaos')
    const env = makeStoryEnv({ folders: [f], trades: [trade(f, 'Life ring')] })
    const first = render(<Sidebar env={env} />)
    expect(screen.queryByText('Life ring')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: /^Rings/ }))
    expect(env.layout.getState().openFolders).toEqual([f.id])
    first.unmount()
    render(<Sidebar env={env} />)
    expect(screen.getByText('Life ring')).toBeTruthy()
  })

  it('imports a backup and reports folders (not folders + trades), skips and unreadable trades', () => {
    const env = makeStoryEnv()
    render(<Sidebar env={env} bookmarks={{ initialDialog: { kind: 'import' } }} />)
    const parsed = parseBackup(backup)
    fireEvent.change(screen.getByRole('textbox'), { target: { value: backup } })
    fireEvent.click(screen.getByRole('button', { name: 'Import' }))
    expect(env.bookmarks.getState().data.folders).toHaveLength(parsed.folders.length)
    const trades = parsed.folders.reduce((n, f) => n + f.trades.length, 0)
    expect(trades).toBeGreaterThan(0)
    expect(screen.queryByRole('dialog')).toBeNull()
    const note = screen.getByRole('status').textContent
    expect(note).toContain(`Folders imported: ${parsed.folders.length}.`)
    expect(note).not.toContain('Skipped')
    // The fixture's searches are old short ids.
    expect(note).toContain('Some searches are old')
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }))
    expect(screen.queryByRole('status')).toBeNull()
  })

  it('shows no message after a clean import', () => {
    const env = makeStoryEnv()
    render(<Sidebar env={env} bookmarks={{ initialDialog: { kind: 'import' } }} />)
    const payload = { icn: null, tit: 'New', ver: '1', trs: [{ tit: 'Ring', loc: '1:search:H4sIAAAA' }] }
    importText(`3:${btoa(JSON.stringify(payload))}`)
    expect(env.bookmarks.getState().data.folders).toHaveLength(1)
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(screen.queryByRole('status')).toBeNull()
  })

  it('mentions unreadable trades when the parse dropped some', () => {
    const env = makeStoryEnv()
    render(
      <Sidebar
        env={env}
        bookmarks={{ initialDialog: { kind: 'import', result: { imported: 2, skipped: 1, skippedTrades: 4 } } }}
      />,
    )
    expect(screen.getByRole('status').textContent).toBe(
      "Folders imported: 2. Skipped: 1. Searches that couldn't be read: 4.",
    )
  })

  const importText = (text: string) => {
    fireEvent.change(screen.getByRole('textbox'), { target: { value: text } })
    fireEvent.click(screen.getByRole('button', { name: 'Import' }))
  }

  it('re-importing the same backup adds nothing and reports the copies as skipped', () => {
    const env = makeStoryEnv()
    render(<Sidebar env={env} bookmarks={{ initialDialog: { kind: 'import' } }} />)
    const parsed = parseBackup(backup)
    importText(backup)
    fireEvent.click(screen.getByRole('button', { name: 'More bookmark actions' }))
    fireEvent.click(screen.getByRole('menuitem', { name: 'Import...' }))
    importText(backup)
    expect(env.bookmarks.getState().data.folders).toHaveLength(parsed.folders.length)
    const n = parsed.folders.length
    expect(parsed.skipped).toBe(0)
    // Nothing was imported, so the window stays open and says why.
    expect(within(screen.getByRole('dialog')).getByRole('status').textContent).toBe(
      `Folders imported: 0. Skipped: ${n} (${n} already saved).`,
    )
  })

  it('says when imported folders belong to the other game', () => {
    const env = makeStoryEnv() // a PoE1 page
    render(<Sidebar env={env} bookmarks={{ initialDialog: { kind: 'import' } }} />)
    importText(backup)
    const poe2 = parseBackup(backup).folders.filter((f) => f.folder.game === 'poe2').length
    expect(poe2).toBeGreaterThan(0)
    expect(screen.getByRole('status').textContent).toContain(`Folders for PoE2: ${poe2}. Switch to PoE2 to see them.`)
  })

  it('a store that throws on write shows the error, not "Nothing to import"', () => {
    const env = makeStoryEnv()
    render(<Sidebar env={env} bookmarks={{ initialDialog: { kind: 'import' } }} />)
    env.bookmarks.setState({
      importParsed: () => {
        throw new Error('storage is read-only')
      },
    })
    importText(backup)
    expect(screen.getByRole('status').textContent).toBe("Couldn't save the import: storage is read-only")
    expect(env.bookmarks.getState().data.folders).toHaveLength(0)
  })

  it('"Add current search" asks for a title and folder, and saves only on Save', () => {
    const f = folder('Rings', 'chaos')
    const other = folder('Amulets', null)
    const query = { status: { option: 'online' } }
    const env = makeStoryEnv({ folders: [f, other], query })
    render(<Sidebar env={env} bookmarks={{ initialExpanded: [f.id] }} />)
    const trades = () => env.bookmarks.getState().data.trades
    const add = () => {
      fireEvent.click(screen.getByRole('button', { name: /Add current search/ }))
      return within(screen.getByRole('dialog', { name: 'Save search' }))
    }
    fireEvent.click(add().getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(trades()).toHaveLength(0)

    const dialog = add()
    expect((dialog.getByRole('combobox', { name: 'Folder' }) as HTMLSelectElement).value).toBe(f.id)
    const input = dialog.getByRole('textbox')
    fireEvent.change(input, { target: { value: 'Opal rings' } })
    // Enter saves and cancels the keypress (else it would land on the refocused "Add" button).
    expect(fireEvent.keyDown(input, { key: 'Enter' })).toBe(false)
    expect(trades()).toHaveLength(1)
    expect(trades()[0]).toMatchObject({
      folderId: f.id,
      title: 'Opal rings',
      game: 'poe1',
      type: 'search',
      slug: POE1_URL.split('/').pop(),
      query,
      league: null,
    })
  })

  it('"Save this search" saves to the picked folder, opens it, and starts there next time', () => {
    const a = folder('Rings', null)
    const b = folder('Amulets', null)
    const env = makeStoryEnv({ folders: [a, b] })
    render(<Sidebar env={env} />)
    const open = () => {
      fireEvent.click(screen.getByRole('button', { name: 'Save this search' }))
      return screen.getByRole('combobox', { name: 'Folder' }) as HTMLSelectElement
    }
    const select = open()
    expect(select.value).toBe(a.id)
    fireEvent.change(select, { target: { value: b.id } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(env.bookmarks.getState().data.trades[0]).toMatchObject({ folderId: b.id, title: 'Ring (Rare)' })
    expect(screen.getByText('Ring (Rare)')).toBeTruthy()
    expect(open().value).toBe(b.id)
  })

  describe('the default folder', () => {
    const folders = (env: ReturnType<typeof makeStoryEnv>) => env.bookmarks.getState().data.folders

    it('shows open when there are no folders, and is stored only once a search is saved to it', () => {
      const env = makeStoryEnv()
      render(<Sidebar env={env} />)
      const card = within(screen.getByRole('region', { name: 'My searches' }))
      fireEvent.click(card.getByRole('button', { name: /Add current search/ }))
      const select = screen.getByRole('combobox', { name: 'Folder' }) as HTMLSelectElement
      expect(select.selectedOptions[0].textContent).toBe('My searches')
      fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
      expect(folders(env)).toHaveLength(0)

      fireEvent.click(screen.getByRole('button', { name: 'Save this search' }))
      fireEvent.click(screen.getByRole('button', { name: 'Save' }))
      expect(folders(env)).toMatchObject([{ title: 'My searches', game: 'poe1', icon: null }])
      expect(env.bookmarks.getState().data.trades).toMatchObject([{ folderId: folders(env)[0].id }])
      expect(screen.getAllByRole('region', { name: 'My searches' })).toHaveLength(1)
      expect(screen.getByText('Ring (Rare)')).toBeTruthy()
    })

    it('is stored under its new name when edited', () => {
      const env = makeStoryEnv()
      render(<Sidebar env={env} />)
      fireEvent.click(screen.getByRole('button', { name: 'Folder actions' }))
      fireEvent.click(screen.getByRole('menuitem', { name: 'Edit folder' }))
      fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Rings' } })
      fireEvent.click(screen.getByRole('button', { name: 'Save' }))
      expect(folders(env)).toMatchObject([{ title: 'Rings', game: 'poe1' }])
      expect(screen.queryByText('My searches')).toBeNull()
    })

    it('is per game, and gives way to a real folder', () => {
      const env = makeStoryEnv({ folders: [folder('Exalts', null, { game: 'poe2' })] })
      render(<Sidebar env={env} />)
      expect(screen.getByText('My searches')).toBeTruthy()
      act(() => void env.bookmarks.getState().addFolder('poe1', 'Rings', null))
      expect(screen.queryByText('My searches')).toBeNull()
    })

    it('saves to the folder another tab made while the dialog was open', () => {
      const env = makeStoryEnv()
      render(<Sidebar env={env} />)
      fireEvent.click(screen.getByRole('button', { name: 'Save this search' }))
      act(() => void env.bookmarks.getState().addFolder('poe1', 'Rings', null))
      fireEvent.click(screen.getByRole('button', { name: 'Save' }))
      expect(folders(env)).toHaveLength(1)
      expect(env.bookmarks.getState().data.trades).toMatchObject([{ folderId: folders(env)[0].id }])
    })

    it('collapses by itself and with "Collapse all"', () => {
      render(<Sidebar env={makeStoryEnv()} />)
      const header = () => screen.getByRole('button', { name: /^My searches/ })
      expect(header().getAttribute('aria-expanded')).toBe('true')
      fireEvent.click(screen.getByRole('button', { name: 'More bookmark actions' }))
      fireEvent.click(screen.getByRole('menuitem', { name: 'Collapse all' }))
      expect(header().getAttribute('aria-expanded')).toBe('false')
      fireEvent.click(header())
      expect(header().getAttribute('aria-expanded')).toBe('true')
    })

    it("can't be stored when storage is read-only", () => {
      render(<Sidebar env={makeStoryEnv({ readOnly: true })} />)
      expect((screen.getByRole('button', { name: /Add current search/ }) as HTMLButtonElement).disabled).toBe(true)
    })
  })

  describe('subfolders', () => {
    const build = folder('Bow', null)
    const maps = folder('Maps', null)
    const rings = folder('Rings', null, { parentId: build.id })
    const open = (over: { folders?: BookmarkFolder[]; initialExpanded?: string[] } = {}) => {
      const env = makeStoryEnv({
        folders: over.folders ?? [build, maps, rings],
        trades: [
          trade(build, 'Headhunter'),
          trade(rings, 'Opal Ring'),
          trade(rings, 'Done ring', { completedAt: 'x' }),
        ],
      })
      render(<Sidebar env={env} bookmarks={{ initialExpanded: over.initialExpanded ?? [build.id] }} />)
      return { env, data: () => env.bookmarks.getState().data }
    }
    const box = (name: string) => within(screen.getByRole('region', { name }))
    const menu = (name: string, button: string, item: string) => {
      fireEvent.click(box(name).getAllByRole('button', { name: button })[0])
      fireEvent.click(screen.getByRole('menuitem', { name: item }))
    }
    const pick = (label: string) => {
      const select = screen.getByLabelText('Folder') as HTMLSelectElement
      const value = [...select.options].find((o) => o.text === label)?.value
      fireEvent.change(select, { target: { value } })
    }

    it('are rows in their folder, which counts their searches too', () => {
      open()
      expect(box('Bow').getByRole('region', { name: 'Rings' })).toBeTruthy()
      expect(box('Bow').getByText('1/3')).toBeTruthy()
      expect(screen.queryByText('Opal Ring')).toBeNull()
      fireEvent.click(box('Rings').getByRole('button', { name: /^Rings/ }))
      expect(box('Rings').getByText('Opal Ring')).toBeTruthy()
    })

    it('are made from the folder menu, without an icon to pick', () => {
      const { data } = open({ initialExpanded: [] })
      menu('Bow', 'Folder actions', 'New subfolder')
      expect(screen.getByRole('dialog', { name: 'New subfolder' })).toBeTruthy()
      expect(screen.queryByText('No icon')).toBeNull()
      fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Boots' } })
      fireEvent.click(screen.getByRole('button', { name: 'Create' }))
      expect(data().folders.at(-1)).toMatchObject({ title: 'Boots', parentId: build.id })
      expect(box('Boots').getByText('No searches yet.')).toBeTruthy()
    })

    it('"Move to..." moves a search, and opens where it went', () => {
      const { data } = open()
      fireEvent.click(box('Bow').getAllByRole('button', { name: 'Search actions' }).at(-1) as HTMLElement)
      fireEvent.click(screen.getByRole('menuitem', { name: 'Move to...' }))
      const submit = screen.getByRole('button', { name: 'Move' }) as HTMLButtonElement
      expect(submit.disabled).toBe(true)
      pick('Bow / Rings')
      fireEvent.click(submit)
      expect(data().trades[0].folderId).toBe(rings.id)
      expect(box('Rings').getByText('Headhunter')).toBeTruthy()
    })

    it('"Move to..." takes a folder in and out of another, but never one with subfolders', () => {
      const { data } = open()
      fireEvent.click(box('Bow').getAllByRole('button', { name: 'Folder actions' })[0])
      expect((screen.getByRole('menuitem', { name: 'Move to...' }) as HTMLButtonElement).disabled).toBe(true)
      fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' })
      const parents = () => data().folders.map((f) => [f.title, f.parentId ?? null])
      menu('Rings', 'Subfolder actions', 'Move to...')
      pick('Not in a folder')
      fireEvent.click(screen.getByRole('button', { name: 'Move' }))
      expect(parents()).toContainEqual(['Rings', null])
      menu('Maps', 'Folder actions', 'Move to...')
      pick('Bow')
      fireEvent.click(screen.getByRole('button', { name: 'Move' }))
      expect(parents()).toContainEqual(['Maps', build.id])
    })

    it('"Move to..." leaves a search where it is when another tab archives the picked folder', () => {
      const { env, data } = open()
      fireEvent.click(box('Bow').getAllByRole('button', { name: 'Search actions' }).at(-1) as HTMLElement)
      fireEvent.click(screen.getByRole('menuitem', { name: 'Move to...' }))
      pick('Maps')
      act(() => env.bookmarks.getState().archiveFolder(maps.id, true))
      const submit = screen.getByRole('button', { name: 'Move' }) as HTMLButtonElement
      expect(submit.disabled).toBe(true)
      expect((screen.getByLabelText('Folder') as HTMLSelectElement).value).toBe(build.id)
      expect(data().trades[0].folderId).toBe(build.id)
    })

    it('a search can be saved straight to one', () => {
      const { data } = open()
      menu('Rings', 'Subfolder actions', 'Add current search')
      const select = screen.getByLabelText('Folder') as HTMLSelectElement
      expect([...select.options].map((o) => o.text)).toEqual(['Bow', 'Bow / Rings', 'Maps'])
      expect(select.value).toBe(rings.id)
      fireEvent.click(screen.getByRole('button', { name: 'Save' }))
      expect(data().trades.at(-1)?.folderId).toBe(rings.id)
    })

    it('deleting asks first, and counts what is inside', () => {
      const { data } = open()
      menu('Rings', 'Subfolder actions', 'Delete subfolder')
      expect(screen.getByRole('dialog').textContent).toContain('Delete "Rings" and all searches in it (2)?')
      fireEvent.click(screen.getByRole('button', { name: 'Delete subfolder' }))
      expect(data().folders.map((f) => f.title)).toEqual(['Bow', 'Maps'])
      expect(data().trades.map((t) => t.title)).toEqual(['Headhunter'])
    })

    it('are archived and deleted with their folder', () => {
      const old = { ...build, archivedAt: '2026-12-01T00:00:00.000Z' }
      const { data } = open({ folders: [old, maps, rings] })
      expect(screen.queryByText('Rings')).toBeNull()
      fireEvent.click(screen.getByRole('button', { name: 'More bookmark actions' }))
      fireEvent.click(screen.getByRole('menuitem', { name: 'Archived (1)' }))
      menu('Bow', 'Folder actions', 'Delete folder')
      expect(screen.getByRole('dialog').textContent).toContain('(3)')
      fireEvent.click(screen.getByRole('button', { name: 'Delete folder' }))
      expect(data()).toMatchObject({ folders: [{ title: 'Maps' }], trades: [] })
    })
  })

  it('a replaced bookmark offers Undo for a few seconds', () => {
    vi.useFakeTimers()
    try {
      const f = folder('Rings', null)
      const tr = trade(f, 'Opal Ring', { query: { old: true }, league: 'Standard' })
      const env = makeStoryEnv({ folders: [f], trades: [tr], query: { fresh: true } })
      render(<Sidebar env={env} bookmarks={{ initialExpanded: [f.id] }} />)
      const saved = () => env.bookmarks.getState().data.trades[0]
      const replace = () => {
        fireEvent.click(screen.getByRole('button', { name: 'Search actions' }))
        fireEvent.click(screen.getByRole('menuitem', { name: 'Replace with current search' }))
      }
      replace()
      expect(saved()).toMatchObject({ slug: POE1_URL.split('/').pop(), query: { fresh: true } })
      expect(screen.getByText('Replaced with the search on screen.')).toBeTruthy()
      fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
      expect(saved()).toEqual(tr)
      expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull()

      replace()
      act(() => void vi.advanceTimersByTime(8_000))
      expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull()
      expect(saved()).toMatchObject({ query: { fresh: true } })
    } finally {
      vi.useRealTimers()
    }
  })

  it('history shows the mods under a search', () => {
    const history = [historyEntry('Ring (Rare)', 1, ['maximum Life', 'Fire Resistance']), historyEntry('Old', 5)]
    render(<Sidebar env={makeStoryEnv({ page: 'history', history })} />)
    expect(screen.getByText('maximum Life, Fire Resistance')).toBeTruthy()
  })

  it('warns about old searches even when everything imported', () => {
    render(<Sidebar env={makeStoryEnv()} bookmarks={{ initialDialog: { kind: 'import' } }} />)
    const payload = { icn: null, tit: 'Old', ver: '1', trs: [{ tit: 'Ring', loc: '1:search:Ab1cD' }] }
    importText(`3:${btoa(JSON.stringify(payload))}`)
    expect(screen.getByRole('status').textContent).toMatch(/^Folders imported: 1\. Some searches are old/)
  })

  it('archived folders open from the "..." menu, and "Back to folders" returns', () => {
    const old = folder('Old league', null, { archivedAt: '2026-12-01T00:00:00.000Z' })
    render(<Sidebar env={makeStoryEnv({ folders: [folder('Rings', null), old] })} />)
    fireEvent.click(screen.getByRole('button', { name: 'More bookmark actions' }))
    fireEvent.click(screen.getByRole('menuitem', { name: 'Archived (1)' }))
    expect(screen.getByText('Old league')).toBeTruthy()
    expect(screen.queryByText('Rings')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Back to folders' }))
    expect(screen.getByText('Rings')).toBeTruthy()
  })

  it('"Replace with current search" is disabled when the current page is another kind of trade', async () => {
    const f = folder('Rings', null)
    const exchange = trade(f, 'Divine to Chaos', { type: 'exchange', slug: 'Ab12' })
    const search = trade(f, 'Opal Ring')
    const env = makeStoryEnv({ folders: [f], trades: [exchange, search] })
    render(<Sidebar env={env} bookmarks={{ initialExpanded: [f.id] }} />)
    const replaceIn = (title: string) => {
      const row = screen.getByText(title).closest('div') as HTMLElement
      fireEvent.click(within(row).getByRole('button', { name: 'Search actions' }))
      return screen.getByRole('menuitem', { name: 'Replace with current search' }) as HTMLButtonElement
    }
    expect(replaceIn('Divine to Chaos').disabled).toBe(true)
    expect(replaceIn('Opal Ring').disabled).toBe(false)
  })

  it('on an exchange page, a stale search query is never saved with the bookmark', () => {
    const f = folder('Currency', null)
    const ex = trade(f, 'Old exchange', { type: 'exchange', slug: 'Ex1' })
    const env = makeStoryEnv({
      folders: [f],
      trades: [ex],
      url: 'https://www.pathofexile.com/trade/exchange/Standard/Ex2',
      query: { stale: 'search query from the previous page' },
    })
    render(<Sidebar env={env} bookmarks={{ initialExpanded: [f.id] }} />)
    fireEvent.click(screen.getByRole('button', { name: /Add current search/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    const added = env.bookmarks.getState().data.trades.find((tr) => tr.slug === 'Ex2')
    expect(added).toMatchObject({ type: 'exchange', query: null })

    const row = screen.getByText('Old exchange').closest('div') as HTMLElement
    fireEvent.click(within(row).getByRole('button', { name: 'Search actions' }))
    fireEvent.click(screen.getByRole('menuitem', { name: 'Replace with current search' }))
    expect(env.bookmarks.getState().data.trades.find((tr) => tr.id === ex.id)).toMatchObject({
      slug: 'Ex2',
      query: null,
    })
  })

  it('without a current search, "Add current search" is disabled', () => {
    const f = folder('Rings', null)
    const env = makeStoryEnv({ folders: [f], url: 'https://www.pathofexile.com/trade/search/Standard' })
    render(<Sidebar env={env} bookmarks={{ initialExpanded: [f.id] }} />)
    expect((screen.getByRole('button', { name: /Add current search/ }) as HTMLButtonElement).disabled).toBe(true)
  })

  it('read-only storage: actions disabled, quiet banner shown, nothing throws', () => {
    const f = folder('Rings', null)
    const env = makeStoryEnv({ folders: [f], trades: [trade(f, 'Opal Ring')], readOnly: true })
    render(<Sidebar env={env} bookmarks={{ initialExpanded: [f.id] }} />)
    expect(screen.getByText(/newer version of Scalpel Trade/)).toBeTruthy()
    expect((screen.getByRole('button', { name: /New folder/ }) as HTMLButtonElement).disabled).toBe(true)
    expect((screen.getByRole('button', { name: /Add current search/ }) as HTMLButtonElement).disabled).toBe(true)
  })

  it('a save error shows as a banner', () => {
    const env = makeStoryEnv({ saveError: 'QUOTA_BYTES quota exceeded' })
    render(<Sidebar env={env} />)
    expect(screen.getByText("Couldn't save your changes: QUOTA_BYTES quota exceeded")).toBeTruthy()
  })

  it('before hydrate: loading notice, and no default folder that invites writes', () => {
    const env = makeStoryEnv({ loading: true })
    render(<Sidebar env={env} />)
    expect(screen.getByText('Loading...')).toBeTruthy()
    expect(screen.queryByText('My searches')).toBeNull()
  })

  it('the panel follows the layout page (the plain-DOM rail drives it)', () => {
    const env = makeStoryEnv()
    render(<Sidebar env={env} />)
    expect(screen.getByRole('heading', { name: 'Bookmarks' })).toBeTruthy()
    act(() => env.layout.getState().set({ page: 'history' }))
    expect(screen.getByRole('heading', { name: 'History' })).toBeTruthy()
  })

  it('the health banner names features, not keys', () => {
    const env = makeStoryEnv({ failures: { equivalentPricing: 'x', mount: 'y', someNewThing: 'z' } })
    render(<Sidebar env={env} />)
    expect(
      screen.getByText('Not working on this page right now: Price conversion, Reading the listings, someNewThing'),
    ).toBeTruthy()
  })

  it('shows the card, marks learned filters, and dismisses it', () => {
    const env = makeStoryEnv({
      page: 'history',
      handoff: {
        game: 'poe1',
        slug: 'Ab12cD',
        name: 'Doom Loop',
        baseType: 'Ruby Ring',
        rarity: 'Rare',
        filters: [
          { text: '+80 to maximum Life', min: 80, max: null, learned: false },
          { text: '+40% to Fire Resistance', min: 35, max: 45, learned: true },
          { text: '<img src=x onerror=alert(1)>', min: null, max: 3, learned: false },
        ],
      },
    })
    render(<Sidebar env={env} />)
    const card = screen.getByRole('region', { name: 'From Scalpel' })
    const inCard = within(card)
    expect(inCard.getByText('Doom Loop').style.color).toBe('rgb(255, 255, 119)')
    expect(inCard.getByText('Ruby Ring')).toBeTruthy()
    expect(inCard.getByText('+80 to maximum Life')).toBeTruthy()
    expect(inCard.getByText('min 80')).toBeTruthy()
    expect(inCard.getByText('35 to 45')).toBeTruthy()
    expect(inCard.getByText('max 3')).toBeTruthy()
    // Text, never markup.
    expect(inCard.getByText('<img src=x onerror=alert(1)>')).toBeTruthy()
    expect(card.querySelector('img[src="x"]')).toBeNull()
    expect(inCard.getAllByText('Learned')).toHaveLength(1)
    // Above the page itself.
    expect(screen.getByRole('heading', { name: 'History' })).toBeTruthy()
    fireEvent.click(inCard.getByRole('button', { name: 'Dismiss' }))
    expect(screen.queryByRole('region', { name: 'From Scalpel' })).toBeNull()
    expect(env.fromScalpel.getState().handoff).toBeNull()
  })

  it('shows the base type once when the item has no other name', () => {
    const base = { game: 'poe1' as const, slug: 'Ab12cD', rarity: 'Normal', filters: [] }
    render(<Sidebar env={makeStoryEnv({ handoff: { ...base, name: 'Ruby Ring', baseType: 'Ruby Ring' } })} />)
    expect(within(screen.getByRole('region', { name: 'From Scalpel' })).getAllByText('Ruby Ring')).toHaveLength(1)
    cleanup()
    render(<Sidebar env={makeStoryEnv({ handoff: { ...base, name: '', baseType: 'Ruby Ring' } })} />)
    expect(within(screen.getByRole('region', { name: 'From Scalpel' })).getAllByText('Ruby Ring')).toHaveLength(1)
  })

  it('shows no card without a handoff', () => {
    render(<Sidebar env={makeStoryEnv()} />)
    expect(screen.queryByRole('region', { name: 'From Scalpel' })).toBeNull()
  })

  describe('Sellers page', () => {
    const chaos = (amount: number) => ({ amount, currency: 'chaos' })
    const pair = (account: string, a: number, b: number) => [
      sellerListing(account, `${account} A`, 'Ring', chaos(a)),
      sellerListing(account, `${account} B`, 'Ring', chaos(b)),
    ]
    const COLLAPSED = { filters: { trade_filters: { filters: { collapse: { option: 'true' } } } } }
    const open = async (
      opts: Parameters<typeof makeStoryEnv>[0],
      over: Partial<ReturnType<typeof makeStoryEnv>> = {},
    ) => {
      const env = { ...makeStoryEnv({ page: 'sellers', query: {}, ...opts }), ...over }
      render(<Sidebar env={env} />)
      await act(async () => {})
      return env
    }
    const rows = () =>
      screen.queryAllByRole('button', { name: /^Go to listing: / }).map((b) => b.getAttribute('aria-label'))

    it('lists sellers with two or more listings, and goes to one', async () => {
      const showListing = vi.fn()
      const [a, b] = pair('One', 10, 20)
      await open({ listings: [a, sellerListing('Single', 'Alone', 'Ring', chaos(5)), b] }, { showListing })
      expect(rows()).toEqual(['Go to listing: One A', 'Go to listing: One B'])
      expect(screen.getByTitle('30 chaos')).toBeTruthy()
      fireEvent.click(screen.getByRole('button', { name: 'Go to listing: One B' }))
      expect(showListing).toHaveBeenCalledExactlyOnceWith(b.id)
    })

    it('follows the listings as the site loads more, and starts over with a new search', async () => {
      const [a, b] = pair('One', 10, 20)
      const env = await open({ listings: [a] })
      const store = env.listings as unknown as { put(l: unknown[]): void; retainOnly(ids: string[]): void }
      expect(screen.getByText('No seller with two listings yet')).toBeTruthy()
      act(() => store.put([b]))
      expect(rows()).toHaveLength(2)
      act(() => store.retainOnly([a.id, b.id]))
      expect(screen.getByText('No listings yet')).toBeTruthy()
    })

    it('sorts by total, and remembers it', async () => {
      const env = await open({ listings: [...pair('Dear', 100, 200), ...pair('Cheap', 1, 2)], rates: STORY_RATES })
      expect(rows()[0]).toBe('Go to listing: Dear A')
      fireEvent.click(screen.getByRole('radio', { name: 'Lowest total' }))
      expect(rows()[0]).toBe('Go to listing: Cheap A')
      expect(env.settings.getState().settings.sellerSort).toBe('total')
    })

    it('rounds a converted total, and says it is not exact', async () => {
      const mixed = [
        sellerListing('Mixed', 'A', 'Ring', { amount: 1, currency: 'divine' }),
        sellerListing('Mixed', 'B', 'Ring', chaos(67)),
      ]
      await open({ listings: mixed, rates: STORY_RATES })
      expect(screen.getByTitle('1.34 divine')).toBeTruthy()
      expect(screen.getByText('about')).toBeTruthy()
    })

    it('asks for the rates again with the next search after a failure', async () => {
      const getRates = vi.fn(async (): Promise<typeof STORY_RATES | null> => null)
      let changed = () => {}
      let query: unknown = {}
      await open(
        {
          listings: [
            sellerListing('Mixed', 'A', 'Ring', { amount: 1, currency: 'divine' }),
            sellerListing('Mixed', 'B', 'Ring', chaos(100)),
          ],
        },
        {
          getRates,
          getQuery: () => query,
          subscribe: (cb) => {
            changed = cb
            return () => {}
          },
        },
      )
      expect(screen.queryByText('about')).toBeNull()
      getRates.mockResolvedValue(STORY_RATES)
      query = {}
      await act(async () => changed())
      expect(screen.getByTitle('1.5 divine')).toBeTruthy()
    })

    it('asks for no rates when price conversion is off', async () => {
      const getRates = vi.fn(async () => STORY_RATES)
      const env = makeStoryEnv({ page: 'sellers', query: {}, listings: pair('One', 1, 2) })
      env.settings.getState().update({ enhancers: { equivalentPricing: false } })
      render(<Sidebar env={{ ...env, getRates }} />)
      await act(async () => {})
      expect(getRates).not.toHaveBeenCalled()
      await act(async () => env.settings.getState().update({ enhancers: { equivalentPricing: true } }))
      expect(getRates).toHaveBeenCalledExactlyOnceWith('poe1', 'Standard')
    })

    it('folds a long list', async () => {
      const many = Array.from({ length: 7 }, (_, i) => sellerListing('Bulk', `Item ${i}`, 'Ring', chaos(1)))
      await open({ listings: many })
      expect(rows()).toHaveLength(5)
      fireEvent.click(screen.getByRole('button', { name: 'Show 2 more' }))
      expect(rows()).toHaveLength(7)
    })

    it('says so when the search asks for one listing per seller', async () => {
      await open({ listings: [pair('One', 1, 2)[0]], query: COLLAPSED })
      expect(screen.getByRole('status').textContent).toContain('Collapse Listings by Account')
      cleanup()
      const off = { filters: { trade_filters: { ...COLLAPSED.filters.trade_filters, disabled: true } } }
      await open({ listings: [pair('One', 1, 2)[0]], query: off })
      expect(screen.queryByRole('status')).toBeNull()
    })

    it('shows nothing of the last search on a page without one', async () => {
      await open({ listings: pair('One', 1, 2), url: 'https://www.pathofexile.com/trade/search/Standard' })
      expect(rows()).toEqual([])
      expect(screen.getByText('No listings yet')).toBeTruthy()
    })
  })

  describe('Live page', () => {
    const open = (opts: Parameters<typeof makeStoryEnv>[0]) => {
      const env = makeStoryEnv({ page: 'live', ...opts })
      render(<Sidebar env={env} />)
      return env
    }

    it('empty: says how to get finds', () => {
      open({})
      expect(screen.getByText('No Live Search hits yet')).toBeTruthy()
      expect(screen.queryByRole('button', { name: 'Clear all' })).toBeNull()
    })

    it('shows the finds of every search in order, each with its price, age and matched mods', () => {
      open({
        finds: [liveFind('Doom Band', 'Diamond Ring'), liveFind('', 'Astral Plate', {}, 3)],
      })
      expect(screen.getAllByText(/Doom Band|Astral Plate/).map((e) => e.textContent)).toEqual([
        'Doom Band',
        'Astral Plate',
      ])
      expect(screen.getAllByTitle('12 chaos')).toHaveLength(2)
      expect(screen.getAllByText('+92 to maximum Life')).toHaveLength(2)
      expect(screen.getByText('just now')).toBeTruthy()
      expect(screen.getByText('3m ago')).toBeTruthy()
    })

    it('goes to a listing, removes one, and clears the rest', () => {
      const env = makeStoryEnv({
        page: 'live',
        finds: [liveFind('A', 'Ring'), liveFind('B', 'Ring'), liveFind('C', 'Ring')],
      })
      const [a, b] = env.liveFinds.getState().finds
      const showFind = vi.fn()
      render(<Sidebar env={{ ...env, showFind }} />)
      fireEvent.click(screen.getAllByRole('button', { name: 'Go to listing' })[1])
      expect(showFind).toHaveBeenCalledExactlyOnceWith(b.id)
      fireEvent.click(screen.getAllByRole('button', { name: 'Remove' })[0])
      expect(env.liveFinds.getState().finds.map((f) => f.id)).not.toContain(a.id)
      expect(screen.queryByText('A')).toBeNull()
      fireEvent.click(screen.getByRole('button', { name: 'Clear all' }))
      expect(screen.getByText('No Live Search hits yet')).toBeTruthy()
    })
  })

  describe('Pinned page', () => {
    const open = (opts: Parameters<typeof makeStoryEnv>[0]) => {
      const env = makeStoryEnv({ page: 'pinned', ...opts })
      render(<Sidebar env={env} />)
      return env
    }

    it('empty: shows the empty state and no clear-all', () => {
      open({})
      expect(screen.getByText('No pins yet')).toBeTruthy()
      expect(screen.queryByRole('button', { name: 'Clear all' })).toBeNull()
    })

    it('shows cards newest first with art, name, price, every mod and the search link', () => {
      const a = pinnedItem('Doom Band', 'Diamond Ring')
      const b = pinnedItem('', 'Astral Plate', { searchSlug: null })
      open({ pins: [a, b] })
      const heads = screen.getAllByText(/Doom Band|Astral Plate/).map((e) => e.textContent)
      expect(heads).toEqual(['Astral Plate', 'Doom Band'])
      expect(screen.getAllByTitle('12 chaos')).toHaveLength(2)
      expect(screen.getAllByText('+92 to maximum Life')).toHaveLength(2)
      expect(screen.getAllByText('+30 to Intelligence')).toHaveLength(2)
      expect(screen.queryByText(/SellerOne/)).toBeNull()
      expect(screen.getAllByRole('link', { name: 'Open search' })).toHaveLength(1)
    })

    it('lists mods in the order the game does, without pseudo totals, and says when it is corrupted', () => {
      const p = pinnedItem('Doom Band', 'Diamond Ring')
      const mod = (text: string, kind: ListingMod['kind']) => ({ text, kind, statIds: [], affixName: null, tier: null })
      p.listing.item.mods = [
        mod('An implicit', 'implicit'),
        mod('An explicit', 'explicit'),
        mod('A fractured mod', 'fractured'),
        mod('A corruption enchant', 'enchant'),
        mod('A total', 'pseudo'),
      ]
      p.listing.item.corrupted = true
      open({ pins: [p, pinnedItem('Clean', 'Ring')] })
      const shown = screen.getAllByText(/^An? /).map((e) => e.textContent)
      expect(shown).toEqual(['A corruption enchant', 'An implicit', 'A fractured mod', 'An explicit'])
      expect(screen.getAllByText('Corrupted')).toHaveLength(1)
    })

    it("shows the listing's art, and the art of its base when there is none", () => {
      const a = pinnedItem('Doom Band', 'Diamond Ring')
      a.listing.icon = 'https://web.poecdn.com/ring.png'
      const asked: string[] = []
      const env = open({
        pins: [a, pinnedItem('Old', 'Astral Plate')],
        searchIcon: (r) => (asked.push(r.title), 'x.png'),
      })
      const srcs = [...document.querySelectorAll('li img[src]')].map((i) => i.getAttribute('src'))
      expect(srcs).toContain('https://web.poecdn.com/ring.png')
      expect(srcs).toContain('x.png')
      expect(new Set(asked)).toEqual(new Set(['Old Astral Plate']))
      expect(env.pins.getState().pins).toHaveLength(2)
    })

    it('unpin removes one card; clear-all asks first', () => {
      const env = open({ pins: [pinnedItem('Doom Band', 'Diamond Ring'), pinnedItem('Chimeric', 'Vaal Regalia')] })
      fireEvent.click(screen.getAllByRole('button', { name: 'Unpin' })[0])
      expect(env.pins.getState().pins).toHaveLength(1)
      fireEvent.click(screen.getByRole('button', { name: 'Clear all' }))
      expect(env.pins.getState().pins).toHaveLength(1)
      fireEvent.click(screen.getAllByRole('button', { name: 'Clear all' }).at(-1) as HTMLElement)
      expect(env.pins.getState().pins).toHaveLength(0)
    })

    it('shows the count, and warns near the cap', () => {
      const few = open({ pins: [pinnedItem('A', 'Ring')] })
      expect(few.pins.getState().pins).toHaveLength(1)
      expect(screen.getByText('1/200')).toBeTruthy()
      expect(screen.queryByText(/You can keep 200 pins/)).toBeNull()
      cleanup()
      open({ pins: Array.from({ length: 185 }, (_, i) => pinnedItem(`P${i}`, 'Ring')) })
      expect(screen.getByText('185/200')).toBeTruthy()
      expect(screen.getByText(/You can keep 200 pins/)).toBeTruthy()
    })

    it('read-only: actions disabled, nothing throws', () => {
      open({ readOnly: true, pins: [pinnedItem('Doom Band', 'Diamond Ring')] })
      expect((screen.getByRole('button', { name: 'Unpin' }) as HTMLButtonElement).disabled).toBe(true)
      expect((screen.getByRole('button', { name: 'Clear all' }) as HTMLButtonElement).disabled).toBe(true)
    })
  })
})

describe('page error boundary (I5)', () => {
  const corruptPin = () => {
    const p = pinnedItem('Doom Band', 'Diamond Ring')
    // Bypasses the load guard: a shape no normalizer anticipated, which makes the page throw.
    ;(p.listing.item as { mods: unknown }).mods = { not: 'an array' }
    return p
  }

  it('a throwing page shows a banner; the rest of the sidebar keeps working', () => {
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      const env = makeStoryEnv({ page: 'pinned', pins: [corruptPin()] })
      render(<Sidebar env={env} />)
      expect(screen.getByText('Something broke on this page.')).toBeTruthy()
      // The panel frame is still mounted: header and the side switch work.
      expect(screen.getByRole('heading', { name: 'Pinned' })).toBeTruthy()
      act(() => env.layout.getState().set({ page: 'history' }))
      expect(screen.getByRole('heading', { name: 'History' })).toBeTruthy()
      expect(screen.queryByText('Something broke on this page.')).toBeNull()
    } finally {
      quiet.mockRestore()
    }
  })

  it('offers a reset where the data is disposable, and the page recovers', () => {
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      const env = makeStoryEnv({ page: 'pinned', pins: [corruptPin()] })
      render(<Sidebar env={env} />)
      fireEvent.click(screen.getByRole('button', { name: "Clear this page's data" }))
      expect(env.pins.getState().pins).toHaveLength(0)
      expect(screen.getByText('No pins yet')).toBeTruthy()
    } finally {
      quiet.mockRestore()
    }
  })

  it('offers no reset on bookmarks, which are the source of truth', () => {
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      const env = makeStoryEnv({ page: 'bookmarks' })
      env.bookmarks.setState({ data: { folders: null, trades: [] } as never })
      render(<Sidebar env={env} />)
      expect(screen.getByText('Something broke on this page.')).toBeTruthy()
      expect(screen.queryByRole('button', { name: "Clear this page's data" })).toBeNull()
    } finally {
      quiet.mockRestore()
    }
  })

  it('a corrupt stored pin is dropped on load, before any page sees it', async () => {
    const { createMemoryStorage } = await import('../storage/memory-kv')
    const { createPinsStore } = await import('../pins/store')
    const mem = createMemoryStorage()
    await mem.kv.set('pins', { rev: 1, writer: 'w', data: [pinnedItem('Good', 'Ring'), corruptPin()] })
    const pins = createPinsStore({ kv: mem.kv, hub: mem.hub })
    await pins.hydrate()
    expect(pins.getState().pins.map((p) => p.listing.item.name)).toEqual(['Good'])
    pins.dispose()
  })
})
