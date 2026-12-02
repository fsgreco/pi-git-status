import { type ExtensionContext, type Theme, getLanguageFromPath, highlightCode } from "@earendil-works/pi-coding-agent"
import { type KeyId, backgroundAnsi, matchesKey, mixColors, sliceByColumn, truncateToWidth, visibleWidth } from "@earendil-works/pi-tui"
import { frame, innerWidth } from "./frame.ts"
import { type ChangedFile, fetchFileDiff } from "./git.ts"

const OVERLAY_OPTIONS = { width: "90%", maxHeight: "90%", anchor: "center" } as const

type LineType = " " | "+" | "-"

interface DiffLine {
  type: LineType
  oldNo?: number
  newNo?: number
  text: string
  /** Syntax-highlighted text (fg-only ANSI), when the language is known. */
  hl?: string
  /** Changed column range [start, end) within a paired -/+ line. */
  span?: [number, number]
}

interface Hunk {
  header: string
  context: string
  lines: DiffLine[]
}

const HUNK_RE = /^(@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@) ?(.*)$/
const BG_RESET = "\x1b[49m"

export function parsePatch(patch: string): Hunk[] {
  const hunks: Hunk[] = []
  let oldNo = 0
  let newNo = 0
  for (const raw of patch.split("\n")) {
    const m = raw.match(HUNK_RE)
    if (m) {
      oldNo = Number(m[2])
      newNo = Number(m[3])
      hunks.push({ header: m[1], context: m[4], lines: [] })
      continue
    }
    const hunk = hunks.at(-1)
    if (!hunk) continue // file headers before the first hunk
    const type = raw[0]
    const text = raw.slice(1).replace(/\t/g, "    ")
    if (type === "+") hunk.lines.push({ type, newNo: newNo++, text })
    else if (type === "-") hunk.lines.push({ type, oldNo: oldNo++, text })
    else if (type === " ") hunk.lines.push({ type, oldNo: oldNo++, newNo: newNo++, text })
    // "\ No newline at end of file" is dropped
  }
  return hunks
}

/** Highlight each side as one block so multi-line comments/strings stay correct. Context lines take the new side. */
function highlightHunk(hunk: Hunk, lang: string): void {
  for (const side of ["-", "+"] as const) {
    const lines = hunk.lines.filter((l) => l.type === " " || l.type === side)
    const hl = highlightCode(lines.map((l) => l.text).join("\n"), lang)
    lines.forEach((l, i) => (l.hl = hl[i]))
  }
}

/** Pair equal-length -/+ runs and mark the differing middle (common prefix/suffix trimmed). */
export function markChangedSpans(hunk: Hunk): void {
  const ls = hunk.lines
  for (let i = 0; i < ls.length; ) {
    if (ls[i].type !== "-") {
      i++
      continue
    }
    let j = i
    while (j < ls.length && ls[j].type === "-") j++
    let k = j
    while (k < ls.length && ls[k].type === "+") k++
    if (j - i === k - j) for (let n = 0; n < j - i; n++) setSpans(ls[i + n], ls[j + n])
    i = Math.max(k, i + 1)
  }
}

function setSpans(a: DiffLine, b: DiffLine): void {
  const max = Math.min(a.text.length, b.text.length)
  let p = 0
  while (p < max && a.text[p] === b.text[p]) p++
  let s = 0
  while (s < max - p && a.text[a.text.length - 1 - s] === b.text[b.text.length - 1 - s]) s++
  if (p === 0 && s === 0) return // whole line changed, emphasis adds nothing
  const col = (t: string, idx: number) => visibleWidth(t.slice(0, idx))
  a.span = [col(a.text, p), col(a.text, a.text.length - s)]
  b.span = [col(b.text, p), col(b.text, b.text.length - s)]
}

interface Built {
  rows: Array<(width: number) => string>
  hunkStarts: number[]
}

function buildRows(patch: string, filePath: string, theme: Theme): Built {
  const hunks = parsePatch(patch)
  const lang = getLanguageFromPath(filePath)
  for (const h of hunks) {
    if (lang) highlightHunk(h, lang)
    markChangedSpans(h)
  }

  const c = theme.colors
  const mode = theme.getColorMode()
  const TINTS: Record<LineType, { bg: string; strong: string; sign: string } | undefined> = {
    "+": {
      bg: theme.getBgAnsi("toolSuccessBg"),
      strong: backgroundAnsi(mixColors(c.toolSuccessBg, c.toolDiffAdded, 0.3), mode),
      sign: theme.fg("toolDiffAdded", "+"),
    },
    "-": {
      bg: theme.getBgAnsi("toolErrorBg"),
      strong: backgroundAnsi(mixColors(c.toolErrorBg, c.toolDiffRemoved, 0.3), mode),
      sign: theme.fg("toolDiffRemoved", "-"),
    },
    " ": undefined,
  }

  const maxNo = Math.max(1, ...hunks.flatMap((h) => h.lines.map((l) => Math.max(l.oldNo ?? 0, l.newNo ?? 0))))
  const numWidth = String(maxNo).length
  const num = (n?: number) => (n === undefined ? " ".repeat(numWidth) : String(n).padStart(numWidth))

  const rows: Built["rows"] = []
  const hunkStarts: number[] = []

  for (const h of hunks) {
    hunkStarts.push(rows.length)
    rows.push((w) =>
      truncateToWidth(
        `${theme.fg("borderMuted", "──")} ${theme.fg("accent", h.header)} ${theme.fg("dim", h.context)} ${theme.fg("borderMuted", "─".repeat(w))}`,
        w,
        "",
      ),
    )
    for (const l of h.lines) {
      const tint = TINTS[l.type]
      const gutter = theme.fg("dim", `${num(l.oldNo)} ${num(l.newNo)} │`)
      let content = l.hl ?? theme.fg("toolDiffContext", l.text)
      if (tint && l.span) {
        const [start, end] = l.span
        content =
          sliceByColumn(content, 0, start) +
          tint.strong +
          sliceByColumn(content, start, end - start) +
          tint.bg +
          sliceByColumn(content, end, visibleWidth(content))
      }
      const row = `${gutter}${tint?.sign ?? " "} ${content}`
      rows.push((w) => {
        const cut = truncateToWidth(row, w, "")
        if (!tint) return cut
        // truncateToWidth may append a full reset, so re-open the tint before padding.
        return `${tint.bg}${cut}${tint.bg}${" ".repeat(Math.max(0, w - visibleWidth(cut)))}${BG_RESET}`
      })
    }
  }
  return { rows, hunkStarts }
}

export async function openDiffView(
  ctx: ExtensionContext,
  dir: string,
  file: ChangedFile,
  onCopy: () => void,
  overlay: boolean,
): Promise<void> {
  const result = await fetchFileDiff(dir, file)

  await ctx.ui.custom<void>((tui, theme, _kb, done) => {
    const build = (): Built =>
      "patch" in result ? buildRows(result.patch, file.path, theme) : { rows: [() => theme.fg("muted", result.notice)], hunkStarts: [] }
    let built = build()
    let offset = 0

    // Chrome: 2 frame borders + header + hint. Overlay is capped at 90% height; inline leaves room for Pi's footer.
    const viewport = () => Math.max(5, (overlay ? Math.floor(tui.terminal.rows * 0.9) : tui.terminal.rows - 6) - 4)
    const maxOffset = () => Math.max(0, built.rows.length - viewport())
    const scrollTo = (n: number) => {
      offset = Math.max(0, Math.min(n, maxOffset()))
      tui.requestRender()
    }
    const nextHunk = (dir: 1 | -1) => {
      const starts = dir === 1 ? built.hunkStarts : [...built.hunkStarts].reverse()
      const target = starts.find((s) => (dir === 1 ? s > offset : s < offset))
      if (target !== undefined) scrollTo(target)
    }

    const KEYS: Array<[KeyId[], () => void]> = [
      [["j", "down"], () => scrollTo(offset + 1)],
      [["k", "up"], () => scrollTo(offset - 1)],
      [["space", "pageDown", "ctrl+f"], () => scrollTo(offset + viewport())],
      [["pageUp", "ctrl+b"], () => scrollTo(offset - viewport())],
      [["g", "home"], () => scrollTo(0)],
      [["shift+g", "end"], () => scrollTo(maxOffset())],
      [["n"], () => nextHunk(1)],
      [["p"], () => nextHunk(-1)],
      [["y"], onCopy],
      [["q", "escape"], () => done()],
    ]

    return {
      render(width: number) {
        const inner = innerWidth(width)
        const counts = [
          file.added > 0 && theme.fg("toolDiffAdded", `+${file.added}`),
          file.removed > 0 && theme.fg("toolDiffRemoved", `-${file.removed}`),
        ].filter(Boolean)
        const header = [theme.bold(file.path), theme.fg("muted", file.category), ...counts].join("  ")
        const body = built.rows.slice(offset, offset + viewport()).map((r) => r(inner))
        const total = built.rows.length
        const pos = `${Math.min(offset + 1, total)}-${Math.min(offset + viewport(), total)}/${total}`
        const hint = theme.fg("dim", `j/k scroll • space/pgup page • n/p hunk • g/G top/bottom • y copy path • q close  ${pos}`)
        return frame([header, ...body, hint], width, theme)
      },
      invalidate() {
        built = build()
      },
      handleInput(data: string) {
        KEYS.find(([keys]) => keys.some((k) => matchesKey(data, k)))?.[1]()
      },
    }
  }, { overlay, overlayOptions: OVERLAY_OPTIONS })
}
