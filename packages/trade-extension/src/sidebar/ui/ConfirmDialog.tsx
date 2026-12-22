import { t } from '../../messages'
import { SMALL_BTN } from './classes'
import { Dialog } from './Dialog'

/** A destructive yes/no: Cancel and a danger button labelled with the action. */
export function ConfirmDialog({
  message,
  confirmLabel,
  onConfirm,
  onClose,
}: {
  message: string
  confirmLabel: string
  onConfirm: () => void
  onClose: () => void
}): JSX.Element {
  return (
    <Dialog
      title={confirmLabel}
      onClose={onClose}
      actions={
        <>
          <button type="button" className={SMALL_BTN} onClick={onClose}>
            {t('editor_cancel')}
          </button>
          <button
            type="button"
            className={`${SMALL_BTN} font-semibold text-white bg-danger hover:!bg-[var(--danger-bg)]`}
            onClick={() => {
              onConfirm()
              onClose()
            }}
          >
            {confirmLabel}
          </button>
        </>
      }
    >
      <p className="text-xs text-text leading-normal">{message}</p>
    </Dialog>
  )
}
