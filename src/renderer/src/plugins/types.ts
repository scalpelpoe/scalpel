import type { PoeItem, Zone } from '@shared/types'

export type PluginContextFactoryDeps = {
  pluginId: string
  pluginVersion: string
  scalpelVersion: string
  getPoeVersion: () => 1 | 2
  getLeague: () => string
  getLeagues: (version: 1 | 2) => Promise<readonly string[]>
  getCurrentItem: () => PoeItem | null
  getCurrentZone: () => Zone | null
  subscribeCurrentItem: (h: (i: PoeItem) => void) => () => void
  subscribeCurrentZone: (h: (z: Zone) => void) => () => void
  subscribeLeagueChange: (h: (l: string) => void) => () => void
  onLogLine: (handler: (line: string) => void) => () => void
  getRecentLogLines: (count?: number) => Promise<string[]>
  onAppEvent: (handler: (event: import('../../../plugin-sdk/src/types').AppEvent) => void) => () => void
  openExternal: (url: string) => void
  storage: {
    get: (key: string) => Promise<unknown>
    set: (key: string, value: unknown) => Promise<void>
    delete: (key: string) => Promise<void>
    keys: () => Promise<string[]>
  }
  gameConfig: {
    read: () => Promise<{ content: string; path: string }>
    write: (content: string) => Promise<{ backupPath: string | null }>
    onChange: (handler: () => void) => () => void
  }
  filter: {
    read: () => Promise<import('../../../plugin-sdk/src/types').LoadedFilter | null>
    moveBaseTypes: (
      req: import('../../../plugin-sdk/src/types').FilterMoveRequest,
    ) => Promise<import('../../../plugin-sdk/src/types').FilterMoveResult>
    onChange: (handler: () => void) => () => void
  }
  prices: {
    getSkillPrice: (
      name: string,
      level: number,
    ) => Promise<(import('@shared/types').PriceEntry & { sampleSize: number; updatedAt: number }) | null>
    getPrices: (opts?: {
      category?: string
    }) => Promise<{ prices: import('@shared/types').PriceEntry[]; updatedAt: number | null }>
    refresh: () => Promise<void>
    onChange: (handler: () => void) => () => void
  }
  registerTab: (
    pluginId: string,
    opts: {
      label: string
      icon: string
      render: (container: HTMLElement) => (() => void) | void
    },
  ) => void
  registerHotkey: (pluginId: string, opts: { label: string }, handler: () => void) => void
  openTab: (pluginId: string) => void
  copyAndEvaluateItem: (opts?: {
    showOverlay?: boolean
    dispatch?: boolean
  }) => Promise<import('@shared/types').PoeItem | null>
  captureGameWindow: (
    region?: import('../../../plugin-sdk/src/types').GameRect,
  ) => Promise<import('../../../plugin-sdk/src/types').GameCapture | null>
  getCursorPosition: () => Promise<{ x: number; y: number } | null>
  openRadialMenu: (
    pluginId: string,
    items: import('../../../plugin-sdk/src/types').RadialMenuItem[],
  ) => Promise<string | null>
  media: {
    getSession: () => Promise<import('../../../plugin-sdk/src/types').MediaSession | null>
    onChange: (handler: (session: import('../../../plugin-sdk/src/types').MediaSession | null) => void) => () => void
    playPause: () => void
    next: () => void
    previous: () => void
  }
  registerOverlay: (pluginId: string, opts: import('../../../plugin-sdk/src/types').RegisterOverlayOptions) => void
  openOverlay: (pluginId: string) => void
  closeOverlay: (pluginId: string) => void
  isOverlayVisible: (pluginId: string) => Promise<boolean>
}
