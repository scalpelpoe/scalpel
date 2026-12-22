import { CheckOne, Right } from '@icon-park/react'
import { IP } from '@renderer/shared/icon-config'
import { useEffect, useState } from 'react'
import { logoUrl } from '../../asset-url'
import { t } from '../../messages'
import { Brand } from '../../sidebar/ui/Brand'
import { TRADE_SITE_URL } from '../../site/open'

/** The installed version; the popup always runs inside the extension, so the manifest is there. */
const manifestVersion = (): string => {
  try {
    return (
      (
        globalThis as { chrome?: { runtime?: { getManifest?: () => { version?: string } } } }
      ).chrome?.runtime?.getManifest?.().version ?? '0.1.0'
    )
  } catch {
    return '0.1.0'
  }
}

const LINKS = [
  { href: TRADE_SITE_URL.poe1, label: 'popup_open_poe1' },
  { href: TRADE_SITE_URL.poe2, label: 'popup_open_poe2' },
] as const

const SCALPEL_URL = 'https://scalpel.fourth.party'

/** The background knows, or finds out within 2 s. */
const askBackground = async (): Promise<boolean> =>
  (await chrome.runtime.sendMessage<unknown, unknown>({ type: 'linkStatus' })) === true

function LinkRow({ href, label }: { href: string; label: string }): JSX.Element {
  return (
    <a
      href={href}
      target="_blank"
      rel="noreferrer noopener"
      className="setting-box min-h-[40px] text-xs hover:bg-bg-hover"
    >
      {label}
      <span className="text-text-dim">
        <Right {...IP} size={12} />
      </span>
    </a>
  )
}

/** Whether the Scalpel app is there. Empty but full height until we know, so nothing jumps. */
function ScalpelRow({ checkLink }: { checkLink: () => Promise<boolean> }): JSX.Element {
  const [connected, setConnected] = useState<boolean | null>(null)
  useEffect(() => {
    let mounted = true
    const show = (v: boolean) => {
      if (mounted) setConnected(v)
    }
    checkLink().then(show, () => show(false))
    return () => {
      mounted = false
    }
  }, [checkLink])
  if (connected === null) return <div className="min-h-[40px]" />
  if (!connected) return <LinkRow href={SCALPEL_URL} label={t('popup_not_connected')} />
  return (
    <div className="setting-box min-h-[40px] text-xs !cursor-default">
      {t('popup_connected')}
      <span className="text-text-dim">
        <CheckOne {...IP} size={12} />
      </span>
    </div>
  )
}

export function App({
  version = manifestVersion(),
  checkLink = askBackground,
}: {
  version?: string
  checkLink?: () => Promise<boolean>
}): JSX.Element {
  return (
    <main className="w-[260px] p-3 flex flex-col gap-3">
      <header>
        <Brand version={version} logo={logoUrl()} />
      </header>
      <nav className="flex flex-col gap-1.5">
        {LINKS.map((l) => (
          <LinkRow key={l.href} href={l.href} label={t(l.label)} />
        ))}
        {/* Firefox has no link yet: no row at all, so the popup's height never changes. */}
        {!import.meta.env.FIREFOX && <ScalpelRow checkLink={checkLink} />}
      </nav>
    </main>
  )
}
