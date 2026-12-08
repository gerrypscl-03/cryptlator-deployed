import { useEffect, useMemo, useRef, useState } from "react"
import {
  MODES, MODE_LABEL, NUMBER_SIGN, type Mode, convert, sanitize, brailleCell, brailleCharLabel,
  decodeToText,
} from "./lib/codec"
import {
  brailleStateFromInput, completeModeSwitch, finishBrailleCell, initialBrailleKeyboard,
  initialModeSwitch, initialMorseKeyboard, morseStateFromInput, pressBrailleSpace,
  requestModeSwitch, transitionBraille, transitionMorse,
} from "./lib/inputFsm"

type Entry = { id: number; from: Mode; to: Mode; input: string; output: string; at: number }
const STORE = "dot-dash-history"

function ago(t: number) {
  const s = (Date.now() - t) / 1000
  if (s < 60) return "just now"
  if (s < 3600) return `${Math.floor(s / 60)} min ago`
  if (s < 86400) return `${Math.floor(s / 3600)} hr ago`
  return s < 172800 ? "Yesterday" : `${Math.floor(s / 86400)} days ago`
}

const btn =
  "h-11 rounded-lg border border-emerald-200 bg-white px-4 text-[15px] font-semibold text-emerald-950 shadow-sm transition hover:border-emerald-400 hover:bg-emerald-50 active:bg-emerald-100 disabled:cursor-not-allowed disabled:border-slate-200 disabled:bg-slate-100 disabled:text-slate-400 disabled:shadow-none disabled:hover:bg-slate-100"
const keyCls =
  "flex select-none items-center justify-center rounded-full border border-emerald-200 bg-white text-xl font-bold text-emerald-950 shadow-sm transition hover:border-emerald-400 hover:bg-emerald-50 active:bg-emerald-100"

function Segment({ value, onChange, disabled }: { value: Mode; onChange: (m: Mode) => void; disabled: Mode | Mode[] }) {
  return (
    <div className="flex overflow-hidden rounded-xl border border-emerald-200 bg-white/90 p-1 shadow-sm">
      {MODES.map((m) => {
        const on = m === value
        const off = Array.isArray(disabled) ? disabled.includes(m) : m === disabled
        return (
          <button
            key={m}
            disabled={off}
            onClick={() => onChange(m)}
            title={off ? "Unavailable in this selection" : undefined}
            className={`h-10 min-w-[88px] rounded-lg px-4 text-[15px] transition sm:min-w-24 ${on ? "bg-emerald-700 font-bold text-white shadow-sm" : "bg-white text-emerald-950 hover:bg-emerald-50"
              } ${off ? "cursor-not-allowed border-transparent !bg-slate-200 font-medium text-slate-500 hover:!bg-slate-200" : ""}`}
          >
            {MODE_LABEL[m]}
          </button>
        )
      })}
    </div>
  )
}

const LIBRARY_CODES = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789".split("").map((symbol) => ({
  symbol,
  morse: convert("text", "morse", symbol),
  braille: convert("text", "braille", symbol),
}))

function BrailleDots({ cell, size = "h-2.5 w-2.5" }: { cell: string; size?: "h-2.5 w-2.5" | "h-3.5 w-3.5" }) {
  const mask = cell.charCodeAt(0) - 0x2800
  return (
    <span aria-hidden="true" className="grid grid-cols-2 gap-1">
      {[1, 4, 2, 5, 3, 6].map((dot) => (
        <span
          key={dot}
          className={`${size} rounded-full ${mask & (1 << (dot - 1)) ? "bg-emerald-700" : "border border-slate-300 bg-white"}`}
        />
      ))}
    </span>
  )
}

export default function App() {
  const [page, setPage] = useState<"converter" | "library">("converter")
  const [modeSwitch, setModeSwitch] = useState(() => initialModeSwitch("text"))
  const from = modeSwitch.mode
  const [to, setTo] = useState<Mode>("braille")
  const [input, setInput] = useState("HELLO")
  const [kbOpen, setKbOpen] = useState(false)
  const [brailleKeyboard, setBrailleKeyboard] = useState(initialBrailleKeyboard)
  const [morseKeyboard, setMorseKeyboard] = useState(initialMorseKeyboard)
  const [copied, setCopied] = useState(false)
  const [histOpen, setHistOpen] = useState(false)
  const [showAll, setShowAll] = useState(false)
  const [history, setHistory] = useState<Entry[]>(() => {
    try { return JSON.parse(localStorage.getItem(STORE) || "[]") } catch { return [] }
  })
  const ta = useRef<HTMLTextAreaElement>(null)

  const output = useMemo(() => convert(from, to, input), [from, to, input])
  const custom = from !== "text"
  const showKb = custom && kbOpen

  useEffect(() => { localStorage.setItem(STORE, JSON.stringify(history)) }, [history])

  // Record a history entry once typing settles.
  useEffect(() => {
    if (!input.trim() || !output) return
    const t = setTimeout(() => {
      setHistory((h) => {
        if (h[0] && h[0].from === from && h[0].to === to && h[0].input === input) return h
        return [{ id: Date.now(), from, to, input, output, at: Date.now() }, ...h].slice(0, 50)
      })
    }, 1200)
    return () => clearTimeout(t)
  }, [input, output, from, to])

  const resetKeyboards = () => {
    setBrailleKeyboard(initialBrailleKeyboard())
    setMorseKeyboard(initialMorseKeyboard())
  }
  const changeInputMode = (m: Mode) => {
    setInput(sanitize(m, convert(from, m, input)))
    resetKeyboards()
    setKbOpen(false)
  }
  const changeFrom = (m: Mode) => {
    if (m === to) return
    const unfinished =
      from === "braille"
        ? brailleKeyboard.status !== "ready"
        : from === "morse" && morseKeyboard.status !== "ready"
    const next = requestModeSwitch(modeSwitch, m, unfinished)
    if (next.mode !== from) changeInputMode(next.mode)
    setModeSwitch(next)
  }
  const finishPendingModeSwitch = (completedInput: string) => {
    const next = completeModeSwitch(modeSwitch)
    if (next.mode !== from) {
      setInput(sanitize(next.mode, convert(from, next.mode, completedInput)))
      resetKeyboards()
      setKbOpen(false)
    }
    setModeSwitch(next)
  }
  const changeTo = (m: Mode) => {
    if (m !== to && m !== from && m !== modeSwitch.pending) setTo(m)
  }
  const swap = () => {
    setInput(sanitize(to, output.replace(/\?/g, to === "text" ? "" : "?")))
    setModeSwitch(initialModeSwitch(to)); setTo(from); resetKeyboards(); setKbOpen(false)
  }
  const append = (s: string) => setInput((v) => v + s)
  const back = () => {
    if (from === "braille" && brailleKeyboard.status === "selecting") {
      setBrailleKeyboard(initialBrailleKeyboard(brailleKeyboard.previousMode))
      finishPendingModeSwitch(input)
      return
    }
    if (from === "braille" && brailleKeyboard.status === "selecting-number") {
      setBrailleKeyboard(initialBrailleKeyboard(brailleKeyboard.mode))
      finishPendingModeSwitch(input)
      return
    }
    if (from === "morse" && morseKeyboard.status !== "ready") {
      const completedInput = [...input].slice(0, -1).join("")
      setInput(completedInput)
      const next = morseStateFromInput(completedInput)
      setMorseKeyboard(next)
      if (next.status === "ready") finishPendingModeSwitch(completedInput)
      return
    }
    if (from === "braille") {
      const completedInput = [...input].slice(0, -1).join("")
      setInput(completedInput)
      setBrailleKeyboard(brailleStateFromInput(completedInput))
      return
    }
    setInput((v) => [...v].slice(0, -1).join(""))
  }
  const commitBrailleCell = (suffix = "") => {
    const result = finishBrailleCell(brailleKeyboard, brailleCell)
    if (!result.cell) return false
    const completedInput = input + result.cell + suffix
    setInput(completedInput)
    setBrailleKeyboard(result.state)
    finishPendingModeSwitch(completedInput)
    return true
  }
  const commitBrailleNumber = () => {
    const transition = transitionBraille(brailleKeyboard, { type: "commit-number" }, brailleCell)
    if (!transition.committedCell) return
    const completedInput = input + transition.output
    setInput(completedInput)
    setBrailleKeyboard(transition.state)
    finishPendingModeSwitch(completedInput)
  }
  const addMorseGap = (kind: "letter" | "word") => {
    const gap = kind === "letter" ? "character" : "word"
    const transition = transitionMorse(morseKeyboard, { type: "gap", kind: gap })
    const trimmedInput = input.trimEnd()
    if (
      !transition.accepted ||
      !transition.gap ||
      !trimmedInput ||
      (kind === "letter" && input.endsWith(" ")) ||
      (kind === "word" && trimmedInput.endsWith("/"))
    ) return
    const completedInput = `${input.trimEnd()}${transition.gap === "character" ? " " : " / "}`
    setInput(completedInput)
    setMorseKeyboard(transition.state)
    finishPendingModeSwitch(completedInput)
  }
  const pressMorseSignal = (signal: "." | "-") => {
    const transition = transitionMorse(morseKeyboard, { type: "signal", signal })
    setInput((value) => value + signal)
    setMorseKeyboard(transition.state)
  }
  const focusKb = () => ta.current?.focus()

  // Preview of what the cell being built / last letter means.
  const preview = useMemo(() => {
    if (from === "braille") {
      if (brailleKeyboard.status === "selecting-number") {
        const digitCell = brailleCell(brailleKeyboard.dots)
        const digit = decodeToText("braille", `${NUMBER_SIGN}${digitCell}`)
        return `Number sign ${NUMBER_SIGN} + ${digitCell} = ${digit}`
      }
      if (brailleKeyboard.status === "selecting") {
        const c = brailleCell(brailleKeyboard.dots)
        return `Current cell: ${c} = ${brailleCharLabel(c)}`
      }
      const last = [...input].pop()
      const modeLabel = brailleKeyboard.mode === "numbers" ? "Number mode" : "Letter mode"
      return last ? `${modeLabel} · last cell: ${last} = ${brailleCharLabel(last)}` : `${modeLabel} · current cell: none`
    }
    if (morseKeyboard.status === "composing") {
      return `Current letter: ${morseKeyboard.prefix} = ${decodeToText("morse", morseKeyboard.prefix)}`
    }
    if (morseKeyboard.status === "invalid") return "Invalid Morse sequence — use Backspace or a gap"
    const word = input.split("/").pop() ?? ""
    const letter = word.split(" ").pop() ?? ""
    return letter ? `Current letter: ${letter} = ${decodeToText("morse", letter)}` : "Current letter: none"
  }, [from, brailleKeyboard, morseKeyboard, input])

  const reuse = (e: Entry) => {
    setModeSwitch(initialModeSwitch(e.from)); setTo(e.to); setInput(e.input)
    setHistOpen(false); setKbOpen(false); resetKeyboards()
  }
  const shown = showAll ? history : history.slice(0, 4)

  const copy = async () => {
    try { await navigator.clipboard.writeText(output) } catch { /* ignore */ }
    setCopied(true); setTimeout(() => setCopied(false), 1200)
  }

  return (
    <div className="relative isolate flex min-h-screen flex-col bg-gradient-to-br from-emerald-50 via-white to-green-50 text-slate-800" style={{ fontFamily: '"Verdana Pro Cond Black", "Trebuchet MS", Verdana, sans-serif' }}>
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 z-0 bg-cover bg-center opacity-[0.05]"
      style={{ backgroundImage: "url('/binary-rain.png')" }}
    >
      </div>
    <header className="relative z-30 flex min-h-[76px] shrink-0 items-center justify-between border-b border-emerald-900/20 bg-emerald-800 px-4 text-white shadow-lg shadow-emerald-950/15 sm:px-8">
        <div>
          <b className="brand-bubble block text-3xl sm:text-4xl">Cryptlator</b>
        </div>
        <div className="flex items-center gap-4">
        <button
          onClick={() => {
            setPage((current) => current === "converter" ? "library" : "converter")
            setHistOpen(false)
            setKbOpen(false)
          }}
          className="h-10 rounded-lg border border-white/30 bg-white/10 px-4 text-[15px] font-semibold text-white transition hover:bg-white/20"
        >
          {page === "converter" ? "Dictionary" : "Converter"}
        </button>
        {page === "converter" && (
          <button
            onClick={() => setHistOpen((o) => !o)}
          className={`h-10 rounded-lg border px-4 text-[15px] font-semibold transition ${histOpen ? "border-white bg-white font-bold text-emerald-800" : "border-white/30 bg-white/10 text-white hover:bg-white/20"}`}
          >
            History {histOpen ? "▴" : "▾"}
          </button>
        )}
        </div>
      </header>

    {page === "converter" ? (
      <main className="relative z-10 mx-auto flex w-full max-w-[1440px] flex-1 flex-col gap-6 p-4 sm:gap-7 sm:p-8" style={{ paddingBottom: showKb ? (from === "braille" ? 404 : 276) : undefined }}>
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
          <div className="mb-2 text-[12px] font-bold uppercase tracking-[0.16em] text-emerald-900">Convert from</div>
            <Segment value={from} onChange={changeFrom} disabled={to} />
          </div>
          <button className={`${btn} w-14 !px-0 text-xl`} aria-label="Swap input and output" onClick={swap}>⇄</button>
          <div>
            <div className="mb-2 text-[12px] font-bold uppercase tracking-[0.16em] text-emerald-900">Convert to</div>
            <Segment
              value={to}
              onChange={changeTo}
              disabled={modeSwitch.pending ? [from, modeSwitch.pending] : from}
            />
          </div>
        </div>

        <div className="grid min-h-[320px] flex-1 grid-cols-1 gap-6 md:grid-cols-2">
          <section className="flex flex-col gap-3 rounded-2xl border border-emerald-100 bg-white/85 p-4 shadow-[0_12px_35px_-24px_rgba(6,78,59,0.5)] sm:p-5">
            <label htmlFor="i" className="text-[12px] font-bold uppercase tracking-[0.16em] text-emerald-900">Input ({from})</label>
            <textarea
              id="i"
              ref={ta}
              value={input}
              inputMode={custom ? "none" : "text"}
              onFocus={() => custom && setKbOpen(true)}
              onClick={() => custom && setKbOpen(true)}
              onChange={(e) => {
                const value = sanitize(from, e.target.value)
                setInput(value)
                if (from === "morse") setMorseKeyboard(morseStateFromInput(value))
                if (from === "braille") setBrailleKeyboard(brailleStateFromInput(value))
              }}
              placeholder={`Type ${from}…`}
              spellCheck={false}
              className="code-field min-h-[160px] flex-1 resize-none rounded-xl border border-emerald-100 bg-white/80 p-4 text-[22px] text-slate-800 outline-none transition placeholder:text-slate-400 focus:border-emerald-500 focus:bg-white focus:ring-4 focus:ring-emerald-100"
            />
            <div className="flex items-center justify-between gap-3 text-sm text-slate-500">
              <button className={btn} onClick={() => { setInput(""); resetKeyboards(); setModeSwitch((state) => ({ ...state, pending: null })) }}>Clear</button>
            </div>
          </section>
          <section className="flex flex-col gap-3 rounded-2xl border border-emerald-200 bg-white/85 p-4 shadow-[0_12px_35px_-24px_rgba(6,78,59,0.5)] sm:p-5">
            <label htmlFor="o" className="text-[12px] font-bold uppercase tracking-[0.16em] text-emerald-900">Output ({to})</label>
            <textarea
              id="o" readOnly value={output} placeholder="Result appears here"
              className="code-field min-h-[160px] flex-1 resize-none rounded-xl border border-emerald-200 bg-emerald-50/80 p-4 text-[22px] text-emerald-900 outline-none placeholder:text-emerald-400"
            />
            <div className="flex items-center justify-between gap-3 text-sm text-slate-500">
              <button className={btn} onClick={copy}>{copied ? "Copied" : "Copy"}</button>
            </div>
          </section>
        </div>
      </main>
      ) : (
        <main className="relative z-10 mx-auto flex w-full max-w-[1440px] flex-1 flex-col gap-6 p-4 sm:p-8">
          <div className="max-w-2xl">
            <p className="mb-2 text-xs font-bold uppercase tracking-[0.18em] text-emerald-800">Quick reference</p>
            <h1 className="text-3xl font-bold text-emerald-950 sm:text-4xl">Dictionary</h1>
            <p className="mt-2 text-sm leading-6 text-slate-600">
              Look up the Morse and Braille code for each letter and number. Digits include the Braille number sign.
            </p>
          </div>
          {[
            { title: "Alphabet", items: LIBRARY_CODES.slice(0, 26) },
            { title: "Numbers", items: LIBRARY_CODES.slice(26) },
          ].map(({ title, items }) => (
            <section key={title} className="rounded-2xl border border-emerald-100 bg-white/85 p-4 shadow-[0_12px_35px_-24px_rgba(6,78,59,0.5)] sm:p-6">
              <h2 className="mb-4 text-xl font-bold text-emerald-950">{title}</h2>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6">
                {items.map(({ symbol, morse, braille }) => (
                  <article key={symbol} className="rounded-xl border border-emerald-100 bg-white/90 p-3 shadow-sm">
                    <div className="mb-3 flex items-center justify-between border-b border-emerald-50 pb-2">
                      <span className="text-[10px] font-bold uppercase tracking-widest text-slate-500">Text</span>
                      <b className="text-2xl font-bold text-emerald-800">{symbol}</b>
                    </div>
                    <div className="mb-2 flex items-center justify-between gap-2">
                      <span className="text-[10px] font-bold uppercase tracking-widest text-slate-500">Morse</span>
                      <code className="text-base font-bold tracking-wider text-emerald-900">{morse}</code>
                    </div>
                    <div className="flex items-start justify-between gap-2">
                      <span className="pt-1 text-[10px] font-bold uppercase tracking-widest text-slate-500">Braille</span>
                      <div className="flex flex-col items-end gap-1">
                        <code className="text-lg text-emerald-900">{braille}</code>
                        <span className="flex gap-1.5">
                          {braille.split("").map((cell, index) => <BrailleDots key={`${symbol}-${index}`} cell={cell} />)}
                        </span>
                      </div>
                    </div>
                  </article>
                ))}
              </div>
            </section>
          ))}
        </main>
      )}

      {page === "converter" && histOpen && (
        <>
          <div className="fixed inset-x-0 bottom-0 top-14 z-20 bg-black/10" onClick={() => setHistOpen(false)} />
          <div className="fixed right-4 top-[84px] z-30 w-[min(440px,calc(100vw-2rem))] overflow-hidden rounded-2xl border border-emerald-200 bg-white shadow-xl shadow-emerald-950/15 sm:right-8">
            <div className="flex items-center justify-between border-b border-emerald-100 bg-emerald-50 px-4 py-3">
              <b className="text-[15px] text-emerald-950">Recent conversions</b>
              <button className={`${btn} !h-8 !px-3 !text-[13px]`} onClick={() => setHistory([])} disabled={!history.length}>Clear all</button>
            </div>
            <div className="max-h-[60vh] overflow-auto">
              {shown.length === 0 && <div className="px-4 py-8 text-center text-sm text-slate-500">No conversions yet.</div>}
              {shown.map((e) => (
                <div key={e.id} className="flex items-center gap-3 border-b border-emerald-50 px-4 py-3">
                  <div className="min-w-0 flex-1">
                    <div className="mb-1 text-xs text-slate-500">{MODE_LABEL[e.from]} → {MODE_LABEL[e.to]} · {ago(e.at)}</div>
                    <div className="truncate text-[17px] text-slate-800">{e.input} → <b className="text-emerald-700">{e.output}</b></div>
                  </div>
                  <button className={`${btn} !h-9 !px-3 !text-[13px]`} onClick={() => reuse(e)}>Reuse</button>
                  <button className={`${btn} !h-9 !w-9 !p-0 !text-base`} aria-label="Delete" onClick={() => setHistory((h) => h.filter((x) => x.id !== e.id))}>×</button>
                </div>
              ))}
              {history.length > 4 && (
                <button onClick={() => setShowAll((s) => !s)} className="w-full px-4 py-3 text-center text-sm font-bold text-emerald-800 hover:bg-emerald-50">
                  {showAll ? "Show less" : "View all history"}
                </button>
              )}
            </div>
          </div>
        </>
      )}

      {showKb && (
        <div
          className="fixed inset-x-0 bottom-0 z-10 flex flex-col gap-2.5 border-t border-emerald-200 bg-gradient-to-r from-emerald-50 to-green-100 px-4 py-3 shadow-[0_-8px_30px_-20px_rgba(6,78,59,0.5)] sm:px-6"
          style={{ minHeight: from === "braille" ? 380 : 252 }}
          onMouseDown={(e) => { e.preventDefault(); focusKb() }}
        >
          <div className="flex items-center justify-between gap-3 text-[15px] font-bold text-emerald-950">
            <span>{MODE_LABEL[from]} keyboard</span>
            <span className="text-sm font-normal text-emerald-800">{preview}</span>
            {modeSwitch.pending && (
              <span className="text-sm font-normal text-emerald-800">
                Switch to {MODE_LABEL[modeSwitch.pending]} after finishing this input
              </span>
            )}
            <button className={btn} onClick={() => { setKbOpen(false); ta.current?.blur() }}>Close</button>
          </div>

          {from === "braille" ? (
            <div className="flex flex-1 flex-wrap items-stretch justify-center gap-4 sm:gap-6">
              <div className="flex flex-wrap items-stretch justify-center gap-4">
                <div className="flex w-52 flex-col rounded-xl border border-emerald-200 bg-white/90 p-3 shadow-sm">
                  <div className="mb-2 text-center text-xs font-bold uppercase tracking-widest text-emerald-800">Letters</div>
                  <div className="grid flex-1 grid-cols-2 content-evenly justify-items-center gap-2">
                    {[1, 4, 2, 5, 3, 6].map((d) => {
                      const on = brailleKeyboard.status === "selecting" && brailleKeyboard.dots.includes(d)
                      return (
                        <button
                          key={d}
                          aria-pressed={on}
                          disabled={brailleKeyboard.status === "selecting-number"}
                          onClick={() => {
                            const next = transitionBraille(brailleKeyboard, { type: "dot", dot: d }, brailleCell)
                            const completedInput = input + next.output
                            setBrailleKeyboard(next.state)
                            if (next.output) setInput(completedInput)
                            if (next.state.status === "ready" && modeSwitch.pending) finishPendingModeSwitch(completedInput)
                          }}
                          className={`${keyCls} h-16 w-16 !rounded-full disabled:cursor-not-allowed disabled:opacity-40 ${on ? "!border-emerald-700 !bg-emerald-700 !text-white" : ""}`}
                        >
                          {d}
                        </button>
                      )
                    })}
                  </div>
                </div>
                <div className="flex w-52 flex-col rounded-xl border border-emerald-200 bg-white/90 p-3 shadow-sm">
                  <div className="mb-2 text-center text-xs font-bold uppercase tracking-widest text-emerald-800">Number</div>
                  <div className="grid flex-1 grid-cols-2 content-evenly justify-items-center gap-2">
                      {[1, 4, 2, 5, 3, 6].map((dot) => {
                        const on = brailleKeyboard.status === "selecting-number" && brailleKeyboard.dots.includes(dot)
                        return (
                          <button
                            key={dot}
                            aria-pressed={on}
                            disabled={brailleKeyboard.status === "selecting"}
                            onClick={() => {
                              const next = transitionBraille(brailleKeyboard, { type: "number-dot", dot }, brailleCell)
                              setBrailleKeyboard(next.state)
                            }}
                            className={`${keyCls} h-16 w-16 !rounded-full disabled:cursor-not-allowed disabled:opacity-40 ${on ? "!border-emerald-700 !bg-emerald-700 !text-white" : ""}`}
                          >
                            {dot}
                          </button>
                        )
                      })}
                  </div>
                  <button
                    className={`${keyCls} mt-2 min-h-10 w-full whitespace-nowrap px-2 text-xs disabled:cursor-not-allowed disabled:opacity-40`}
                    disabled={brailleKeyboard.status !== "selecting-number"}
                    onClick={commitBrailleNumber}
                  >
                    Add number
                  </button>
                </div>
              </div>
              <div className="flex w-52 flex-col gap-2">
                <button className={`${keyCls} flex-1 text-base`} onClick={back}>Backspace</button>
                <button
                  className={`${keyCls} flex-1 text-base`}
                  onClick={() => {
                    const result = pressBrailleSpace(brailleKeyboard, brailleCell)
                    const completedInput = input + result.output
                    setInput(completedInput)
                    setBrailleKeyboard(result.state)
                    if (result.committedCell) finishPendingModeSwitch(completedInput)
                  }}
                >
                  Space
                </button>
                <button className={`${keyCls} flex-1 text-base`} onClick={() => { commitBrailleCell() }}>Add cell</button>
                <button
                  className={`${keyCls} flex-1 text-base`}
                  onClick={() => {
                    if (!commitBrailleCell("\n")) append("\n")
                  }}
                >
                  New line
                </button>
              </div>
            </div>
          ) : (
            <>
              <div className="flex flex-1 gap-2.5">
                <button className={`${keyCls} flex-1 text-3xl`} onClick={() => pressMorseSignal(".")}>• Dot</button>
                <button className={`${keyCls} flex-1 text-3xl`} onClick={() => pressMorseSignal("-")}>— Dash</button>
              </div>
              <div className="flex flex-1 gap-2.5">
                <button className={`${keyCls} flex-1`} onClick={() => addMorseGap("letter")}>/ Character gap</button>
                <button className={`${keyCls} flex-1`} onClick={() => addMorseGap("word")}>Word gap</button>
                <button className={`${keyCls} w-28`} aria-label="Backspace" onClick={back}>⌫</button>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  )
}
