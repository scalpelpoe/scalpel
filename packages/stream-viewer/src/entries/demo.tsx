// Local only: the Twitch video overlay without Twitch, filling the window as it fills the player.
// `/demo.html?id=<profile id>` shows that profile. No build includes this file.
import { paths } from '@scalpel/stream-contract/paths'
import { createRoot } from 'react-dom/client'
import { OverlayView } from '../components/TwitchViews'
import type { TwitchExt } from '../twitch'
import '../styles'

const profileId = new URLSearchParams(location.search).get('id') ?? ''
const CHANNEL = 'demo'

// The overlay looks its streamer up by Twitch channel; send that lookup to the profile instead.
const realFetch = window.fetch.bind(window)
window.fetch = (input, init) =>
  realFetch(
    typeof input === 'string' ? input.replace(paths.headByTwitch(CHANNEL), paths.headByProfile(profileId)) : input,
    init,
  )

const ext: TwitchExt = {
  onAuthorized: (cb) => cb({ channelId: CHANNEL, clientId: '', token: '', userId: '' }),
  onContext: (cb) => cb({ arePlayerControlsVisible: true }, ['arePlayerControlsVisible']),
  listen: () => undefined,
  unlisten: () => undefined,
}

createRoot(document.getElementById('root') as HTMLElement).render(<OverlayView ext={ext} initiallyOpen />)
