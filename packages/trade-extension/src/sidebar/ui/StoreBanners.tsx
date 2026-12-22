import { t } from '../../messages'
import type { StoreStatus } from '../hooks'
import { Banner } from './Banner'

/** The quiet notices for a persisted store: loading, read-only (newer data), last save failed. */
export function StoreBanners({ status }: { status: StoreStatus }): JSX.Element | null {
  if (!status.ready) return <div className="p-4 text-center text-text-dim text-xs">{t('store_loading')}</div>
  return (
    <>
      {status.readOnly && <Banner>{t('store_read_only')}</Banner>}
      {status.saveError && <Banner tone="warn">{t('store_save_error', { error: status.saveError })}</Banner>}
    </>
  )
}
