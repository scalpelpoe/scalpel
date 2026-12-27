import { CheckOne, Right } from '@icon-park/react'
import { IP } from '@renderer/shared/icon-config'
import { useEffect, useState } from 'react'
import { askLinkConsent, hasLinkConsent } from '../../link/consent'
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

/** How often a popup that waits for the user to click Allow in Scalpel checks again. */
const RECHECK_MS = 2_000

/** Whether the Scalpel app is there. Empty but full height until we know, so nothing jumps. */
function ScalpelRow({
  checkLink,
  hint,
  start = null,
}: {
  checkLink: () => Promise<boolean>
  hint?: string
  /** What to show before the first answer. */
  start?: false | null
}): JSX.Element {
  const [connected, setConnected] = useState<boolean | null>(start)
  useEffect(() => {
    let mounted = true
    let timer: ReturnType<typeof setTimeout> | undefined
    const show = (v: boolean) => {
      if (!mounted) return
      setConnected(v)
      if (!v && hint) timer = setTimeout(check, RECHECK_MS)
    }
    const check = () => void checkLink().then(show, () => show(false))
    check()
    return () => {
      mounted = false
      clearTimeout(timer)
    }
  }, [checkLink, hint])
  if (connected === null) return <div className="min-h-[40px]" />
  if (!connected)
    return (
      <>
        <div className="setting-box min-h-[40px] text-xs !cursor-default">{t('popup_not_connected')}</div>
        <p className="text-[11px] text-text-dim px-1">{hint ?? t('popup_not_connected_hint')}</p>
        <LinkRow href={SCALPEL_URL} label={t('popup_get_scalpel')} />
      </>
    )
  return (
    <div className="setting-box min-h-[40px] text-xs !cursor-default">
      {t('popup_connected')}
      <span className="text-text-dim">
        <CheckOne {...IP} size={12} />
      </span>
    </div>
  )
}

/** Firefox needs the user's OK before anything goes to Scalpel, so the row starts as a button. */
function FirefoxScalpelRow({ checkLink }: { checkLink: () => Promise<boolean> }): JSX.Element {
  const [ok, setOk] = useState<boolean | null>(null)
  /** They just agreed: Scalpel asks its own question now, so tell them right away. */
  const [agreed, setAgreed] = useState(false)
  useEffect(() => {
    hasLinkConsent().then(setOk, () => setOk(false))
  }, [])
  if (ok === null) return <div className="min-h-[40px]" />
  if (ok || agreed)
    return <ScalpelRow checkLink={checkLink} hint={t('popup_allow_hint')} start={agreed ? false : null} />
  return (
    <button
      type="button"
      // Firefox only shows its question when the request comes straight from the click.
      onClick={() => void askLinkConsent().then(setAgreed, () => {})}
      className="setting-box min-h-[40px] text-xs hover:bg-bg-hover"
    >
      {t('popup_connect')}
      <span className="text-text-dim">
        <Right {...IP} size={12} />
      </span>
    </button>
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
        {import.meta.env.FIREFOX ? <FirefoxScalpelRow checkLink={checkLink} /> : <ScalpelRow checkLink={checkLink} />}
      </nav>
    </main>
  )
}
