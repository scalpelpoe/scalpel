import { Tip } from '@renderer/shared/Tip'
import type { ReactNode } from 'react'
import { t } from '../../messages'

/** Scalpel's tip box as a live status. `warn` for problems the user should know about, `info` otherwise. */
export function Banner({
  tone = 'info',
  onDismiss,
  children,
}: {
  tone?: 'info' | 'warn'
  onDismiss?: () => void
  children: ReactNode
}): JSX.Element {
  return (
    <Tip tone={tone === 'warn' ? 'warn' : 'accent'} onDismiss={onDismiss} dismissLabel={t('banner_dismiss')}>
      <span role="status">{children}</span>
    </Tip>
  )
}
