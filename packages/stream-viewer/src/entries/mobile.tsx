import { createRoot } from 'react-dom/client'
import { MobileView } from '../components/TwitchViews'
import '../styles'
import { reloadExtension } from './reload'

createRoot(document.getElementById('root') as HTMLElement).render(
  <MobileView ext={window.Twitch?.ext} reload={reloadExtension} />,
)
