import {
  BRAILLE_BLANK, BRAILLE_LETTER_SIGN, isMorsePrefix, NUMBER_SIGN, type Mode,
} from "./codec"

export type ModeSwitchState = {
  mode: Mode
  pending: Mode | null
}

export type BrailleKeyboardMode = "letters" | "numbers"

export type BrailleKeyboardState =
  | { status: "ready"; mode: BrailleKeyboardMode }
  | { status: "selecting"; dots: number[]; mode: "letters"; previousMode: BrailleKeyboardMode }
  | { status: "selecting-number"; dots: number[]; mode: BrailleKeyboardMode }

export type BrailleKeyboardEvent =
  | { type: "dot"; dot: number }
  | { type: "number-dot"; dot: number }
  | { type: "commit-number" }
  | { type: "commit" }
  | { type: "space" }

export type BrailleTransition = {
  state: BrailleKeyboardState
  output: string
  committedCell: boolean
}

export type MorseKeyboardState =
  | { status: "ready" }
  | { status: "composing"; prefix: string }
  | { status: "invalid" }

export type MorseKeyboardEvent =
  | { type: "signal"; signal: "." | "-" }
  | { type: "gap"; kind: "character" | "word" }

export type MorseTransition = {
  state: MorseKeyboardState
  accepted: boolean
  gap: "character" | "word" | null
}

export const initialModeSwitch = (mode: Mode): ModeSwitchState => ({ mode, pending: null })
export const initialBrailleKeyboard = (mode: BrailleKeyboardMode = "letters"): BrailleKeyboardState =>
  ({ status: "ready", mode })
export const initialMorseKeyboard = (): MorseKeyboardState => ({ status: "ready" })

export function brailleStateFromInput(input: string): BrailleKeyboardState {
  const currentWord = input.split(/[ \n\u2800]/).pop() ?? ""
  const numberSign = currentWord.lastIndexOf(NUMBER_SIGN)
  const letterSign = currentWord.lastIndexOf(BRAILLE_LETTER_SIGN)
  return initialBrailleKeyboard(numberSign > letterSign ? "numbers" : "letters")
}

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
  if (!Number.isInteger(dot) || dot < 1 || dot > 6 || state.status === "selecting-number") return state
  const previousMode = state.status === "selecting" ? state.previousMode : state.mode
  const dots = state.status === "selecting" ? state.dots : []
  const nextDots = dots.includes(dot) ? dots.filter((value) => value !== dot) : [...dots, dot]
  return nextDots.length
    ? { status: "selecting", dots: nextDots, mode: "letters", previousMode }
    : initialBrailleKeyboard(previousMode)
}

function toggleNumberDot(state: BrailleKeyboardState, dot: number): BrailleKeyboardState {
  if (!Number.isInteger(dot) || dot < 1 || dot > 6 || state.status === "selecting") return state
  const dots = state.status === "selecting-number" ? state.dots : []
  const nextDots = dots.includes(dot) ? dots.filter((value) => value !== dot) : [...dots, dot]
  return nextDots.length
    ? { status: "selecting-number", dots: nextDots, mode: state.mode }
    : initialBrailleKeyboard(state.mode)
}

export function transitionBraille(
  state: BrailleKeyboardState,
  event: BrailleKeyboardEvent,
  makeCell: (dots: number[]) => string,
): BrailleTransition {
  if (event.type === "dot") {
    const nextState = toggleBrailleDot(state, event.dot)
    return { state: nextState, output: "", committedCell: false }
  }

  if (event.type === "number-dot") {
    const nextState = toggleNumberDot(state, event.dot)
    return { state: nextState, output: "", committedCell: false }
  }

  if (event.type === "commit-number") {
    if (state.status !== "selecting-number") return { state, output: "", committedCell: false }
    const cell = makeCell(state.dots)
    return {
      state: initialBrailleKeyboard("numbers"),
      output: `${state.mode === "numbers" ? "" : NUMBER_SIGN}${cell}`,
      committedCell: true,
    }
  }

  const cell = state.status === "ready" ? null : makeCell(state.dots)
  const prefix = state.status === "selecting"
    ? state.previousMode === "numbers" ? BRAILLE_LETTER_SIGN : ""
    : state.status === "selecting-number" && state.mode === "letters" ? NUMBER_SIGN : ""
  const nextState = event.type === "space"
    ? initialBrailleKeyboard()
    : state.status === "selecting"
      ? initialBrailleKeyboard("letters")
      : state.status === "selecting-number"
        ? initialBrailleKeyboard("numbers")
        : initialBrailleKeyboard(state.mode)
  return {
    state: nextState,
    output: `${prefix}${cell ?? ""}${event.type === "space" ? BRAILLE_BLANK : ""}`,
    committedCell: cell !== null,
  }
}

export function finishBrailleCell(
  state: BrailleKeyboardState,
  makeCell: (dots: number[]) => string,
): { state: BrailleKeyboardState; cell: string | null } {
  const transition = transitionBraille(state, { type: "commit" }, makeCell)
  return { state: transition.state, cell: transition.output || null }
}

export function pressBrailleSpace(
  state: BrailleKeyboardState,
  makeCell: (dots: number[]) => string,
): { state: BrailleKeyboardState; output: string; committedCell: boolean } {
  return transitionBraille(state, { type: "space" }, makeCell)
}

export function transitionMorse(
  state: MorseKeyboardState,
  event: MorseKeyboardEvent,
): MorseTransition {
  if (event.type === "signal") {
    if (state.status === "invalid") return { state, accepted: true, gap: null }
    const prefix = `${state.status === "composing" ? state.prefix : ""}${event.signal}`
    return {
      state: isMorsePrefix(prefix) ? { status: "composing", prefix } : { status: "invalid" },
      accepted: true,
      gap: null,
    }
  }

  return {
    state: state.status === "ready" ? state : initialMorseKeyboard(),
    accepted: true,
    gap: event.kind,
  }
}

export function morseStateFromInput(input: string): MorseKeyboardState {
  const prefix = input.match(/(?:^|[\s/])([.-]+)$/)?.[1]
  if (!prefix) return initialMorseKeyboard()
  return isMorsePrefix(prefix) ? { status: "composing", prefix } : { status: "invalid" }
}
