import type { Mode } from "./codec"

export type ModeSwitchState = {
  mode: Mode
  pending: Mode | null
}

export type BrailleKeyboardState =
  | { status: "ready" }
  | { status: "selecting"; dots: number[] }

export type MorseKeyboardState =
  | { status: "ready" }
  | { status: "composing"; symbols: string }

export const initialModeSwitch = (mode: Mode): ModeSwitchState => ({ mode, pending: null })
export const initialBrailleKeyboard = (): BrailleKeyboardState => ({ status: "ready" })
export const initialMorseKeyboard = (): MorseKeyboardState => ({ status: "ready" })

export function requestModeSwitch(
  state: ModeSwitchState,
  target: Mode,
  hasUnfinishedInput: boolean,
): ModeSwitchState {
  if (target === state.mode) return { mode: state.mode, pending: null }
  if (hasUnfinishedInput) return { mode: state.mode, pending: target }
  return { mode: target, pending: null }
}

export function completeModeSwitch(state: ModeSwitchState): ModeSwitchState {
  return state.pending ? { mode: state.pending, pending: null } : state
}

export function toggleBrailleDot(state: BrailleKeyboardState, dot: number): BrailleKeyboardState {
  const dots = state.status === "selecting" ? state.dots : []
  const nextDots = dots.includes(dot) ? dots.filter((value) => value !== dot) : [...dots, dot]
  return nextDots.length ? { status: "selecting", dots: nextDots } : { status: "ready" }
}

export function finishBrailleCell(
  state: BrailleKeyboardState,
  makeCell: (dots: number[]) => string,
): { state: BrailleKeyboardState; cell: string | null } {
  if (state.status === "ready") return { state, cell: null }
  return { state: initialBrailleKeyboard(), cell: makeCell(state.dots) }
}

export function addMorseSignal(state: MorseKeyboardState, signal: "." | "-"): MorseKeyboardState {
  const symbols = state.status === "composing" ? state.symbols + signal : signal
  return { status: "composing", symbols }
}

export function removeMorseSignal(state: MorseKeyboardState): MorseKeyboardState {
  if (state.status === "ready") return state
  const symbols = state.symbols.slice(0, -1)
  return symbols ? { status: "composing", symbols } : initialMorseKeyboard()
}

export function morseStateFromInput(input: string): MorseKeyboardState {
  const symbols = input.match(/(?:^|[\s/])([.-]+)$/)?.[1]
  return symbols ? { status: "composing", symbols } : initialMorseKeyboard()
}
