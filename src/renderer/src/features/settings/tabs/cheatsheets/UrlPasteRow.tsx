import { CloseSmall } from '@icon-park/react'
import { m } from '@shared/paraglide/messages.js'

/** Full-width URL paste row that appears under the thumbnails when the user
 *  clicks the link half of the placeholder tile. Mirrors the HotkeyField
 *  chrome (same setting-box height + right-cluster of buttons) so the form
 *  affordance reads the same across cheat-sheet rows. Errors from the
 *  fetch attempt are surfaced via the parent's onError banner, not inline -
 *  this component just owns the input + submit/cancel affordance. */
export function UrlPasteRow({
  value,
  onChange,
  onSubmit,
  onCancel,
}: {
  value: string
  onChange: (v: string) => void
  onSubmit: () => void
  onCancel: () => void
}): JSX.Element {
  return (
    <div className="setting-box" style={{ cursor: 'auto' }}>
      <input
        autoFocus
        type="text"
        placeholder={m.cheatsheets_paste_url()}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') onSubmit()
          if (e.key === 'Escape') onCancel()
        }}
        className="value flex-1 bg-transparent border-none outline-none p-0 m-0 min-w-0"
      />
      <div className="flex items-center gap-2 shrink-0">
        <button
          onClick={onCancel}
          title={m.filter_picker_cancel()}
          className="flex items-center justify-center w-5 h-5 shrink-0 rounded bg-white/[0.06] border-none cursor-pointer text-text-dim p-0 hover:bg-[color:color-mix(in_srgb,var(--danger)_20%,transparent)] hover:text-text"
        >
          <CloseSmall size={14} theme="outline" fill="currentColor" className="flex" />
        </button>
        <button onClick={onSubmit} className="primary">
          {m.cheatsheets_add()}
        </button>
      </div>
    </div>
  )
}
