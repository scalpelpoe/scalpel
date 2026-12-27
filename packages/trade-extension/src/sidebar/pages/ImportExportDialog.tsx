import { useState } from 'react'
import { parseBackup } from '../../bookmarks/bt-format'
import { t } from '../../messages'
import type { Game } from '../../site/location'
import { useEnv } from '../env'
import { usePage, useStoreStatus } from '../hooks'
import { legacyCount, otherGameCounts, planImport } from '../import-plan'
import { Banner } from '../ui/Banner'
import { FIELD, SMALL_BTN } from '../ui/classes'
import { Dialog } from '../ui/Dialog'

export interface ImportResult {
  /** Folders added (importParsed's `added` also counts trades, so this comes from the parse). */
  imported: number
  /** Folder entries left out: unreadable, plus `duplicates`. */
  skipped: number
  /** Of `skipped`, exact copies of folders already saved. */
  duplicates?: number
  /** Trades dropped inside otherwise readable folders. */
  skippedTrades: number
  /** Imported folders per other game (they don't show on this game's page). */
  otherGame?: Partial<Record<Game, number>>
  /** Imported searches that only have an old short id, which the site may have dropped. */
  legacy?: number
  /** The store refused the write. */
  error?: string
}

const GAME_NAMES: Record<Game, string> = { poe1: 'PoE1', poe2: 'PoE2' }

export function importSummary(r: ImportResult): string {
  if (r.error) return t('import_failed', { error: r.error })
  if (r.imported === 0 && r.skipped === 0) return t('import_nothing')
  const lines = [t('import_result_folders', { count: r.imported })]
  if (r.skipped > 0) {
    const copies = r.duplicates ? ` ${t('import_result_duplicates', { count: r.duplicates })}` : ''
    lines.push(`${t('import_result_skipped', { count: r.skipped })}${copies}.`)
  }
  if (r.skippedTrades > 0) lines.push(t('import_result_trades', { count: r.skippedTrades }))
  const otherGames = Object.entries(r.otherGame ?? {}).map(([game, count]) =>
    t('import_result_other_game', { count: count ?? 0, game: GAME_NAMES[game as Game] }),
  )
  if (r.legacy) otherGames.push(t('import_result_legacy'))
  return [...lines, ...otherGames].join(' ')
}

/** Whether something didn't import, may not open, or won't show on this page. A clean import says nothing. */
const needsNotice = (r: ImportResult) =>
  Boolean(r.error) ||
  r.imported === 0 ||
  r.skipped > 0 ||
  r.skippedTrades > 0 ||
  Boolean(r.legacy) ||
  Object.keys(r.otherGame ?? {}).length > 0

export function ImportResultBanner({
  result,
  onDismiss,
}: {
  result: ImportResult
  onDismiss?: () => void
}): JSX.Element {
  return (
    <Banner tone="warn" onDismiss={onDismiss}>
      {importSummary(result)}
    </Banner>
  )
}

/**
 * Paste a single exported folder or a whole backup (Better Trading's format, which we also write).
 * It closes itself once something was imported. The page gets a result to show only when there was a problem.
 */
export function ImportDialog({
  onClose,
  onImported,
  initialResult = null,
}: {
  onClose: () => void
  onImported: (problem: ImportResult | null) => void
  initialResult?: ImportResult | null
}): JSX.Element {
  const env = useEnv()
  const status = useStoreStatus(env.bookmarks)
  const { game } = usePage(env)
  const [text, setText] = useState('')
  const [result, setResult] = useState<ImportResult | null>(initialResult)

  const run = () => {
    const parsed = parseBackup(text)
    const { fresh, duplicates } = planImport(env.bookmarks.getState().data, parsed.folders)
    const base = { skipped: parsed.skipped + duplicates, duplicates, skippedTrades: parsed.skippedTrades }
    if (fresh.length > 0) {
      try {
        env.bookmarks.getState().importParsed(fresh)
      } catch (e) {
        setResult({ ...base, imported: 0, error: e instanceof Error ? e.message : String(e) })
        return
      }
    }
    const done = {
      ...base,
      imported: fresh.length,
      otherGame: otherGameCounts(fresh, game),
      legacy: legacyCount(fresh),
    }
    if (fresh.length > 0) return onImported(needsNotice(done) ? done : null)
    if (duplicates > 0) setText('')
    setResult(done)
  }

  return (
    <Dialog
      title={t('import_title')}
      onClose={onClose}
      actions={
        <>
          <button type="button" className={SMALL_BTN} onClick={onClose}>
            {t('import_close')}
          </button>
          <button
            type="button"
            className={`primary ${SMALL_BTN}`}
            disabled={!status.writable || text.trim() === ''}
            onClick={run}
          >
            {t('import_submit')}
          </button>
        </>
      }
    >
      <p className="text-[11px] text-text-dim">{t('import_hint')}</p>
      <textarea
        className={`${FIELD} font-mono resize-y`}
        rows={5}
        spellCheck={false}
        value={text}
        placeholder={t('import_placeholder')}
        onChange={(e) => {
          setText(e.target.value)
          setResult(null)
        }}
      />
      {result && <ImportResultBanner result={result} />}
    </Dialog>
  )
}

/** Shows export text to copy: one folder, or the full backup. */
export function ExportDialog({ title, text, onClose }: { title: string; text: string; onClose: () => void }) {
  const env = useEnv()
  const [copied, setCopied] = useState(false)
  return (
    <Dialog
      title={title}
      onClose={onClose}
      actions={
        <>
          <button type="button" className={SMALL_BTN} onClick={onClose}>
            {t('import_close')}
          </button>
          <button
            type="button"
            className={`primary ${SMALL_BTN}`}
            onClick={() =>
              void env.copyText(text).then(
                () => setCopied(true),
                () => {},
              )
            }
          >
            {copied ? t('export_copied') : t('export_copy')}
          </button>
        </>
      }
    >
      <p className="text-[11px] text-text-dim">{t('export_hint')}</p>
      <textarea
        className={`${FIELD} font-mono resize-y`}
        rows={5}
        readOnly
        spellCheck={false}
        value={text}
        onFocus={(e) => e.currentTarget.select()}
      />
    </Dialog>
  )
}
