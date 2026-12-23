import { useEffect, useRef, useState, type ReactNode } from 'react'
import { CheckSmall } from '@icon-park/react'
import type { StreamCharacterOption, StreamOverview } from '@shared/contracts/stream'
import { SettingSelectBox } from '@renderer/components/primitives/SettingSelectBox'
import { SettingToggleBox } from '@renderer/components/primitives/SettingToggleBox'
import { formatTimeAgo } from '@renderer/shared/trade-results/constants'
import { stripIpcErrorWrapper } from '@renderer/shared/utils'
import { m } from '@shared/paraglide/messages.js'

const AUTO = 'auto'
/** The setup walkthrough on the website; the in-app FAQ has no Scalpel Stream section. */
const GUIDE_URL = 'https://scalpel.fourth.party/faq#stream-setup'
/** The extension's Twitch page. Twitch puts the released version in the URL. */
const EXTENSION_URL = 'https://dashboard.twitch.tv/extensions/0z0lbczjyn280fg37qzfd8fjbcs53d-0.0.1'

/** The part of the page an action belongs to, so its error shows next to the control that failed. */
type ErrorPlace = 'enable' | 'key' | 'link' | 'status' | 'optional'

function GuideButton(): JSX.Element {
  // The negative margin keeps the button from making the heading row taller.
  return (
    <button
      className="text-[11px] text-text-dim shrink-0 px-3 py-[5px] -my-[6px]"
      onClick={() => void window.api.openExternal(GUIDE_URL)}
    >
      {m.settings_stream_guide()}
    </button>
  )
}

function errorText(e: unknown): string {
  return stripIpcErrorWrapper(e instanceof Error ? e.message : String(e))
}

function characterKey(c: { account: string; name: string }): string {
  return `${c.account}|${c.name}`
}

function phaseText(overview: StreamOverview): string {
  const { phase, error } = overview.publisher
  if (phase === 'waiting-for-game') return m.settings_stream_phase_waiting()
  if (phase === 'working') return m.settings_stream_phase_working()
  if (phase === 'idle') return m.settings_stream_phase_idle()
  if (phase === 'error') return m.settings_stream_phase_error({ error: error ?? '' })
  return m.settings_stream_phase_off()
}

/** One numbered setup step. A locked step stays readable, but its controls are off. */
function Step({
  number,
  title,
  help,
  done,
  locked = false,
  children,
}: {
  number: number
  title: string
  help?: string
  done: boolean
  locked?: boolean
  children: ReactNode
}): JSX.Element {
  return (
    <li className={`flex gap-[10px] ${locked ? 'opacity-50' : ''}`}>
      <span
        className={`flex items-center justify-center shrink-0 w-5 h-5 rounded-full border text-[11px] font-bold ${
          done ? 'border-accent bg-accent text-bg-solid' : 'border-accent text-accent'
        }`}
      >
        {done ? (
          <span role="img" aria-label={m.settings_stream_step_done()} className="flex">
            <CheckSmall size={16} theme="outline" fill="currentColor" />
          </span>
        ) : (
          number
        )}
      </span>
      <fieldset disabled={locked} className="flex-1 min-w-0">
        <div className="text-[12px] font-semibold text-text leading-5">{title}</div>
        {help && <p className="text-[11px] text-text-dim mb-[4px]">{help}</p>}
        {children}
      </fieldset>
    </li>
  )
}

/** A text setting saved on blur or Enter. It follows `value` (main may rewrite or
 *  auto-fill it) unless the streamer is mid-edit; `onCommit` resolves to the value main
 *  settled on, or null when the save failed and the draft should stay for another try. */
function CommitTextBox({
  label,
  value,
  placeholder,
  onCommit,
}: {
  label: string
  value: string
  placeholder: string
  onCommit: (text: string) => Promise<string | null>
}): JSX.Element {
  const [draft, setDraft] = useState(value)
  const dirty = useRef(false)

  useEffect(() => {
    if (!dirty.current) setDraft(value)
  }, [value])

  const commit = (): void => {
    if (!dirty.current) return
    if (draft.trim() === value) {
      dirty.current = false
      return
    }
    void onCommit(draft).then((settled) => {
      if (settled === null) return
      dirty.current = false
      // Show what main stored (a pasted URL becomes the account), so a later blur is a no-op.
      setDraft(settled)
    })
  }

  return (
    <section>
      <label>{label}</label>
      <div className="setting-box mt-[2px] min-h-[40px]">
        <input
          className="value flex-1 bg-transparent outline-none"
          value={draft}
          placeholder={placeholder}
          onChange={(e) => {
            dirty.current = true
            setDraft(e.target.value)
          }}
          onBlur={commit}
          onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
        />
      </div>
    </section>
  )
}

/** Scalpel Stream: publishes the streamer's PoE2 gear to the Twitch extension and
 *  public page. State lives in main (see src/main/stream); this section only
 *  renders the overview main broadcasts and forwards the streamer's choices. */
export function StreamSection(): JSX.Element {
  const [overview, setOverview] = useState<StreamOverview | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<{ place: ErrorPlace; text: string } | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [characters, setCharacters] = useState<StreamCharacterOption[]>([])
  const [pairing, setPairing] = useState<{ code: string; expiresUtc: string } | null>(null)
  const [copied, setCopied] = useState<string | null>(null)
  const [confirmingRemove, setConfirmingRemove] = useState(false)
  const [keyDraft, setKeyDraft] = useState('')

  useEffect(() => {
    let alive = true
    window.api
      .streamGetOverview()
      .then((o) => {
        if (!alive) return
        setOverview(o)
      })
      .catch((e) => alive && setLoadError(errorText(e)))
    // Main may auto-fill the account (e.g. once it finds the linked Twitch channel on
    // poe.ninja); CommitTextBox picks that up unless the streamer is mid-edit.
    const off = window.api.onStreamOverview(setOverview)
    return () => {
      alive = false
      off()
    }
  }, [])

  const enabled = overview?.settings.enabled ?? false
  const poeAccount = overview?.settings.poeAccount ?? ''
  const keySet = overview?.characterKeySet ?? false

  useEffect(() => {
    if (!enabled || (!poeAccount && !keySet)) {
      setCharacters([])
      return
    }
    let alive = true
    window.api
      .streamListCharacters()
      .then((list) => alive && setCharacters(list))
      .catch(() => alive && setCharacters([]))
    return () => {
      alive = false
    }
  }, [enabled, poeAccount, keySet])

  const run = async (place: ErrorPlace, action: () => Promise<StreamOverview>): Promise<void> => {
    setBusy(true)
    setError(null)
    try {
      setOverview(await action())
    } catch (e) {
      setError({ place, text: errorText(e) })
    } finally {
      setBusy(false)
    }
  }

  const copy = (label: string, text: string): void => {
    void navigator.clipboard.writeText(text).then(() => {
      setCopied(label)
      setTimeout(() => setCopied((c) => (c === label ? null : c)), 1500)
    })
  }

  /** Save one text setting; resolves to the value main stored, or null when the save failed. */
  const saveText = async (key: 'poeAccount' | 'buildGuideUrl', text: string): Promise<string | null> => {
    let settled: string | null = null
    await run('optional', async () => {
      const next = await window.api.streamUpdateSettings({ [key]: text })
      settled = next.settings[key]
      return next
    })
    return settled
  }

  /** Main checks the key against the endpoint before storing it; a refused key stays in the box. */
  const saveKey = (): void => {
    const key = keyDraft.trim()
    if (!key || busy) return
    void run('key', async () => {
      const next = await window.api.streamSetCharacterKey(key)
      setKeyDraft('')
      return next
    })
  }

  if (!overview) {
    return (
      <section>
        <div className="settings-section-title mt-3">{m.settings_stream_heading()}</div>
        <p className="text-[11px] text-text-dim mt-[6px]">{loadError ?? m.common_loading()}</p>
      </section>
    )
  }

  const pinned = overview.settings.pinnedCharacter
  const characterOptions = [
    { value: AUTO, label: m.settings_stream_character_auto() },
    ...characters.map((c) => ({
      value: characterKey(c),
      label: [c.name, c.league, c.level ? `lvl ${c.level}` : null].filter(Boolean).join(' · '),
    })),
  ]
  if (pinned && !characters.some((c) => characterKey(c) === characterKey(pinned))) {
    characterOptions.push({ value: characterKey(pinned), label: pinned.name })
  }

  const { publisher, profile } = overview
  const linkedChannel = profile?.twitch?.login ?? profile?.twitch?.channelId ?? null

  const errorLine = (place: ErrorPlace): JSX.Element | null =>
    error?.place === place ? <p className="text-[10px] text-danger mt-[4px]">{error.text}</p> : null

  return (
    <section>
      <div className="flex items-center justify-between gap-2 mt-3">
        <div className="settings-section-title">{m.settings_stream_heading()}</div>
        <GuideButton />
      </div>
      <p className="text-[11px] text-text-dim mt-[4px]">{m.settings_stream_intro()}</p>

      <ol className="flex flex-col gap-[14px] mt-[12px]">
        <Step number={1} title={m.settings_stream_step_enable()} done={enabled}>
          <SettingToggleBox
            label={m.settings_stream_enable()}
            checked={enabled}
            inlineLabel
            onChange={(next) =>
              void run('enable', () => (next ? window.api.streamEnable() : window.api.streamDisable()))
            }
          />
          {errorLine('enable')}
        </Step>

        <Step
          number={2}
          title={m.settings_stream_step_key()}
          help={m.settings_stream_step_key_help()}
          done={enabled && keySet}
          locked={!enabled}
        >
          <div className="setting-box mt-[2px] min-h-[40px]">
            {keySet ? (
              <>
                <span className="value text-accent">{m.settings_stream_key_connected()}</span>
                <button
                  className="text-[11px] text-text-dim shrink-0 ml-2 px-3 py-[5px]"
                  disabled={busy}
                  onClick={() => void run('key', () => window.api.streamSetCharacterKey(null))}
                >
                  {m.settings_stream_key_remove()}
                </button>
              </>
            ) : (
              <>
                <input
                  className="value flex-1 bg-transparent outline-none"
                  type="password"
                  autoComplete="off"
                  spellCheck={false}
                  value={keyDraft}
                  aria-label={m.settings_stream_key_placeholder()}
                  placeholder={m.settings_stream_key_placeholder()}
                  onChange={(e) => setKeyDraft(e.target.value)}
                  onBlur={saveKey}
                  onKeyDown={(e) => e.key === 'Enter' && saveKey()}
                />
                <button className="primary" onClick={() => void window.api.openExternal(overview.characterKeyUrl)}>
                  {m.settings_stream_key_get()}
                </button>
              </>
            )}
          </div>
          {errorLine('key')}
          <p className="text-[10px] text-text-dim mt-[4px]">{m.settings_stream_key_hint()}</p>
        </Step>

        <Step
          number={3}
          title={m.settings_stream_step_extension()}
          help={m.settings_stream_step_extension_help()}
          // Scalpel can't see the install itself. A linked channel proves it.
          done={enabled && !!linkedChannel}
          locked={!enabled}
        >
          <div className="setting-box mt-[2px] min-h-[40px]">
            <span className="value">{m.settings_stream_extension()}</span>
            <button className="primary" onClick={() => void window.api.openExternal(EXTENSION_URL)}>
              {m.settings_stream_open_extension()}
            </button>
          </div>
        </Step>

        <Step
          number={4}
          title={m.settings_stream_step_link()}
          help={m.settings_stream_step_link_help()}
          done={enabled && !!linkedChannel}
          locked={!enabled}
        >
          <div className="setting-box mt-[2px] min-h-[40px]">
            {linkedChannel ? (
              <span className="value text-accent">{m.settings_stream_linked_to({ channel: linkedChannel })}</span>
            ) : pairing ? (
              <span className="value font-mono text-[15px] tracking-[0.2em] text-text">{pairing.code}</span>
            ) : (
              <span className="value text-text-dim">{m.settings_stream_not_linked()}</span>
            )}
            {!linkedChannel && (
              <button
                className="primary"
                disabled={busy}
                onClick={() => {
                  setError(null)
                  window.api
                    .streamPairingCode()
                    .then(setPairing)
                    .catch((e) => setError({ place: 'link', text: errorText(e) }))
                }}
              >
                {m.settings_stream_get_code()}
              </button>
            )}
          </div>
          {pairing && !linkedChannel && (
            <p className="text-[10px] text-text-dim mt-[4px]">{m.settings_stream_code_hint()}</p>
          )}
          {errorLine('link')}
        </Step>
      </ol>

      {enabled && (
        <>
          <div className="mt-[14px]">
            <section>
              <label>{m.settings_stream_status()}</label>
              <div className="setting-box mt-[2px] min-h-[40px]">
                {/* Errors say what to do next, so they wrap instead of truncating. */}
                <span
                  className={`value ${publisher.phase === 'error' ? 'text-danger !whitespace-normal break-words' : ''}`}
                >
                  {phaseText(overview)}
                  {publisher.character && ` · ${publisher.character.name}`}
                  {publisher.lastPushUtc &&
                    ` · ${m.settings_stream_published({ ago: formatTimeAgo(publisher.lastPushUtc) })}`}
                </span>
                <button
                  className="primary"
                  disabled={busy}
                  onClick={() => void run('status', () => window.api.streamPushNow())}
                >
                  {m.settings_stream_push_now()}
                </button>
              </div>
              {publisher.capturedGear !== null ? (
                publisher.capturedGear > 0 && (
                  <p className="text-[10px] text-text-dim mt-[4px]">
                    <button
                      className="text-[10px] text-text-dim underline p-0"
                      disabled={busy}
                      onClick={() => void run('status', () => window.api.streamClearCapturedGear())}
                    >
                      {m.settings_stream_clear_captured()}
                    </button>
                  </p>
                )
              ) : publisher.sourceUpdatedUtc ? (
                <p className="text-[10px] text-text-dim mt-[4px]">
                  {keySet
                    ? m.settings_stream_source_live({ ago: formatTimeAgo(publisher.sourceUpdatedUtc) })
                    : m.settings_stream_source_age({ ago: formatTimeAgo(publisher.sourceUpdatedUtc) })}
                  {publisher.patchedSlots.length > 0 &&
                    ` · ${m.settings_stream_patched({ slots: publisher.patchedSlots.join(', ') })}`}
                </p>
              ) : null}
            </section>
            {errorLine('status')}
            {overview.profileError && <p className="text-[10px] text-text-dim mt-[4px]">{overview.profileError}</p>}
          </div>

          <div className="flex flex-col gap-[10px] mt-[18px] pt-[14px] border-t border-border">
            <div className="settings-section-title">{m.settings_stream_optional()}</div>
            <div className="grid grid-cols-2 gap-x-2 gap-y-[10px]">
              <CommitTextBox
                label={m.settings_stream_poe_account()}
                value={poeAccount}
                placeholder={m.settings_stream_poe_account_placeholder()}
                onCommit={(text) => saveText('poeAccount', text)}
              />
              <SettingSelectBox
                label={m.settings_stream_character()}
                value={pinned ? characterKey(pinned) : AUTO}
                options={characterOptions}
                onChange={(v) => {
                  const choice = v === AUTO ? null : (characters.find((c) => characterKey(c) === v) ?? pinned)
                  void run('optional', () =>
                    window.api.streamUpdateSettings({
                      pinnedCharacter: choice ? { account: choice.account, name: choice.name } : null,
                    }),
                  )
                }}
              />
              <SettingToggleBox
                label={m.settings_stream_hide_name()}
                checked={overview.settings.hideCharacterName}
                onChange={(v) => void run('optional', () => window.api.streamUpdateSettings({ hideCharacterName: v }))}
              />
              {/* The filters link is built from the account, so it only means something once there is one. */}
              {poeAccount && (
                <SettingToggleBox
                  label={m.settings_stream_link_filters()}
                  checked={overview.settings.linkItemFilters}
                  onChange={(v) => void run('optional', () => window.api.streamUpdateSettings({ linkItemFilters: v }))}
                />
              )}
              {/* Fills the row the filters toggle leaves. */}
              <div className={poeAccount ? 'col-span-2' : ''}>
                <CommitTextBox
                  label={m.settings_stream_build_guide()}
                  value={overview.settings.buildGuideUrl}
                  placeholder={m.settings_stream_build_guide_placeholder()}
                  onCommit={(text) => saveText('buildGuideUrl', text)}
                />
              </div>
            </div>

            {overview.publicUrl && overview.obsUrl ? (
              <>
                {[
                  { label: m.settings_stream_public_page(), url: overview.publicUrl },
                  { label: m.settings_stream_obs(), url: overview.obsUrl },
                ].map(({ label, url }) => (
                  <section key={label}>
                    <label>{label}</label>
                    <div className="setting-box mt-[2px] min-h-[40px]">
                      <span className="value truncate" title={url}>
                        {url}
                      </span>
                      <button
                        className="text-[11px] text-text-dim shrink-0 ml-2 px-3 py-[5px]"
                        onClick={() => copy(label, url)}
                      >
                        {copied === label ? m.settings_stream_copied() : m.settings_stream_copy()}
                      </button>
                    </div>
                  </section>
                ))}
                <p className="text-[10px] text-text-dim -mt-[4px]">{m.settings_stream_links_hint()}</p>
              </>
            ) : (
              <section>
                <label>{m.settings_stream_links()}</label>
                <p className="text-[10px] text-text-dim mt-[4px]">{m.settings_stream_links_pending()}</p>
              </section>
            )}
          </div>
        </>
      )}

      <div className="mt-[10px]">
        {errorLine('optional')}
        {overview.settings.profileId && (
          <button
            className="self-start text-[11px] px-3 py-1.5 text-text-dim"
            disabled={busy}
            onClick={() => {
              if (!confirmingRemove) {
                setConfirmingRemove(true)
                return
              }
              setConfirmingRemove(false)
              setPairing(null)
              void run('optional', () => window.api.streamDeleteProfile())
            }}
          >
            {confirmingRemove ? m.settings_stream_remove_confirm() : m.settings_stream_remove()}
          </button>
        )}
      </div>
    </section>
  )
}
