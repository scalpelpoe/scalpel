import { Info } from '@icon-park/react'

/** One line of advice next to a hotkey field. */
export function HotkeyTip({ children }: { children: string }): JSX.Element {
  return (
    <p className="text-[11px] text-text-dim flex items-start gap-1.5 m-0 ml-1 mt-1.5">
      <Info
        size={12}
        theme="two-tone"
        fill={['currentColor', 'rgba(255,255,255,0.2)']}
        className="flex shrink-0 mt-[2px]"
      />
      {children}
    </p>
  )
}
