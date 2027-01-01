import { useState, type ReactNode } from 'react'
import { Down, Right, Up } from '@icon-park/react'
import { IP } from './constants'

interface CollapsibleSectionProps {
  /** Fully-styled header label node. The call site owns its typography so
   *  this component imposes none. */
  title: ReactNode
  defaultOpen?: boolean
  /** Extra classes appended to the header row (e.g. padding) so call sites
   *  that need different header spacing keep it. */
  headerClassName?: string
  /** 'right' puts the chevron at the far edge, for card headers that lead with an icon. */
  chevron?: 'left' | 'right'
  onToggle?: (open: boolean) => void
  children: ReactNode
}

export function CollapsibleSection({
  title,
  defaultOpen = false,
  headerClassName,
  chevron = 'left',
  onToggle,
  children,
}: CollapsibleSectionProps): JSX.Element {
  const [open, setOpen] = useState(defaultOpen)
  return (
    <div>
      <div
        onClick={() => {
          setOpen(!open)
          onToggle?.(!open)
        }}
        className={['flex items-center gap-[6px] cursor-pointer select-none', headerClassName]
          .filter(Boolean)
          .join(' ')}
      >
        {chevron === 'left' && (
          <span className="flex -mt-px">{open ? <Down size={12} {...IP} /> : <Right size={12} {...IP} />}</span>
        )}
        {title}
        {chevron === 'right' && (
          <span className="flex ml-auto shrink-0">{open ? <Up size={12} {...IP} /> : <Down size={12} {...IP} />}</span>
        )}
      </div>
      {open && children}
    </div>
  )
}
