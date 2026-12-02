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

const ALIGNERS: Record<GitStatusConfig["align"], (text: string, width: number) => string> = {
  left: (text) => ` ${text}`,
  right: (text, width) => `${" ".repeat(Math.max(0, width - visibleWidth(text) - 1))}${text} `,
}

/** Widget component so the line can be aligned against the real render width. */
function widget(ui: ExtensionUIContext, text: string, config: GitStatusConfig, placement: WidgetPlacement): void {
  ui.setWidget(
    STATUS_KEY,
    () => ({
      render: (width: number) => [truncateToWidth(ALIGNERS[config.align](text, width), width)],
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
