import type { Theme } from "@earendil-works/pi-coding-agent"
import { truncateToWidth } from "@earendil-works/pi-tui"

/** Inner content width for a frame of the given outer width ("│ " + content + " │"). */
export const innerWidth = (width: number) => Math.max(1, width - 4)

/** Wrap pre-rendered lines (each at most innerWidth wide) in a rounded box padded to `width`. */
export function frame(lines: readonly string[], width: number, theme: Theme): string[] {
  const inner = innerWidth(width)
  const b = (s: string) => theme.fg("borderAccent", s)
  const hr = "─".repeat(inner + 2)
  return [
    b(`╭${hr}╮`),
    ...lines.map((l) => `${b("│")} ${truncateToWidth(l, inner, "", true)} ${b("│")}`),
    b(`╰${hr}╯`),
  ]
}
