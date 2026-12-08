export type Mode = "text" | "braille" | "morse"
export const MODES: Mode[] = ["text", "braille", "morse"]
export const MODE_LABEL: Record<Mode, string> = { text: "Text", braille: "Braille", morse: "Morse" }

const LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ"
const BRAILLE_LETTERS = "⠁⠃⠉⠙⠑⠋⠛⠓⠊⠚⠅⠇⠍⠝⠕⠏⠟⠗⠎⠞⠥⠧⠺⠭⠽⠵"
const BRAILLE_DIGITS = "⠚⠁⠃⠉⠙⠑⠋⠛⠓⠊" // 0-9 (a-j patterns)
export const NUMBER_SIGN = "⠼"
export const BRAILLE_LETTER_SIGN = "⠰"
export const BRAILLE_BLANK = "\u2800"
const MORSE_LETTERS = [".-","-...","-.-.","-..",".","..-.","--.","....","..",".---","-.-",".-..","--","-.","---",".--.","--.-",".-.","...","-","..-","...-",".--","-..-","-.--","--.."]
const MORSE_DIGITS = ["-----",".----","..---","...--","....-",".....","-....","--...","---..","----."]

const toBraille = new Map<string, string>()
const fromBraille = new Map<string, string>()
const toMorse = new Map<string, string>()
const fromMorse = new Map<string, string>()
for (let i = 0; i < 26; i++) {
  toBraille.set(LETTERS[i], BRAILLE_LETTERS[i])
  fromBraille.set(BRAILLE_LETTERS[i], LETTERS[i])
  toMorse.set(LETTERS[i], MORSE_LETTERS[i])
  fromMorse.set(MORSE_LETTERS[i], LETTERS[i])
}
for (let i = 0; i < 10; i++) {
  toMorse.set(String(i), MORSE_DIGITS[i])
  fromMorse.set(MORSE_DIGITS[i], String(i))
}

export const isMorsePrefix = (prefix: string) =>
  prefix.length > 0 && [...fromMorse.keys()].some((code) => code.startsWith(prefix))

/** Text accepts only letters, digits and spaces. */
export const sanitizeText = (s: string) => s.replace(/[^a-zA-Z0-9 ]/g, "")
export const sanitizeBraille = (s: string) => s.replace(/[^\u2800-\u28FF \n]/g, "")
export const sanitizeMorse = (s: string) => s.replace(/[^.\-/ ]/g, "")
export const sanitize = (m: Mode, s: string) =>
  m === "text" ? sanitizeText(s) : m === "braille" ? sanitizeBraille(s) : sanitizeMorse(s)

function textToBraille(t: string) {
  let out = ""
  let num = false
  for (const ch of t.toUpperCase()) {
    if (ch === " ") { out += BRAILLE_BLANK; num = false; continue }
    if (/[0-9]/.test(ch)) {
      if (!num) { out += NUMBER_SIGN; num = true }
      out += BRAILLE_DIGITS[Number(ch)]
    } else if (toBraille.has(ch)) {
      num = false
      out += toBraille.get(ch)
    }
  }
  return out
}

function brailleToText(b: string) {
  let out = ""
  let num = false
  for (const ch of b) {
    if (ch === " " || ch === "\n" || ch === BRAILLE_BLANK) { out += " "; num = false; continue }
    if (ch === NUMBER_SIGN) { num = true; continue }
    if (ch === BRAILLE_LETTER_SIGN) { num = false; continue }
    if (num) {
      const d = BRAILLE_DIGITS.indexOf(ch)
      out += d >= 0 ? String(d) : "?"
    } else out += fromBraille.get(ch) ?? "?"
  }
  return out
}

function textToMorse(t: string) {
  return t
    .toUpperCase()
    .split(" ")
    .filter(Boolean)
    .map((w) => [...w].map((c) => toMorse.get(c)).filter(Boolean).join(" "))
    .join(" / ")
}

function morseToText(m: string) {
  return m
    .split("/")
    .map((w) => w.trim().split(/\s+/).filter(Boolean).map((c) => fromMorse.get(c) ?? "?").join(""))
    .join(" ")
    .replace(/^ +/, "")
}

export const decodeToText = (m: Mode, s: string) =>
  m === "text" ? s.toUpperCase() : m === "braille" ? brailleToText(s) : morseToText(s)
export const encodeFromText = (m: Mode, t: string) =>
  m === "text" ? sanitizeText(t) : m === "braille" ? textToBraille(t) : textToMorse(t)

export const convert = (from: Mode, to: Mode, s: string) =>
  encodeFromText(to, decodeToText(from, s))

export const brailleCell = (dots: number[]) =>
  String.fromCharCode(0x2800 + dots.reduce((a, d) => a | (1 << (d - 1)), 0))

export const brailleCharLabel = (cell: string) =>
  cell === BRAILLE_BLANK ? "space" : cell === NUMBER_SIGN ? "number sign" : cell === BRAILLE_LETTER_SIGN ? "letter sign" : fromBraille.get(cell) ?? "?"
