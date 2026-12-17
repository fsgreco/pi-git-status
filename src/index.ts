import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent"
import { type GitStatusConfig, resolveConfig } from "./config.ts"
import { openPicker, openSettings } from "./dialogs.ts"
import { fetchGitStatus, fetchWorktreeInfo, invalidateGitStatusCache, watchGitDir } from "./git.ts"
import { clearStatus, formatStatus, ROW_CHANNELS, ROW_PROTOCOL_VERSION, type RowSegment, setSegment, showStatus } from "./widget.ts"

const REFRESH_DEBOUNCE_MS = 750
const MUTATING_TOOLS = new Set(["bash", "powershell", "edit", "write"])
const SUBCOMMANDS = ["refresh", "settings"] as const

export default function gitStatus(pi: ExtensionAPI) {
  let config: GitStatusConfig = resolveConfig()
  let ctx: ExtensionContext | undefined
  let timer: ReturnType<typeof setTimeout> | undefined
  let stopWatch = () => {}
  let lastText: string | undefined // currently shown line, re-rendered when a row segment changes
  let announced: string | undefined

  /** Shared-row protocol: tell guests where our widget lives (null = no widget to share). */
  function announce(force = false) {
    const host = ctx && lastText !== undefined && config.placement !== "footer" ? { placement: config.placement, align: config.align } : null
    const key = JSON.stringify(host)
    if (!force && key === announced) return
    announced = key
    pi.events.emit(ROW_CHANNELS.host, { v: ROW_PROTOCOL_VERSION, host })
  }

  function show(c: ExtensionContext, text: string) {
    lastText = text
    showStatus(c.ui, config, text)
    announce()
  }

  function hide(c: ExtensionContext) {
    lastText = undefined
    clearStatus(c.ui)
    announce()
  }

  pi.events.on(ROW_CHANNELS.discover, () => announce(true))
  pi.events.on(ROW_CHANNELS.segment, (segment) => {
    setSegment(segment as RowSegment)
    if (ctx && lastText !== undefined) showStatus(ctx.ui, config, lastText)
  })

  async function refresh() {
    // Capture the session: after an await it may have shut down (ctx cleared) or been replaced.
    const c = ctx
    if (!c?.hasUI) return
    const wt = await fetchWorktreeInfo(c.cwd)
    if (ctx !== c) return
    if (!wt.gitDir) return hide(c)
    const status = await fetchGitStatus(c.cwd, config.stats)
    if (ctx !== c) return
    if (status.state === "unknown") return hide(c)
    show(c, formatStatus(status, wt, c.ui.theme, config))
  }

  function refreshNow() {
    clearTimeout(timer)
    invalidateGitStatusCache()
    void refresh()
  }

  function scheduleRefresh() {
    clearTimeout(timer)
    timer = setTimeout(refreshNow, REFRESH_DEBOUNCE_MS)
  }

  async function open(c: ExtensionContext) {
    if (c.mode !== "tui") return
    const wt = await fetchWorktreeInfo(c.cwd)
    if (!wt.gitDir) return c.ui.notify("Not in a git repository", "warning")
    await openPicker(c, c.cwd, config)
    refreshNow()
  }

  async function settings(c: ExtensionContext) {
    if (c.mode !== "tui") return // ctx.ui.custom() panel: TUI only (RPC has a UI but no custom components)
    await openSettings(
      c,
      () => config,
      (next, prev) => {
        config = next
        if (next.placement !== prev.placement) hide(c)
        refreshNow()
      },
    )
  }

  pi.on("session_start", async (_event, c) => {
    ctx = c
    if (!c.hasUI) return
    config = resolveConfig()
    await refresh()
    const wt = await fetchWorktreeInfo(c.cwd)
    if (wt.gitDir) stopWatch = watchGitDir(wt.gitDir, scheduleRefresh)
  })

  pi.on("session_shutdown", () => {
    clearTimeout(timer)
    stopWatch()
    ctx = undefined
    lastText = undefined
    announce() // guests fall back to their own widget
  })

  pi.on("tool_execution_end", (event) => {
    if (MUTATING_TOOLS.has(event.toolName)) scheduleRefresh()
  })

  pi.on("agent_settled", () => scheduleRefresh())

  const SUBCOMMAND_HANDLERS: Record<(typeof SUBCOMMANDS)[number], (c: ExtensionContext) => void | Promise<void>> = {
    refresh: (c) => {
      refreshNow()
      c.ui.notify("Git status refreshed", "info")
    },
    settings,
  }

  pi.registerCommand("git-status", {
    description: "Changed files picker (args: refresh | settings)",
    getArgumentCompletions: (prefix) =>
      SUBCOMMANDS.filter((s) => s.startsWith(prefix.trim())).map((s) => ({ value: s, label: s })),
    handler: async (args, c) => {
      const sub = SUBCOMMANDS.find((s) => s === args.trim().toLowerCase())
      await (sub ? SUBCOMMAND_HANDLERS[sub](c) : open(c))
    },
  })

  pi.registerShortcut("alt+g", {
    description: "Git status: changed files",
    handler: (c) => open(c),
  })
}
