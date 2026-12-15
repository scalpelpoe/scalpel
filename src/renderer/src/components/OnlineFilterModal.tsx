import { m } from '@shared/paraglide/messages.js'

interface Props {
  filterName: string
  onDismiss: () => void
}

export function OnlineFilterModal({ filterName, onDismiss }: Props): JSX.Element {
  return (
    <div className="fixed inset-0 flex items-center justify-center z-[1000]" style={{ background: 'rgba(0,0,0,0.6)' }}>
      <div
        className="bg-bg-card border border-border rounded p-6 flex flex-col gap-4"
        style={{ maxWidth: 420, width: '90%' }}
      >
        <h3 className="text-accent text-sm font-bold m-0">{m.online_filter_modal_title()}</h3>

        <p className="text-xs text-text m-0 leading-normal">
          <strong>{filterName}.filter</strong> {m.online_filter_modal_intro_suffix()}
        </p>

        <ol className="text-xs text-text-dim m-0 pl-5" style={{ lineHeight: 1.8 }}>
          <li>{m.online_filter_modal_step1()}</li>
          <li>
            {m.online_filter_modal_step2_prefix()}{' '}
            <strong className="text-text">{m.online_filter_modal_step2_tab()}</strong>{' '}
            {m.online_filter_modal_step2_suffix()}
          </li>
          <li>
            {m.online_filter_modal_step3_under()}{' '}
            <strong className="text-text">{m.online_filter_modal_step3_filters()}</strong>
            {m.online_filter_modal_step3_select()} <strong className="text-accent">{filterName}</strong>{' '}
            {m.online_filter_modal_step3_suffix()}
          </li>
        </ol>

        {/* Placeholder for screenshot */}
        <div
          className="border border-dashed border-border rounded text-center text-text-dim text-[11px] p-6"
          style={{ background: 'rgba(0,0,0,0.2)' }}
        >
          {m.online_filter_modal_placeholder()}
        </div>

        <button className="primary self-end" onClick={onDismiss} style={{ padding: '8px 20px' }}>
          {m.online_filter_modal_got_it()}
        </button>
      </div>
    </div>
  )
}
