import { type ExtensionContext, type Theme, getSettingsListTheme } from "@earendil-works/pi-coding-agent"
import { Input, type KeyId, type SelectItem, SelectList, type SettingItem, SettingsList, fuzzyFilter, matchesKey, wrapTextWithAnsi } from "@earendil-works/pi-tui"
import { ALIGNS, ENTER_ACTIONS, type GitStatusConfig, PLACEMENTS, writeConfigFile } from "./config.ts"
import { openDiffView } from "./diff-view.ts"
import { frame, innerWidth } from "./frame.ts"
import { type ChangedFile, copyToClipboard, fetchChangedFiles, runCustomCommand } from "./git.ts"

type Action = GitStatusConfig["enterAction"]

const ACTION_LABELS: Record<Action, string> = {
  diff: "view diff",
  copy: "copy path",
  command: "run command",
}

const ACTION_KEYS: Array<[KeyId, Action]> = [
  ["ctrl+d", "diff"],
  ["ctrl+y", "copy"],
  ["ctrl+e", "command"],
]

const PICKER_OVERLAY = { width: "70%", minWidth: 60, maxHeight: "80%", anchor: "center" } as const

const VIM_STEPS: Array<[KeyId, number]> = [
  ["j", 1],
  ["k", -1],
]

const fileKey = (file: ChangedFile) => `${file.category}:${file.path}`

function describeFile(file: ChangedFile): string {
  if (file.category === "Untracked") return "Untracked  new"
  const counts = [file.added > 0 && `+${file.added}`, file.removed > 0 && `-${file.removed}`].filter(Boolean)
  return [file.category.padEnd(10), file.code, ...counts].join(" ")
}

function formatCustomCommand(cmd: GitStatusConfig["customCommand"]): string {
  if (!cmd) return "not set"
  const raw = Array.isArray(cmd) ? cmd.join(" ") : cmd
  return raw.length > 48 ? `${raw.slice(0, 45)}...` : raw
}

async function copyPath(ctx: ExtensionContext, filePath: string): Promise<void> {
  const ok = await copyToClipboard(filePath)
  ctx.ui.notify(ok ? `Copied ${filePath}` : `Clipboard unavailable (${filePath})`, ok ? "info" : "warning")
}

function runCommand(ctx: ExtensionContext, config: GitStatusConfig, dir: string, file: ChangedFile): void {
  if (!config.customCommand) {
    ctx.ui.notify("No customCommand set (/git-status settings)", "warning")
    return
  }
  const result = runCustomCommand(config.customCommand, dir, file)
  if (!result.ok) ctx.ui.notify(result.error ?? "Failed to run custom command", "error")
}

/** Changed-files picker. Loops back to the list after each action when `reopenList` is on. */
export async function openPicker(ctx: ExtensionContext, dir: string, config: GitStatusConfig): Promise<void> {
  const handlers: Record<Action, (file: ChangedFile) => void | Promise<void>> = {
    diff: (file) => openDiffView(ctx, dir, file, () => void copyPath(ctx, file.path), config.overlay),
    copy: (file) => copyPath(ctx, file.path),
    command: (file) => runCommand(ctx, config, dir, file),
  }
  const secondary = ACTION_KEYS.filter(
    ([, action]) => action !== config.enterAction && (action !== "command" || config.customCommand),
  ).map(([key, action]) => `${key} ${ACTION_LABELS[action]}`)
  const enterHint = `enter ${ACTION_LABELS[config.enterAction]}`
  const HINTS = {
    typing: ["type to filter", "↑↓ move", enterHint, ...secondary, "esc clear"],
    filtered: ["j/k move", "/ edit filter", enterHint, ...secondary, "esc clear filter", "q close"],
    plain: ["j/k move", "/ filter", enterHint, ...secondary, "q/esc close"],
  }

  // Persist across reopen (reopenList) so the user lands where they left off.
  let focused: string | undefined
  let query = ""

  while (true) {
    const files = await fetchChangedFiles(dir)
    if (files.length === 0) {
      ctx.ui.notify("Working tree clean", "info")
      return
    }
    const byKey = new Map(files.map((f) => [fileKey(f), f]))
    const items: SelectItem[] = files.map((f) => ({ value: fileKey(f), label: f.path, description: describeFile(f) }))
    const searchText = (item: SelectItem) => `${item.label} ${byKey.get(item.value)?.category ?? ""}`

    const picked = await ctx.ui.custom<{ action: Action; file: ChangedFile } | undefined>((tui, theme, _kb, done) => {
      const listTheme = {
        selectedPrefix: (t: string) => theme.fg("accent", t),
        selectedText: (t: string) => theme.fg("accent", t),
        description: (t: string) => theme.fg("muted", t),
        scrollInfo: (t: string) => theme.fg("dim", t),
        noMatch: (t: string) => theme.fg("warning", t),
      }
      let typing = false
      let visible = items
      let list: SelectList

      const finish = (action: Action) => {
        const item = list.getSelectedItem()
        const file = item && byKey.get(item.value)
        if (file) done({ action, file })
      }
      // SelectList filtering is prefix-on-value only, so rebuild it from a fuzzy-filtered subset (as Pi's submenus do).
      const rebuild = (selectValue?: string) => {
        visible = query ? fuzzyFilter(items, query, searchText) : items
        list = new SelectList(visible, Math.max(1, Math.min(visible.length, 15)), listTheme)
        const idx = visible.findIndex((i) => i.value === selectValue)
        if (idx >= 0) list.setSelectedIndex(idx)
        list.onSelect = () => finish(config.enterAction)
      }
      const setQuery = (next: string) => {
        query = next
        rebuild()
      }
      const moveBy = (step: number) => {
        if (!visible.length) return
        const current = visible.findIndex((i) => i.value === list.getSelectedItem()?.value)
        list.setSelectedIndex((current + step + visible.length) % visible.length)
      }
      rebuild(focused)

      const typingInput = (data: string) => {
        if (matchesKey(data, "escape")) {
          typing = false
          setQuery("")
        } else if (matchesKey(data, "backspace")) {
          if (query) setQuery(query.slice(0, -1))
          else typing = false
        } else if (isPrintable(data)) setQuery(query + data)
        else list.handleInput(data) // arrows, enter, page keys
      }
      const navInput = (data: string) => {
        const step = VIM_STEPS.find(([key]) => matchesKey(data, key))?.[1]
        if (step) moveBy(step)
        else if (matchesKey(data, "/")) typing = true
        else if (matchesKey(data, "escape") && query) setQuery("")
        else if (matchesKey(data, "q") || matchesKey(data, "escape")) done(undefined)
        else list.handleInput(data)
      }

      return {
        capturesViewportInput: true,
        render(width: number) {
          const count = query ? ` ${visible.length}/${items.length}` : ""
          const title = theme.fg("accent", theme.bold(`Git status (${files.length} changed)`)) + theme.fg("dim", count)
          const filterLine = typing || query ? [theme.fg("accent", "/ ") + query + (typing ? theme.fg("accent", "▏") : "")] : []
          const hint = wrapTextWithAnsi(HINTS[typing ? "typing" : query ? "filtered" : "plain"].join(" • "), innerWidth(width))
          const hintLines = hint.map((l) => theme.fg("dim", l))
          return frame([title, ...filterLine, "", ...list.render(innerWidth(width)), "", ...hintLines], width, theme)
        },
        invalidate: () => list.invalidate(),
        handleInput(data: string) {
          const action = ACTION_KEYS.find(([key]) => matchesKey(data, key))?.[1]
          if (action) finish(action)
          else if (typing) typingInput(data)
          else navInput(data)
          tui.requestRender()
        },
      }
    }, { overlay: config.overlay, overlayOptions: PICKER_OVERLAY })

    if (!picked) return
    focused = fileKey(picked.file)
    await handlers[picked.action](picked.file)
    if (!config.reopenList) return
  }
}

/** Plain text input (single chars or paste), excluding control and escape sequences. */
const isPrintable = (data: string) => data.length > 0 && !/[\x00-\x1f\x7f]/.test(data)

const SETTINGS_OVERLAY = { width: "60%", minWidth: 60, maxHeight: "80%", anchor: "center" } as const

const ON_OFF = ["on", "off"]

/** SettingsList keeps its index private, so j/k are translated to arrow key sequences. */
const VIM_ARROWS: Array<[KeyId, string]> = [
  ["j", "\x1b[B"],
  ["k", "\x1b[A"],
]
const toBool = (v: string) => v === "on"
const fromBool = (v: boolean) => (v ? "on" : "off")

/** customCommand side effects: first command switches Enter to "command"; clearing it falls back to "diff". */
function customCommandUpdates(value: string, c: GitStatusConfig): Partial<GitStatusConfig> {
  const cmd = value.trim()
  if (cmd) return !c.customCommand && c.enterAction !== "command" ? { customCommand: cmd, enterAction: "command" } : { customCommand: cmd }
  return c.enterAction === "command" ? { customCommand: null, enterAction: "diff" } : { customCommand: null }
}

const TO_UPDATES: { [K in keyof GitStatusConfig]: (value: string, c: GitStatusConfig) => Partial<GitStatusConfig> } = {
  placement: (v) => ({ placement: v as GitStatusConfig["placement"] }),
  align: (v) => ({ align: v as GitStatusConfig["align"] }),
  stats: (v) => ({ stats: toBool(v) }),
  showBranch: (v) => ({ showBranch: toBool(v) }),
  showType: (v) => ({ showType: toBool(v) }),
  reopenList: (v) => ({ reopenList: toBool(v) }),
  overlay: (v) => ({ overlay: toBool(v) }),
  enterAction: (v) => ({ enterAction: v as Action }),
  customCommand: customCommandUpdates,
}

const PLACEMENT_NAMES: Record<GitStatusConfig["placement"], [name: string, hint?: string]> = {
  belowEditor: ["Below", "belowEditor"],
  aboveEditor: ["Top", "aboveEditor"],
  footer: ["Footer"],
}

function placementLabel(p: GitStatusConfig["placement"], theme: Theme): string {
  const [name, hint] = PLACEMENT_NAMES[p]
  return hint ? `${name} ${theme.fg("dim", `(${hint})`)}` : name
}

const DISPLAY: { [K in keyof GitStatusConfig]: (c: GitStatusConfig, theme: Theme) => string } = {
  placement: (c, theme) => placementLabel(c.placement, theme),
  align: (c) => c.align,
  stats: (c) => fromBool(c.stats),
  showBranch: (c) => fromBool(c.showBranch),
  showType: (c) => fromBool(c.showType),
  reopenList: (c) => fromBool(c.reopenList),
  overlay: (c) => fromBool(c.overlay),
  enterAction: (c) => c.enterAction,
  customCommand: (c) => formatCustomCommand(c.customCommand),
}

function commandInput(theme: Theme, current: GitStatusConfig["customCommand"], done: (value?: string) => void) {
  const input = new Input({ placeholder: "e.g. code {abs}" })
  input.setValue(Array.isArray(current) ? current.join(" ") : (current ?? ""))
  input.focused = true
  input.onSubmit = (value) => done(value)
  input.onEscape = () => done()
  return {
    render: (width: number) => [
      theme.fg("accent", theme.bold("Custom command")),
      theme.fg("muted", "Placeholders: {file} {abs} {dir} {staged}. Empty clears."),
      "",
      ...input.render(width),
      "",
      theme.fg("dim", "enter save • esc back"),
    ],
    invalidate: () => input.invalidate(),
    handleInput: (data: string) => input.handleInput(data),
  }
}

/** Settings panel (SettingsList). Every change is written to the config file and applied live via onUpdate. */
export async function openSettings(
  ctx: ExtensionContext,
  getConfig: () => GitStatusConfig,
  onUpdate: (next: GitStatusConfig, prev: GitStatusConfig) => void,
): Promise<void> {
  await ctx.ui.custom<void>((tui, theme, _kb, done) => {
    const c = getConfig()
    // j/k only navigate the main list; inside the text submenu they must type.
    let inSubmenu = false

    // SettingsList has no disabled state: it keeps item objects by reference and only cycles items with `values`,
    // so the footer case drops `values` and grays the row out.
    const alignItem: SettingItem = { id: "align", label: "", currentValue: "" }
    const syncAlign = (cfg: GitStatusConfig) => {
      const footer = cfg.placement === "footer"
      alignItem.label = footer ? theme.fg("dim", "Alignment") : "Alignment"
      alignItem.currentValue = footer ? theme.fg("dim", `${cfg.align} (n/a in footer)`) : DISPLAY.align(cfg, theme)
      alignItem.values = footer ? undefined : [...ALIGNS]
      alignItem.description = footer
        ? "Not available in footer: the line is shared with other extensions"
        : "Left or right edge of the line (Top/Below)"
    }
    syncAlign(c)

    const items: SettingItem[] = [
      { id: "placement", label: "Placement", description: "Where the status line renders", currentValue: DISPLAY.placement(c, theme), values: PLACEMENTS.map((p) => placementLabel(p, theme)) },
      alignItem,
      { id: "stats", label: "Diff stats", description: "Show +N -M ?U in the status line", currentValue: DISPLAY.stats(c, theme), values: ON_OFF },
      { id: "showType", label: "Type label", description: "Show 'branch' or 'worktree' before the name", currentValue: DISPLAY.showType(c, theme), values: ON_OFF },
      { id: "showBranch", label: "Branch name", description: "Show the branch name (Pi's footer already shows it)", currentValue: DISPLAY.showBranch(c, theme), values: ON_OFF },
      { id: "reopenList", label: "Reopen list", description: "Return to the picker after each action", currentValue: DISPLAY.reopenList(c, theme), values: ON_OFF },
      { id: "overlay", label: "Floating overlay", description: "Picker, diff and settings float above the chat", currentValue: DISPLAY.overlay(c, theme), values: ON_OFF },
      { id: "enterAction", label: "Enter action", description: "What Enter does in the picker", currentValue: DISPLAY.enterAction(c, theme), values: [...ENTER_ACTIONS] },
      {
        id: "customCommand",
        label: "Custom command",
        description: "Detached command for ctrl+e (or Enter when enter action is command)",
        currentValue: DISPLAY.customCommand(c, theme),
        submenu: (_value, close) => {
          inSubmenu = true
          return commandInput(theme, getConfig().customCommand, (value) => {
            inSubmenu = false
            close(value)
          })
        },
      },
    ]

    const list = new SettingsList(
      items,
      items.length,
      getSettingsListTheme(),
      (id, value) => {
        const key = id as keyof GitStatusConfig
        const prev = getConfig()
        // Placement values are display labels; map back to the config value.
        const raw = key === "placement" ? (PLACEMENTS.find((p) => placementLabel(p, theme) === value) ?? value) : value
        const updates = TO_UPDATES[key](raw, prev)
        try {
          writeConfigFile(updates)
        } catch {
          ctx.ui.notify("Failed to save git-status.json", "error")
          return
        }
        const next = { ...prev, ...updates }
        onUpdate(next, prev)
        // Re-sync displayed values: customCommand is shown truncated and may also change enterAction.
        for (const k of Object.keys(updates) as Array<keyof GitStatusConfig>) list.updateValue(k, DISPLAY[k](next, theme))
        syncAlign(next)
        tui.requestRender()
      },
      () => done(),
    )
    const title = theme.fg("accent", theme.bold("Git status settings"))

    return {
      capturesViewportInput: list.capturesViewportInput,
      render: (width: number) => frame([title, "", ...list.render(innerWidth(width))], width, theme),
      invalidate: () => list.invalidate(),
      handleInput(data: string) {
        const arrow = inSubmenu ? undefined : VIM_ARROWS.find(([key]) => matchesKey(data, key))?.[1]
        list.handleInput(arrow ?? data)
        tui.requestRender()
      },
    }
  }, { overlay: getConfig().overlay, overlayOptions: SETTINGS_OVERLAY })
}
