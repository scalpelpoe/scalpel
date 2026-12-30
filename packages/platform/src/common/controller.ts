import { OverlayController } from 'electron-overlay-window'
import type { WindowTracker } from '../types'

/** Game window state the controller reports for every backend. */
export type ControllerState = 'events' | 'targetBounds' | 'targetHasFocus'

/** Methods with a controller or no-op default that a backend may omit. */
type ControllerDefaults =
  | 'overlayActive'
  | 'setTargetTitles'
  | 'focusTarget'
  | 'activateOverlay'
  | 'takePointer'
  | 'releasePointer'
  | 'captureKeyboard'
  | 'setInputRects'

/** A window tracker over electron-overlay-window's controller. Backends that
 *  track the game differently still report through the controller, replacing
 *  its methods and emitting its events, so these members read it at call time.
 *  Title and focus calls may be wrapped instead. */
export function controllerTracker(
  backend: Omit<WindowTracker, ControllerState | ControllerDefaults> & Partial<Pick<WindowTracker, ControllerDefaults>>,
): WindowTracker {
  return {
    setInputRects: () => {},
    events: {
      on: (event, listener) => {
        OverlayController.events.on(event, listener)
      },
    },
    get targetBounds() {
      return OverlayController.targetBounds
    },
    get targetHasFocus() {
      return OverlayController.targetHasFocus
    },
    overlayActive: () => false,
    setTargetTitles: (titles) => OverlayController.setTargetTitles(titles),
    focusTarget: () => OverlayController.focusTarget(),
    activateOverlay: () => OverlayController.activateOverlay(),
    takePointer: () => {},
    releasePointer: () => {},
    captureKeyboard: () => {},
    ...backend,
  }
}
