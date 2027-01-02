import { Label } from '@renderer/components/primitives/Label'
import { useState } from 'react'
import { t } from '../../messages'
import type { Game } from '../../site/location'
import { FIELD, SMALL_BTN } from '../ui/classes'
import { Dialog } from '../ui/Dialog'
import { IconPicker } from './IconPicker'

export interface FolderDraft {
  title: string
  icon: string | null
}

const EDITOR_TITLES = {
  folder: { new: 'editor_new_title', edit: 'editor_edit_title' },
  sub: { new: 'folder_new_sub', edit: 'editor_edit_sub_title' },
} as const

/** Create or edit a folder: a name and an optional icon. */
export function FolderEditor({
  game,
  initial,
  sub = false,
  onSave,
  onCancel,
}: {
  game: Game
  /** Null to create a new folder. */
  initial: FolderDraft | null
  /** A subfolder shows no icon, so it has none to pick. */
  sub?: boolean
  onSave: (draft: FolderDraft) => void
  onCancel: () => void
}): JSX.Element {
  const [title, setTitle] = useState(initial?.title ?? '')
  const [icon, setIcon] = useState<string | null>(initial?.icon ?? null)
  const canSave = title.trim().length > 0
  const save = () => canSave && onSave({ title: title.trim(), icon })
  return (
    <Dialog
      title={t(EDITOR_TITLES[sub ? 'sub' : 'folder'][initial ? 'edit' : 'new'])}
      onClose={onCancel}
      actions={
        <>
          <button type="button" className={SMALL_BTN} onClick={onCancel}>
            {t('editor_cancel')}
          </button>
          <button type="button" className={`primary ${SMALL_BTN}`} disabled={!canSave} onClick={save}>
            {initial ? t('editor_save') : t('editor_create')}
          </button>
        </>
      }
    >
      <div>
        <Label htmlFor="st-title">{t('editor_name_label')}</Label>
        <input
          id="st-title"
          type="text"
          className={FIELD}
          value={title}
          maxLength={80}
          placeholder={t('editor_name_placeholder')}
          onChange={(e) => setTitle(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== 'Enter') return
            // Cancel the keypress too: focus returns to the opener on close, which would take it as a click.
            e.preventDefault()
            save()
          }}
        />
      </div>
      {!sub && <IconPicker game={game} value={icon} onChange={setIcon} />}
    </Dialog>
  )
}
