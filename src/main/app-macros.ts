import type { AppSettings } from '@shared/types'
import { setAppMacros } from './hotkeys'
import { getRegisteredOverlayHotkeys, getRegisteredPluginHotkeys } from './plugins/hotkey-registry'

/** Merge plugin-registered hotkey stubs into a user-defined macro list.
 *  Plugin hotkeys appear with action "plugin:<id>" and an empty hotkey by
 *  default; setAppMacros skips empty-hotkey entries when registering global
 *  shortcuts but the row still surfaces in the settings UI so the user can
 *  bind a key. */
export function withPluginHotkeys(macros: AppSettings['appMacros']): AppSettings['appMacros'] {
  const registeredActions = getRegisteredPluginHotkeys()
  const registeredOverlays = getRegisteredOverlayHotkeys()
  // Omit saved plugin shortcuts while their plugin is not registered so OS
  // global shortcuts are released on uninstall without deleting user settings.
  const out = macros.filter((m) => {
    if (m.action.startsWith('plugin-overlay:')) return registeredOverlays.has(m.action.slice('plugin-overlay:'.length))
    if (m.action.startsWith('plugin:')) return registeredActions.has(m.action.slice('plugin:'.length))
    return true
  })
  const present = new Set(out.map((m) => m.action))
  for (const [pluginId] of registeredActions) {
    const action = `plugin:${pluginId}`
    if (!present.has(action)) out.push({ action, hotkey: '' })
  }
  for (const [pluginId] of registeredOverlays) {
    const action = `plugin-overlay:${pluginId}`
    if (!present.has(action)) out.push({ action, hotkey: '' })
  }
  return out
}

// Caller wires this at startup so refreshAppMacros knows where to read the
// current user-configured macros from. Avoids constructing a second Store.
let _macroSource: () => AppSettings['appMacros'] = () => []

export function initAppMacrosRefresh(macroSource: () => AppSettings['appMacros']): void {
  _macroSource = macroSource
}

/** Re-read the current appMacros from settings and re-apply with plugin
 *  stubs included. Call this whenever a plugin registers a hotkey. */
export function refreshAppMacros(): void {
  setAppMacros(withPluginHotkeys(_macroSource() ?? []))
}
