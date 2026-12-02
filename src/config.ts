import fs from "node:fs"
import path from "node:path"
import { getAgentDir } from "@earendil-works/pi-coding-agent"

export const PLACEMENTS = ["belowEditor", "aboveEditor", "footer"] as const
export const ENTER_ACTIONS = ["diff", "copy", "command"] as const
export const ALIGNS = ["left", "right"] as const

export interface GitStatusConfig {
  placement: (typeof PLACEMENTS)[number]
  /** Only applies to aboveEditor/belowEditor; the footer line is shared with other extensions. */
  align: (typeof ALIGNS)[number]
  stats: boolean
  showBranch: boolean
  showType: boolean
  enterAction: (typeof ENTER_ACTIONS)[number]
  customCommand: string | string[] | null
  reopenList: boolean
  overlay: boolean
}

export const DEFAULT_CONFIG: Readonly<GitStatusConfig> = {
  placement: "belowEditor",
  align: "left",
  stats: true,
  showBranch: false,
  showType: true,
  enterAction: "diff",
  customCommand: null,
  reopenList: true,
  overlay: true,
}

const BOOLS: Record<string, boolean> = { true: true, "1": true, false: false, "0": false }

function parseBool(value: any): boolean | undefined {
  if (typeof value === "boolean") return value
  return typeof value === "string" ? BOOLS[value.trim().toLowerCase()] : undefined
}

function parseCustomCommand(value: any): GitStatusConfig["customCommand"] | undefined {
  if (value === null) return null
  if (typeof value === "string") return value.trim() || null
  if (Array.isArray(value) && value.length > 0 && value.every((item) => typeof item === "string")) return value
  return undefined
}

/** Each parser returns undefined for missing/invalid input so the next source wins. */
const PARSERS: { [K in keyof GitStatusConfig]: (value: any) => GitStatusConfig[K] | undefined } = {
  placement: (v) => PLACEMENTS.find((p) => p === v),
  align: (v) => ALIGNS.find((a) => a === v),
  stats: parseBool,
  showBranch: parseBool,
  showType: parseBool,
  enterAction: (v) => ENTER_ACTIONS.find((a) => a === v),
  customCommand: parseCustomCommand,
  reopenList: parseBool,
  overlay: parseBool,
}

const ENV_KEYS: Record<keyof GitStatusConfig, string> = {
  placement: "PI_GIT_STATUS_PLACEMENT",
  align: "PI_GIT_STATUS_ALIGN",
  stats: "PI_GIT_STATUS_STATS",
  showBranch: "PI_GIT_STATUS_SHOW_BRANCH",
  showType: "PI_GIT_STATUS_SHOW_TYPE",
  enterAction: "PI_GIT_STATUS_ENTER_ACTION",
  customCommand: "PI_GIT_STATUS_COMMAND",
  reopenList: "PI_GIT_STATUS_REOPEN_LIST",
  overlay: "PI_GIT_STATUS_OVERLAY",
}

export function resolveConfigPath(): string {
  return process.env.PI_GIT_STATUS_CONFIG ?? path.join(getAgentDir(), "git-status.json")
}

function readJson(filePath: string): Record<string, any> {
  try {
    return JSON.parse(fs.readFileSync(filePath, "utf8"))
  } catch {
    return {}
  }
}

/** Precedence: config file > env > defaults (env acts as machine-level defaults; the settings dialog writes the file). */
export function resolveConfig(): GitStatusConfig {
  const fromFile = readJson(resolveConfigPath())
  const pick = <K extends keyof GitStatusConfig>(key: K): GitStatusConfig[K] =>
    PARSERS[key](fromFile[key]) ?? PARSERS[key](process.env[ENV_KEYS[key]]) ?? DEFAULT_CONFIG[key]

  return {
    placement: pick("placement"),
    align: pick("align"),
    stats: pick("stats"),
    showBranch: pick("showBranch"),
    showType: pick("showType"),
    enterAction: pick("enterAction"),
    customCommand: pick("customCommand"),
    reopenList: pick("reopenList"),
    overlay: pick("overlay"),
  }
}

export function writeConfigFile(updates: Partial<GitStatusConfig>): void {
  const filePath = resolveConfigPath()
  const next: Record<string, any> = { ...readJson(filePath), ...updates }
  if (updates.customCommand === null) delete next.customCommand
  fs.mkdirSync(path.dirname(filePath), { recursive: true })
  fs.writeFileSync(filePath, `${JSON.stringify(next, null, 2)}\n`, "utf8")
}
