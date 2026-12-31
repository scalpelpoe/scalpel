import type { UpdateState } from '@shared/contracts/updates'
import { useEffect } from 'react'
import { create } from 'zustand'

export const useUpdateState = create<UpdateState & { justUpdated: string | null }>(() => ({
  updateVersion: null,
  requiresInstaller: false,
  updateProgress: null,
  updateReady: false,
  installing: false,
  brickedRelease: null,
  justUpdated: null,
}))

// One subscription per renderer. A late reply to getUpdateState must not
// overwrite a more recent notification (including a withdrawn release).
export function useUpdateSubscription(): void {
  useEffect(() => {
    let current = true
    let timer: ReturnType<typeof setTimeout> | undefined
    const offState = window.api.onUpdateState((state) => {
      current = false
      useUpdateState.setState(state)
    })
    void window.api.getUpdateState().then((state) => {
      if (current) useUpdateState.setState(state)
    })
    const offApplied = window.api.onUpdateApplied((version) => {
      useUpdateState.setState({ justUpdated: version })
      clearTimeout(timer)
      timer = setTimeout(() => useUpdateState.setState({ justUpdated: null }), 4000)
    })
    return () => {
      current = false
      offState()
      offApplied()
      clearTimeout(timer)
    }
  }, [])
}
