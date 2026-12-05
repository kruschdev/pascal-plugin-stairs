import { useSyncExternalStore } from 'react'
import {
  type RailSideMode,
  type StairArchetype,
  type StairCodeEdition,
  type StairConstructionStyle,
  type StairGuardStyle,
  type StairStringerStock,
  type StairTreadSpecies,
  type UnderStairSoffitKind,
} from '../irc/tables'

export type ScheduleTabId = 'flights' | 'framing' | 'balustrades' | 'audit' | 'bom'

export interface StairsUiState {
  codeEdition: StairCodeEdition
  archetype: StairArchetype
  constructionStyle: StairConstructionStyle
  treadSpecies: StairTreadSpecies
  stringerStock: StairStringerStock
  guardStyle: StairGuardStyle
  railSides: RailSideMode
  soffitKind: UnderStairSoffitKind
  floorToFloorRiseIn: number
  clearWidthIn: number
  maxBayLengthIn: number
  cutUpperSlab: boolean
  frameOpening: boolean
  activeScheduleTab: ScheduleTabId
  lastStatusMessage: string | null
  lastError: string | null
}

const DEFAULT_STATE: StairsUiState = {
  codeEdition: 'IRC-2024',
  archetype: 'straight',
  constructionStyle: 'oak-stringer',
  treadSpecies: 'white-oak',
  stringerStock: '2x12',
  guardStyle: 'square-picket',
  railSides: 'both',
  soffitKind: 'half-inch-gypsum',
  floorToFloorRiseIn: 108,
  clearWidthIn: 38,
  maxBayLengthIn: 156,
  cutUpperSlab: true,
  frameOpening: true,
  activeScheduleTab: 'flights',
  lastStatusMessage: null,
  lastError: null,
}

let currentState: StairsUiState = { ...DEFAULT_STATE }
const listeners = new Set<() => void>()

function emitChange(): void {
  for (const listener of listeners) {
    listener()
  }
}

export const stairsUiStore = {
  getState(): StairsUiState {
    return currentState
  },

  setState(patch: Partial<StairsUiState> | ((prev: StairsUiState) => Partial<StairsUiState>)): void {
    const resolved = typeof patch === 'function' ? patch(currentState) : patch
    currentState = { ...currentState, ...resolved }
    emitChange()
  },

  reset(): void {
    currentState = { ...DEFAULT_STATE }
    emitChange()
  },

  subscribe(listener: () => void): () => void {
    listeners.add(listener)
    return () => {
      listeners.delete(listener)
    }
  },
}

export function useStairsUiStore<T = StairsUiState>(
  selector: (state: StairsUiState) => T = (s) => s as unknown as T,
): T {
  return useSyncExternalStore(
    stairsUiStore.subscribe,
    () => selector(stairsUiStore.getState()),
    () => selector(DEFAULT_STATE),
  )
}

export function formatUsd(amount: number): string {
  const safe = Number.isFinite(amount) ? amount : 0
  return `$${safe.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
}

export function formatInches(meters: number): string {
  const inches = Number.isFinite(meters) ? meters / 0.0254 : 0
  return `${(Math.round(inches * 100) / 100).toFixed(2)}"`
}
