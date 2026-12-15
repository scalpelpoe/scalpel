import { useEffect, useState } from 'react'
import type { GameVariant, PoeProfileSummary, RuntimeSettings } from '@shared/types'
import { DismissibleTip } from '../../shared/DismissibleTip'
import { m } from '@shared/paraglide/messages.js'

function filterName(profile: PoeProfileSummary): string {
  return profile.filterPath ? profile.filterPath.replace(/^.*[\\/]/, '') : m.profiles_none_filter()
}

function inGameFilterName(profile: PoeProfileSummary): string | null {
  if (!profile.filterPath) return null
  return profile.filterPath.replace(/^.*[\\/]/, '').replace(/\.filter$/i, '')
}

function defaultProfileName(variant: GameVariant): string {
  return variant === 2 ? m.profiles_default_poe2() : m.profiles_default_poe1()
}

export function ProfileManagerTab({
  settings,
  onSettingsChange,
  onEditProfile,
}: {
  settings: RuntimeSettings
  onSettingsChange: (settings: RuntimeSettings) => void
  onEditProfile: (profile: PoeProfileSummary) => void
}): JSX.Element {
  const [profiles, setProfiles] = useState<PoeProfileSummary[]>([])
  const [switchedFilterName, setSwitchedFilterName] = useState<string | null>(null)
  const [draft, setDraft] = useState<
    | { kind: 'create'; gameVariant: GameVariant; name: string }
    | { kind: 'duplicate'; sourceId: string; name: string }
    | { kind: 'rename'; sourceId: string; name: string }
    | null
  >(null)
  const [error, setError] = useState<string | null>(null)

  const reloadProfiles = async (): Promise<void> => {
    setProfiles(await window.api.listProfiles())
  }

  useEffect(() => {
    void reloadProfiles()
  }, [])

  const activate = async (profile: PoeProfileSummary): Promise<void> => {
    setError(null)
    const result = await window.api.setActiveProfile(profile.id)
    if (!result.ok && 'requiresRestart' in result) {
      const confirmed = window.confirm(m.profiles_confirm_restart({ game: result.targetGame }))
      if (!confirmed) return
      const restartResult = await window.api.setActiveProfile(profile.id, true)
      if (!restartResult.ok) {
        setError(m.profiles_switch_error())
        return
      }
      if ('settings' in restartResult) {
        onSettingsChange(restartResult.settings)
        setSwitchedFilterName(inGameFilterName(profile))
        await reloadProfiles()
      }
      if ('devRestartRequired' in restartResult) {
        setError(m.profiles_dev_restart())
      }
      return
    }
    if (!result.ok) {
      setError(result.error)
      return
    }
    if (!('settings' in result)) return
    onSettingsChange(result.settings)
    setSwitchedFilterName(inGameFilterName(profile))
    await reloadProfiles()
  }

  const submitDraft = async (): Promise<void> => {
    if (!draft) return
    const name = draft.name.trim()
    if (!name) {
      setError(m.profiles_name_required())
      return
    }
    setError(null)
    try {
      if (draft.kind === 'create') {
        await window.api.createProfile({ name, gameVariant: draft.gameVariant })
      } else if (draft.kind === 'duplicate') {
        await window.api.duplicateProfile(draft.sourceId, name)
      } else {
        await window.api.renameProfile(draft.sourceId, name)
      }
      setDraft(null)
      await reloadProfiles()
    } catch (err) {
      setError(err instanceof Error ? err.message : m.profiles_save_error())
    }
  }

  const rename = async (profile: PoeProfileSummary): Promise<void> => {
    setDraft({ kind: 'rename', sourceId: profile.id, name: profile.name })
    setError(null)
  }

  const duplicate = async (profile: PoeProfileSummary): Promise<void> => {
    setDraft({ kind: 'duplicate', sourceId: profile.id, name: m.profiles_copy_suffix({ name: profile.name }) })
    setError(null)
  }

  const remove = async (profile: PoeProfileSummary): Promise<void> => {
    if (!window.confirm(m.profiles_confirm_delete({ name: profile.name }))) return
    setError(null)
    await window.api.deleteProfile(profile.id)
    onSettingsChange(await window.api.getSettings())
    await reloadProfiles()
  }

  const groups: Array<{ variant: GameVariant; label: string }> = [
    { variant: 1, label: 'Path of Exile 1' },
    { variant: 2, label: 'Path of Exile 2' },
  ]

  return (
    <>
      <div className="settings-section-title mt-3">{m.profiles_heading()}</div>
      <p className="text-[11px] text-text-dim m-0 -mt-2">{m.profiles_subtitle()}</p>

      <div className="flex flex-col gap-5">
        {switchedFilterName && (
          <DismissibleTip id="profile-manager.itemfilter-command">
            {m.profiles_update_poe_prefix()}{' '}
            <code className="font-mono text-[11px] text-text">/itemfilter {switchedFilterName}</code>{' '}
            {m.profiles_update_poe_suffix()}
          </DismissibleTip>
        )}

        {error && !draft && <p className="text-[11px] text-red-300 m-0">{error}</p>}

        {draft && (
          <section className="rounded border border-border bg-black/20 px-3 py-3 flex flex-col gap-3">
            <label className="text-[11px] text-text-dim">
              {draft.kind === 'create'
                ? m.profiles_new_name()
                : draft.kind === 'duplicate'
                  ? m.profiles_duplicate_name()
                  : m.profiles_rename()}
            </label>
            <input
              value={draft.name}
              onChange={(e) => setDraft({ ...draft, name: e.target.value })}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void submitDraft()
                if (e.key === 'Escape') setDraft(null)
              }}
              className="w-full text-[12px] bg-black/30 rounded px-2 py-[7px] border-none text-text"
              autoFocus
            />
            {error && <p className="text-[11px] text-red-300 m-0">{error}</p>}
            <div className="flex gap-2 justify-end">
              <button className="text-[11px] px-3 py-1.5" onClick={() => setDraft(null)}>
                {m.filter_picker_cancel()}
              </button>
              <button className="primary text-[11px] px-3 py-1.5" onClick={() => void submitDraft()}>
                {m.history_save()}
              </button>
            </div>
          </section>
        )}

        {groups.map(({ variant, label }) => {
          const matching = profiles.filter((profile) => profile.gameVariant === variant)
          return (
            <section key={variant} className="flex flex-col gap-2">
              <div className="flex items-center gap-2">
                <div className="settings-section-title mt-0 flex-1">{label}</div>
                <button
                  className="text-[11px] px-3 py-1.5"
                  onClick={() => {
                    setDraft({ kind: 'create', gameVariant: variant, name: defaultProfileName(variant) })
                    setError(null)
                  }}
                >
                  {m.profiles_new_btn()}
                </button>
              </div>
              {matching.length === 0 ? (
                <p className="text-[11px] text-text-dim m-0">{m.profiles_empty()}</p>
              ) : (
                matching.map((profile) => {
                  return (
                    <div
                      key={profile.id}
                      className="rounded border border-border bg-black/20 px-3 py-2 flex flex-col gap-2"
                    >
                      <div className="flex items-start gap-2">
                        <div className="flex-1 min-w-0">
                          <div className="text-[13px] font-semibold text-text truncate">{profile.name}</div>
                          <div className="text-[11px] text-text-dim truncate">
                            {profile.league || m.profiles_no_league()} - {filterName(profile)}
                          </div>
                        </div>
                        {profile.id === settings.activeProfileId && (
                          <span className="text-[10px] text-accent font-semibold shrink-0">
                            {m.filter_picker_active()}
                          </span>
                        )}
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {profile.id !== settings.activeProfileId && (
                          <button className="primary text-[11px] px-3 py-1.5" onClick={() => void activate(profile)}>
                            {m.profiles_switch()}
                          </button>
                        )}
                        <button className="text-[11px] px-3 py-1.5" onClick={() => onEditProfile(profile)}>
                          {m.profiles_edit()}
                        </button>
                        <button className="text-[11px] px-3 py-1.5" onClick={() => void duplicate(profile)}>
                          {m.profiles_duplicate()}
                        </button>
                        <button className="text-[11px] px-3 py-1.5" onClick={() => void rename(profile)}>
                          {m.profiles_rename_btn()}
                        </button>
                        <button className="text-[11px] px-3 py-1.5 text-text-dim" onClick={() => void remove(profile)}>
                          {m.profiles_delete()}
                        </button>
                      </div>
                    </div>
                  )
                })
              )}
            </section>
          )
        })}
      </div>
    </>
  )
}
