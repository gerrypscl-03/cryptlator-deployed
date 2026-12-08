import { useEffect, useMemo, useRef, useState } from "react"
import {
  MODES, MODE_LABEL, type Mode, convert, sanitize, brailleCell, brailleCharLabel,
  BRAILLE_BLANK, decodeToText,
} from "./lib/codec"
import {
  addMorseSignal, completeModeSwitch, finishBrailleCell, initialBrailleKeyboard,
  initialModeSwitch, initialMorseKeyboard, morseStateFromInput, removeMorseSignal,
  requestModeSwitch, toggleBrailleDot,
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
  "h-11 rounded-lg border-2 border-neutral-800 bg-white px-4 text-[15px] text-neutral-800 transition hover:bg-neutral-100 active:bg-neutral-200 disabled:opacity-40 disabled:hover:bg-white"
const keyCls =
  "flex select-none items-center justify-center rounded-[10px] border-2 border-neutral-800 bg-white text-xl font-bold text-neutral-900 transition hover:bg-neutral-100 active:bg-neutral-300"

function Segment({ value, onChange, disabled }: { value: Mode; onChange: (m: Mode) => void; disabled: Mode | Mode[] }) {
  return (
    <div className="flex overflow-hidden rounded-lg border-2 border-neutral-800">
      {MODES.map((m) => {
        const on = m === value
        const off = Array.isArray(disabled) ? disabled.includes(m) : m === disabled
        return (
          <button
            key={m}
            disabled={off}
            onClick={() => onChange(m)}
            title={off ? "Unavailable in this selection" : undefined}
            className={`h-11 min-w-[88px] border-r-2 border-neutral-800 px-4 text-[15px] last:border-r-0 sm:min-w-24 ${
              on ? "bg-neutral-800 font-bold text-white" : "bg-white text-neutral-800 hover:bg-neutral-100"
            } ${off ? "cursor-not-allowed text-neutral-400 line-through hover:bg-white" : ""}`}
          >
            {MODE_LABEL[m]}
          </button>
        )
      })}
    </div>
  )
}

export default function App() {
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
        ? brailleKeyboard.status === "selecting"
        : from === "morse" && morseKeyboard.status === "composing"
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
      setBrailleKeyboard(initialBrailleKeyboard())
      finishPendingModeSwitch(input)
      return
    }
    if (from === "morse" && morseKeyboard.status === "composing") {
      const next = removeMorseSignal(morseKeyboard)
      const completedInput = [...input].slice(0, -1).join("")
      setInput(completedInput)
      setMorseKeyboard(next)
      if (next.status === "ready") finishPendingModeSwitch(completedInput)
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
  const addMorseGap = (kind: "letter" | "word") => {
    if (morseKeyboard.status !== "composing") return
    const completedInput =
      kind === "letter"
        ? `${input.trimEnd()} `
        : `${input.trimEnd()} / `
    setInput(completedInput)
    setMorseKeyboard(initialMorseKeyboard())
    finishPendingModeSwitch(completedInput)
  }
  const focusKb = () => ta.current?.focus()

  // Preview of what the cell being built / last letter means.
  const preview = useMemo(() => {
    if (from === "braille") {
      if (brailleKeyboard.status === "selecting") {
        const c = brailleCell(brailleKeyboard.dots)
        return `Current cell: ${c} = ${brailleCharLabel(c)}`
      }
      const last = [...input].pop()
      return last ? `Last cell: ${last} = ${brailleCharLabel(last)}` : "Current cell: none"
    }
    if (morseKeyboard.status === "composing") {
      return `Current letter: ${morseKeyboard.symbols} = ${decodeToText("morse", morseKeyboard.symbols)}`
    }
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

  const hint =
    from === "text" ? "Letters and numbers only. Symbols are not accepted."
    : `${MODE_LABEL[from]} keyboard pops up when this field is focused`

  return (
    <div className="flex min-h-screen flex-col bg-neutral-50 text-neutral-800" style={{ fontFamily: "system-ui, -apple-system, 'Segoe UI', sans-serif" }}>
      <header className="relative z-30 flex h-14 shrink-0 items-center justify-between border-b-2 border-neutral-800 bg-white px-4 sm:px-6">
        <div className="flex items-center gap-3">
          <div className="grid h-7 w-7 grid-cols-3 place-items-center rounded-md border-2 border-neutral-800 text-[8px] leading-none">
            <span>•</span><span>—</span><span>•</span>
          </div>
          <b className="text-lg text-neutral-900">Dot &amp; Dash Translator</b>
        </div>
        <div className="flex items-center gap-4">
          <button
            onClick={() => setHistOpen((o) => !o)}
            className={`h-11 rounded-lg border-2 border-neutral-800 px-4 text-[15px] ${histOpen ? "bg-neutral-800 font-bold text-white" : "bg-white hover:bg-neutral-100"}`}
          >
            History {histOpen ? "▴" : "▾"}
          </button>
          <span className="hidden text-sm text-neutral-600 sm:inline">Help</span>
        </div>
      </header>

      <main className="flex flex-1 flex-col gap-4 p-4 sm:p-6" style={{ paddingBottom: showKb ? (from === "braille" ? 300 : 276) : undefined }}>
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <div className="mb-1.5 text-[13px] font-bold uppercase tracking-wider text-neutral-600">Convert from</div>
            <Segment value={from} onChange={changeFrom} disabled={to} />
          </div>
          <button className={`${btn} w-14 !px-0 text-xl`} aria-label="Swap input and output" onClick={swap}>⇄</button>
          <div>
            <div className="mb-1.5 text-[13px] font-bold uppercase tracking-wider text-neutral-600">Convert to</div>
            <Segment
              value={to}
              onChange={changeTo}
              disabled={modeSwitch.pending ? [from, modeSwitch.pending] : from}
            />
          </div>
        </div>

        <div className="grid min-h-[320px] flex-1 grid-cols-1 gap-6 md:grid-cols-2">
          <section className="flex flex-col gap-2.5 rounded-[10px] border-2 border-neutral-800 bg-white p-4">
            <label htmlFor="i" className="text-[13px] font-bold uppercase tracking-wider text-neutral-600">Input ({from})</label>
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
                if (from === "braille") setBrailleKeyboard(initialBrailleKeyboard())
              }}
              placeholder={`Type ${from}…`}
              spellCheck={false}
              className="min-h-[160px] flex-1 resize-none rounded-lg border-2 border-dashed border-neutral-400 bg-neutral-100 p-3.5 text-[22px] text-neutral-900 outline-none focus:border-neutral-800 focus:bg-white"
            />
            <div className="flex items-center justify-between gap-3 text-sm text-neutral-600">
              <span>{hint}</span>
              <button className={btn} onClick={() => { setInput(""); resetKeyboards(); setModeSwitch((state) => ({ ...state, pending: null })) }}>Clear</button>
            </div>
          </section>
          <section className="flex flex-col gap-2.5 rounded-[10px] border-2 border-neutral-800 bg-white p-4">
            <label htmlFor="o" className="text-[13px] font-bold uppercase tracking-wider text-neutral-600">Output ({to})</label>
            <textarea
              id="o" readOnly value={output} placeholder="Result appears here"
              className="min-h-[160px] flex-1 resize-none rounded-lg border-2 border-dashed border-neutral-400 bg-neutral-100 p-3.5 text-[22px] text-neutral-900 outline-none"
            />
            <div className="flex items-center justify-between gap-3 text-sm text-neutral-600">
              <span>Updates as you type</span>
              <button className={btn} onClick={copy}>{copied ? "Copied" : "Copy"}</button>
            </div>
          </section>
        </div>
      </main>

      {histOpen && (
        <>
          <div className="fixed inset-x-0 bottom-0 top-14 z-20 bg-black/10" onClick={() => setHistOpen(false)} />
          <div className="fixed right-4 top-[60px] z-30 w-[min(440px,calc(100vw-2rem))] overflow-hidden rounded-[10px] border-2 border-neutral-800 bg-white shadow-[0_8px_0_rgba(0,0,0,.15)] sm:right-6">
            <div className="flex items-center justify-between border-b-2 border-neutral-800 bg-neutral-100 px-4 py-3">
              <b className="text-[15px] text-neutral-900">Recent conversions</b>
              <button className={`${btn} !h-8 !px-3 !text-[13px]`} onClick={() => setHistory([])} disabled={!history.length}>Clear all</button>
            </div>
            <div className="max-h-[60vh] overflow-auto">
              {shown.length === 0 && <div className="px-4 py-8 text-center text-sm text-neutral-500">No conversions yet.</div>}
              {shown.map((e) => (
                <div key={e.id} className="flex items-center gap-3 border-b border-neutral-300 px-4 py-3">
                  <div className="min-w-0 flex-1">
                    <div className="mb-1 text-xs text-neutral-600">{MODE_LABEL[e.from]} → {MODE_LABEL[e.to]} · {ago(e.at)}</div>
                    <div className="truncate text-[17px] text-neutral-900">{e.input} → <b>{e.output}</b></div>
                  </div>
                  <button className={`${btn} !h-9 !px-3 !text-[13px]`} onClick={() => reuse(e)}>Reuse</button>
                  <button className={`${btn} !h-9 !w-9 !p-0 !text-base`} aria-label="Delete" onClick={() => setHistory((h) => h.filter((x) => x.id !== e.id))}>×</button>
                </div>
              ))}
              {history.length > 4 && (
                <button onClick={() => setShowAll((s) => !s)} className="w-full px-4 py-3 text-center text-sm font-bold text-neutral-800 hover:bg-neutral-100">
                  {showAll ? "Show less" : "View all history"}
                </button>
              )}
            </div>
          </div>
        </>
      )}

      {showKb && (
        <div
          className="fixed inset-x-0 bottom-0 z-10 flex flex-col gap-2.5 border-t-[3px] border-neutral-800 bg-neutral-200 px-4 py-3 sm:px-6"
          style={{ minHeight: from === "braille" ? 276 : 252 }}
          onMouseDown={(e) => { e.preventDefault(); focusKb() }}
        >
          <div className="flex items-center justify-between gap-3 text-[15px] font-bold text-neutral-800">
            <span>{MODE_LABEL[from]} keyboard</span>
            <span className="text-sm font-normal text-neutral-600">{preview}</span>
            {modeSwitch.pending && (
              <span className="text-sm font-normal text-neutral-700">
                Switch to {MODE_LABEL[modeSwitch.pending]} after finishing this input
              </span>
            )}
            <button className={btn} onClick={() => { setKbOpen(false); ta.current?.blur() }}>Close</button>
          </div>

          {from === "braille" ? (
            <div className="flex flex-1 flex-wrap items-stretch justify-center gap-8">
              <div className="grid grid-cols-[76px_76px] gap-x-4 gap-y-1.5 rounded-xl border-2 border-neutral-800 bg-white px-4 py-2">
                {[1, 4, 2, 5, 3, 6].map((d) => {
                  const on = brailleKeyboard.status === "selecting" && brailleKeyboard.dots.includes(d)
                  return (
                    <button
                      key={d}
                      aria-pressed={on}
                      onClick={() => {
                        const next = toggleBrailleDot(brailleKeyboard, d)
                        setBrailleKeyboard(next)
                        if (next.status === "ready" && modeSwitch.pending) finishPendingModeSwitch(input)
                      }}
                      className={`${keyCls} h-[52px] ${on ? "!bg-neutral-800 !text-white" : ""}`}
                    >
                      {d}
                    </button>
                  )
                })}
              </div>
              <div className="flex w-56 flex-col gap-1.5">
                <button className={`${keyCls} flex-1 text-base`} onClick={() => { commitBrailleCell() }}>Add cell</button>
                <button
                  className={`${keyCls} flex-1 text-base`}
                  onClick={() => {
                    if (!commitBrailleCell(BRAILLE_BLANK)) append(BRAILLE_BLANK)
                  }}
                >
                  Space
                </button>
                <button className={`${keyCls} flex-1 text-base`} onClick={back}>⌫ Backspace</button>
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
                <button className={`${keyCls} flex-1 text-3xl`} onClick={() => { setInput((v) => v + "."); setMorseKeyboard((state) => addMorseSignal(state, ".")) }}>• Dot</button>
                <button className={`${keyCls} flex-1 text-3xl`} onClick={() => { setInput((v) => v + "-"); setMorseKeyboard((state) => addMorseSignal(state, "-")) }}>— Dash</button>
              </div>
              <div className="flex flex-1 gap-2.5">
                <button className={`${keyCls} flex-1`} onClick={() => addMorseGap("letter")}>/ Letter gap</button>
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
