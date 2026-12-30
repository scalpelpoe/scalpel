import { t } from '../../messages'

/** The gold wordmark of Scalpel's title bar, with this extension's name and version. The popup shows the logo
 *  with it; the sidebar has the logo on its rail. */
export function Brand({ version, logo }: { version: string; logo?: string | null }): JSX.Element {
  return (
    <div className="flex items-center gap-2">
      {logo && <img src={logo} alt="" className="w-4 h-4 shrink-0" />}
      <span className="text-accent font-bold tracking-[1px] text-[13px]">{t('popup_title')}</span>
      <span className="text-[10px] text-text-dim">{t('about_version', { version })}</span>
    </div>
  )
}
