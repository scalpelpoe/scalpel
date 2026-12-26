import { Info } from '@icon-park/react'
import { HoverTooltip } from './HoverTooltip'

/** An (i) icon beside a settings label that shows `text` on hover. Pass `id` to
 *  point a control's aria-describedby at the screen-reader copy. */
export function InfoHint({ text, id }: { text: string; id?: string }): JSX.Element {
  return (
    <>
      <HoverTooltip
        text={<div className="w-[240px] whitespace-normal font-normal">{text}</div>}
        className="ml-1 align-middle -top-px"
      >
        <Info size={12} theme="outline" fill="currentColor" className="flex shrink-0 text-text-dim" />
      </HoverTooltip>
      <span id={id} className="sr-only">
        {text}
      </span>
    </>
  )
}
