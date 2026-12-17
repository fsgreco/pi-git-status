import type { ExtensionUIContext, Theme, WidgetPlacement } from "@earendil-works/pi-coding-agent"
import { parseColor, truncateToWidth, visibleWidth } from "@earendil-works/pi-tui"
import type { GitStatusConfig } from "./config.ts"
import type { GitState, GitStatusData, WorktreeInfo } from "./git.ts"

export const STATUS_KEY = "git-status"

const UNSTAGED_YELLOW = parseColor("#eab308")

const DOT: Record<GitState, (theme: Theme) => string> = {
  clean: (t) => t.fg("success", "◉"),
  staged: (t) => t.fg("warning", "◉"),
  unstaged: (t) => t.style("◉", { fg: UNSTAGED_YELLOW }),
  untracked: (t) => t.fg("muted", "◉"),
  unknown: (t) => t.fg("muted", "◉"),
}

/** `showBranch` duplicates Pi's footer `(branch)`; it is on by default and can be turned off there. */
export function formatStatus(status: GitStatusData, wt: WorktreeInfo, theme: Theme, config: GitStatusConfig): string {
  const parts = [DOT[status.state](theme)]
  const branch = config.showBranch && status.branch
  if (config.showType) parts.push(theme.bold(wt.isWorktree ? "worktree" : "branch"))
  if (wt.isWorktree) {
    parts.push(theme.fg("muted", wt.rootName))
    if (branch) parts.push(theme.fg("muted", `(${branch})`))
  } else if (branch) {
    parts.push(theme.fg("muted", branch))
  }

  const sync = [status.ahead > 0 && `↑${status.ahead}`, status.behind > 0 && `↓${status.behind}`].filter(Boolean)
  if (sync.length) parts.push(theme.fg("accent", sync.join(" ")))

  const stats = [
    status.added > 0 && theme.fg("toolDiffAdded", `+${status.added}`),
    status.removed > 0 && theme.fg("toolDiffRemoved", `-${status.removed}`),
    status.untracked > 0 && theme.fg("muted", `?${status.untracked}`),
  ].filter(Boolean)
  if (config.stats && stats.length) parts.push(stats.join(" "))

  return parts.join(" ")
}

/**
 * Shared-row protocol over `pi.events`: this widget hosts segments from other extensions on the same line
 * (e.g. pi-github-notifications). Same side = appended after our text. With no segments the line renders as before.
 * - `host`: we announce `{ v, host: { placement, align } | null }` (null = no line to share).
 * - `discover`: a guest asks us to announce again (load order).
 * - `segment`: a guest publishes `RowSegment`; messages with an unknown `v` are ignored.
 */
export const ROW_PROTOCOL_VERSION = 1
export const ROW_CHANNELS = {
  host: "fsgreco:row:host",
  discover: "fsgreco:row:discover",
  segment: "fsgreco:row:segment",
} as const

export interface RowSegment {
  v: number
  id: string
  placement: WidgetPlacement
  align: GitStatusConfig["align"] | "center"
  render?: (theme: Theme) => string // undefined = segment withdrawn
}

const segments = new Map<string, RowSegment>()

export function setSegment(segment: RowSegment): void {
  if (segment.v !== ROW_PROTOCOL_VERSION) return
  if (segment.render) segments.set(segment.id, segment)
  else segments.delete(segment.id)
}

/** A broken guest must never break our own line. */
function renderSegment(segment: RowSegment, theme: Theme): string {
  try {
    return segment.render!(theme)
  } catch {
    return ""
  }
}

/** Widget component so the line can be aligned against the real render width. */
function widget(ui: ExtensionUIContext, text: string, config: GitStatusConfig, placement: WidgetPlacement): void {
  ui.setWidget(
    STATUS_KEY,
    (_tui, theme) => ({
      render: (width: number) => {
        const side = (align: RowSegment["align"]) =>
          [
            align === config.align ? text : "",
            ...[...segments.values()].filter((s) => s.placement === placement && s.align === align).map((s) => renderSegment(s, theme)),
          ]
            .filter(Boolean)
            .join("  ")
        const left = side("left") && ` ${side("left")}`
        const center = side("center")
        const right = side("right") && `${side("right")} `
        // Center aims for the middle but never overlaps the left side.
        const before = center ? Math.max(1, Math.floor((width - visibleWidth(center)) / 2) - visibleWidth(left)) : 0
        const after = Math.max(0, width - visibleWidth(left) - before - visibleWidth(center) - visibleWidth(right))
        return [truncateToWidth(left + " ".repeat(before) + center + " ".repeat(after) + right, width)]
      },
      invalidate() {},
    }),
    { placement },
  )
}

const RENDERERS: Record<GitStatusConfig["placement"], (ui: ExtensionUIContext, text: string, config: GitStatusConfig) => void> = {
  footer: (ui, text) => ui.setStatus(STATUS_KEY, text), // footer joins other extension statuses: alignment not applicable
  aboveEditor: (ui, text, config) => widget(ui, text, config, "aboveEditor"),
  belowEditor: (ui, text, config) => widget(ui, text, config, "belowEditor"),
}

export function showStatus(ui: ExtensionUIContext, config: GitStatusConfig, text: string): void {
  RENDERERS[config.placement](ui, text, config)
}

export function clearStatus(ui: ExtensionUIContext): void {
  ui.setStatus(STATUS_KEY, undefined)
  ui.setWidget(STATUS_KEY, undefined)
}
