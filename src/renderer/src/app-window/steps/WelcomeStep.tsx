import { useEffect, useState } from 'react'
import { currentTradeLeague } from '@shared/leagues'
import type { PoeProfileSummary, RuntimeSettings } from '@shared/types'
import { LeagueDropdown } from '../../components/LeagueDropdown'
import { resolveLeagueOptions } from '../../shared/league-options'
import appIcon from '../../../../../resources/icon.png'
import poe1Logo from '../../assets/other/poe1-logo.png'
import poe2Logo from '../../assets/other/poe2-logo.png'
import { IconGlow } from '../../shared/IconGlow'
import type { SelectedGames } from '../constants'
import { NavButtons } from '../NavButtons'
import { selectedGameOrder } from '../onboarding-nav'
import { StepHeader } from '../StepHeader'
import { m } from '@shared/paraglide/messages.js'
import { GameCard } from './shared'

export type LeagueChoices = Partial<Record<1 | 2, string>>

export function WelcomeStep({
  settings,
  selectedGames,
  onSelectedGamesChange,
  onStart,
  canUseDefaults,
  onBackToSettings,
}: {
  settings: RuntimeSettings
  selectedGames: SelectedGames
  onSelectedGamesChange: (g: SelectedGames) => void
  /** Saves the leagues and moves on: to the next step, or with `quick` straight to the last page. */
  onStart: (leagues: LeagueChoices, quick: boolean) => Promise<void>
  canUseDefaults: boolean
  onBackToSettings?: () => void
}): JSX.Element {
  const games = selectedGameOrder(selectedGames)
  const [profiles, setProfiles] = useState<PoeProfileSummary[]>([])
  // Nothing is written until the player moves on. A game whose league they leave alone keeps its
  // profile's league, including a private one the trade list doesn't have.
  const [choices, setChoices] = useState<LeagueChoices>({})
  const [saving, setSaving] = useState(false)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    // Without the list the pickers fall back to the current trade league.
    window.api.listProfiles().then(setProfiles, () => {})
  }, [])

  const start = async (quick: boolean): Promise<void> => {
    if (games.length === 0 || saving) return
    setSaving(true)
    setFailed(false)
    try {
      await onStart(choices, quick)
    } catch {
      setFailed(true)
      setSaving(false)
    }
  }

  const leagueOf = (game: 1 | 2, options: readonly string[]): string => {
    const lastId = game === 2 ? settings.lastProfileIdPoe2 : settings.lastProfileIdPoe1
    const profile =
      profiles.find((p) => p.gameVariant === game && p.id === lastId) ?? profiles.find((p) => p.gameVariant === game)
    return choices[game] ?? (profile?.league || currentTradeLeague(options) || '')
  }

  return (
    <div>
      <IconGlow
        src={appIcon}
        size={64}
        blur={28}
        saturate={2}
        opacity={0.2}
        glowWidth={220}
        glowHeight={220}
        alt="Scalpel"
        className="mb-5"
      />
      <StepHeader title={m.onb_welcome_title()} subtitle={m.onb_welcome_subtitle()} />
      <div className="mb-5">
        <div className="flex gap-6 justify-center">
          <GameCard
            alt={m.onb_poe1_alt()}
            image={poe1Logo}
            selected={selectedGames.poe1}
            onClick={() => onSelectedGamesChange({ ...selectedGames, poe1: !selectedGames.poe1 })}
          />
          <GameCard
            alt={m.onb_poe2_alt()}
            image={poe2Logo}
            selected={selectedGames.poe2}
            onClick={() => onSelectedGamesChange({ ...selectedGames, poe2: !selectedGames.poe2 })}
          />
        </div>
      </div>
      {games.length > 0 && (
        <div className="flex flex-col gap-2 mb-2">
          {games.map((game) => {
            const options = resolveLeagueOptions(settings, game)
            const value = leagueOf(game, options)
            return (
              <div key={game}>
                <LeagueDropdown
                  id={`league-poe${game}-onboarding`}
                  label={game === 1 ? m.onb_prefs_poe1_league() : m.onb_prefs_poe2_league()}
                  value={value}
                  options={value && !options.includes(value) ? [value, ...options] : options}
                  onChange={(league) => setChoices((prev) => ({ ...prev, [game]: league }))}
                />
              </div>
            )
          })}
        </div>
      )}
      {failed && (
        <div role="alert" className="text-[12px] text-danger">
          {m.onb_save_error()}
        </div>
      )}
      <NavButtons
        onNext={() => void start(false)}
        nextLabel={m.common_continue()}
        nextDisabled={games.length === 0 || saving}
        secondaryLabel={m.onb_use_defaults()}
        onSecondary={games.length > 0 && canUseDefaults ? () => void start(true) : undefined}
        onBackToSettings={onBackToSettings}
      />
    </div>
  )
}
