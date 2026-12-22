import { GITHUB_REPO_URL, SCALPEL_SITE_URL } from '@shared/endpoints'
import { useMemo } from 'react'
import changelogSource from '../../../CHANGELOG.md?raw'
import { t } from '../../messages'
import { type ChangelogBlock, parseChangelog } from '../changelog'
import { Brand } from '../ui/Brand'
import { LINK_BTN_PRIMARY } from '../ui/classes'

/** The installed version; stories and tests have no extension runtime, so they get a fixed fallback. */
export function extensionVersion(): string {
  try {
    const rt = (globalThis as { chrome?: { runtime?: { getManifest?: () => { version?: string } } } }).chrome?.runtime
    return rt?.getManifest?.().version ?? '0.1.0'
  } catch {
    return '0.1.0'
  }
}

/** Changelog blocks as React elements; every string is a text node (R16). */
export function Changelog({ source = changelogSource }: { source?: string }): JSX.Element {
  const blocks = useMemo(() => parseChangelog(source), [source])
  return (
    <div className="flex flex-col gap-[6px]">
      {blocks.map((b: ChangelogBlock, i) => {
        // The list is positional and static, so the index is a stable key.
        if (b.kind === 'heading')
          return b.level === 2 ? (
            <h3 key={i} className="mt-2 text-xs font-semibold text-text">
              {b.text}
            </h3>
          ) : (
            <h4 key={i} className="text-[11px] font-semibold text-text-dim">
              {b.text}
            </h4>
          )
        if (b.kind === 'list')
          return (
            <ul key={i} className="list-disc pl-[16px] text-[11px] text-text-dim">
              {b.items.map((item, j) => (
                <li key={j}>{item}</li>
              ))}
            </ul>
          )
        return (
          <p key={i} className="text-[11px] text-text-dim">
            {b.text}
          </p>
        )
      })}
    </div>
  )
}

export function AboutPage(): JSX.Element {
  return (
    <div className="flex flex-col gap-3 text-xs">
      <Brand version={extensionVersion()} />
      <div>
        <h2 className="settings-section-title mb-1">{t('about_scalpel_title')}</h2>
        <p className="text-text-dim text-[11px]">{t('about_scalpel')}</p>
        <a
          href={SCALPEL_SITE_URL}
          target="_blank"
          rel="noreferrer noopener"
          className={`${LINK_BTN_PRIMARY} mt-2 px-3 py-1.5`}
        >
          {t('about_scalpel_link')}
        </a>
      </div>
      <div>
        <h2 className="settings-section-title mb-1">{t('about_credit_title')}</h2>
        <p className="text-text-dim text-[11px]">{t('about_credit')}</p>
      </div>
      <a
        href={GITHUB_REPO_URL}
        target="_blank"
        rel="noreferrer noopener"
        className="text-accent text-[11px] hover:underline"
      >
        {t('about_source')}
      </a>
      <section className="flex flex-col gap-1.5">
        <h2 className="settings-section-title">{t('about_changelog')}</h2>
        <Changelog />
      </section>
    </div>
  )
}
