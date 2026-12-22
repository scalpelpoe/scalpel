import { createRoot } from 'react-dom/client'
import { createSettingsStore } from '../../settings/store'
import { themeFor, themeVars } from '../../settings/theme'
import { createChromeHub, createKv } from '../../storage/kv'
import { App } from './App'
import './popup.css'

const root = document.getElementById('root')
if (root) {
  const settings = createSettingsStore({ kv: createKv(chrome.storage.local), hub: createChromeHub('local') })
  // The colors first, so the popup doesn't open in one theme and jump to another.
  void settings
    .hydrate()
    .catch(() => {})
    .then(() => {
      const vars = themeVars(themeFor(settings.getState().settings.theme, null))
      for (const [k, v] of Object.entries(vars)) document.documentElement.style.setProperty(k, v)
      createRoot(root).render(<App />)
    })
}
