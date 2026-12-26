// src/main/filter/intents.ts

export interface MoveBaseTypePayload {
  value: string
  fromTier: string
  /** Family of `fromTier`. Logs written before this was recorded lack it. */
  fromTypePath?: string
  /** The destination already named the base, so the edit added nothing to it.
   *  Logs written before this was recorded lack it. */
  alreadyNamed?: true
}

export interface RemoveBaseTypePayload {
  value: string
}

export interface AddBaseTypePayload {
  value: string
  /** Set when the user moved the base off a block that never named it, such as a
   *  catch-all. Absent when the add is the second half of a hide. */
  fromTier?: string
  /** The destination already named the base, so the edit added nothing to it.
   *  Logs written before this was recorded lack it. */
  alreadyNamed?: true
}

export interface SetVisibilityPayload {
  visibility: 'Show' | 'Hide' | 'Minimal'
}

export interface SetThresholdPayload {
  condition: 'StackSize' | 'Quality' | 'MemoryStrands'
  operator: string
  value: number
}

export interface SetActionPayload {
  action: string
  values: string[]
}

export type IntentPayload =
  | { type: 'move-basetype'; payload: MoveBaseTypePayload }
  | { type: 'remove-basetype'; payload: RemoveBaseTypePayload }
  | { type: 'add-basetype'; payload: AddBaseTypePayload }
  | { type: 'set-visibility'; payload: SetVisibilityPayload }
  | { type: 'set-threshold'; payload: SetThresholdPayload }
  | { type: 'set-action'; payload: SetActionPayload }

export interface Intent {
  type: 'move-basetype' | 'remove-basetype' | 'add-basetype' | 'set-visibility' | 'set-threshold' | 'set-action'
  target: { typePath: string; tier: string }
  payload:
    | MoveBaseTypePayload
    | RemoveBaseTypePayload
    | AddBaseTypePayload
    | SetVisibilityPayload
    | SetThresholdPayload
    | SetActionPayload
  timestamp: number
}

export interface IntentLog {
  filterName: string
  intents: Intent[]
}
