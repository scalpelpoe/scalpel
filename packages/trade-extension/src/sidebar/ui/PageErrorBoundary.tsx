import { Component, type ReactNode } from 'react'
import { t } from '../../messages'
import { attempt } from '../hooks'
import { Banner } from './Banner'

interface Props {
  /** Clears the page's own data. Only for disposable data (pins, live finds); omitted for bookmarks, history and settings. */
  onReset?: () => void
  children: ReactNode
}

/**
 * Catches a render error in one sidebar page and shows a banner in its place, so the panel frame,
 * the rail and the other pages keep working. Keyed by page, so switching pages starts clean.
 */
export class PageErrorBoundary extends Component<Props, { failed: boolean }> {
  state = { failed: false }

  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true }
  }

  render(): ReactNode {
    if (!this.state.failed) return this.props.children
    const { onReset } = this.props
    return (
      <Banner tone="warn">
        <span className="flex flex-wrap items-center gap-x-[6px] gap-y-1">
          <span>{t('page_error')}</span>
          {onReset && (
            <button
              type="button"
              className="text-[10px] px-2 py-[3px]"
              onClick={() => {
                attempt(onReset)
                this.setState({ failed: false })
              }}
            >
              {t('page_error_reset')}
            </button>
          )}
        </span>
      </Banner>
    )
  }
}
