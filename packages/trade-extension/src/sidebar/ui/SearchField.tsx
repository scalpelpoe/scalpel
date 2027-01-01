import { CloseSmall, Search } from '@icon-park/react'
import { IP } from '@renderer/shared/icon-config'
import { t } from '../../messages'
import { FIELD, GHOST_ICON_BTN } from './classes'

/** The box that narrows a page down to what you type. */
export function SearchField({
  value,
  onChange,
  label,
}: {
  value: string
  onChange: (value: string) => void
  label: string
}): JSX.Element {
  return (
    <div className="relative flex items-center">
      <span className="absolute left-2 text-text-dim pointer-events-none flex items-center" aria-hidden>
        <Search {...IP} size={12} />
      </span>
      <input
        type="text"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={label}
        aria-label={label}
        className={`${FIELD} pl-7 pr-7`}
      />
      {value && (
        <button
          type="button"
          aria-label={t('search_clear')}
          onClick={() => onChange('')}
          className={`${GHOST_ICON_BTN} absolute right-1`}
        >
          <CloseSmall {...IP} size={12} />
        </button>
      )}
    </div>
  )
}
