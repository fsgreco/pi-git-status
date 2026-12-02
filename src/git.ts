import { execFile, spawn } from "node:child_process"
import fs from "node:fs"
import path from "node:path"
import { promisify } from "node:util"

const execFileAsync = promisify(execFile)

export type GitState = "clean" | "staged" | "unstaged" | "untracked" | "unknown"
export type FileCategory = "Staged" | "Unstaged" | "Untracked"

export interface GitStatusData {
  state: GitState
  added: number
  removed: number
  untracked: number
  ahead: number
  behind: number
  branch: string
}

export interface ChangedFile {
  path: string
  category: FileCategory
  code: string
  added: number
  removed: number
}

interface GitCacheEntry {
  data: GitStatusData
  hasStats: boolean
  ts: number
}

export interface WorktreeInfo {
  isWorktree: boolean
  rootName: string
  /** Absolute per-worktree git dir (holds HEAD and index). Empty when not a repo. */
  gitDir: string
}

export const EMPTY_STATUS: GitStatusData = { state: "unknown", added: 0, removed: 0, untracked: 0, ahead: 0, behind: 0, branch: "" }

const gitStatusCache = new Map<string, GitCacheEntry>()
const worktreeCache = new Map<string, WorktreeInfo>()
const CACHE_TTL_MS = 2000

export function getCachedWorktree(dir: string): WorktreeInfo | null {
  return worktreeCache.get(dir) ?? null
}

export async function fetchWorktreeInfo(dir: string): Promise<WorktreeInfo> {
  const cached = worktreeCache.get(dir)
  if (cached) return cached

  let info: WorktreeInfo = { isWorktree: false, rootName: path.basename(dir), gitDir: "" }
  try {
    const out = await runGit(dir, ["rev-parse", "--git-dir", "--git-common-dir", "--show-toplevel"])
    const [gitDir, gitCommonDir, toplevel] = out.split("\n")
    if (gitDir && gitCommonDir) {
      const isWorktree = path.resolve(dir, gitDir) !== path.resolve(dir, gitCommonDir)
      const rootName = toplevel ? path.basename(toplevel) : path.basename(dir)
      info = { isWorktree, rootName, gitDir: path.resolve(dir, gitDir) }
    }
  } catch {}

  worktreeCache.set(dir, info)
  return info
}

export async function runGit(dir: string, args: string[]): Promise<string> {
  // --no-optional-locks: never rewrite the index from read-only calls, so our own
  // `git status` cannot retrigger the .git watcher.
  // color.ui=false: a user's `color.ui=always` would put ANSI codes in output we parse.
  const { stdout } = await execFileAsync("git", ["--no-optional-locks", "-c", "color.ui=false", ...args], {
    cwd: dir,
    encoding: "utf8",
    timeout: 2000,
    maxBuffer: 1024 * 1024,
  })
  return stdout.trimEnd()
}

/** Diff flags that keep user config (external diff tools, textconv filters) out of output we parse. */
const DIFF = ["diff", "--no-ext-diff", "--no-textconv"]

type LineStats = { added: number; removed: number }

/**
 * Parses `git diff --numstat -z`: `added\tremoved\tpath\0`, or for renames `added\tremoved\t\0old\0new\0`.
 * Binary files report `-`. Keyed by the new path, which is what `git status` shows.
 */
export function parseNumstatZ(out: string): Map<string, LineStats> {
  const map = new Map<string, LineStats>()
  const records = out.split("\0")
  for (let i = 0; i < records.length; i++) {
    const m = /^(\d+|-)\t(\d+|-)\t([\s\S]*)$/.exec(records[i])
    if (!m) continue
    const filePath = m[3] || records[i + 2]
    if (!m[3]) i += 2
    map.set(filePath, { added: m[1] === "-" ? 0 : Number(m[1]), removed: m[2] === "-" ? 0 : Number(m[2]) })
  }
  return map
}

async function fetchDiffStats(dir: string): Promise<LineStats> {
  try {
    let out: string
    try {
      out = await runGit(dir, [...DIFF, "--numstat", "-z", "HEAD"])
    } catch {
      // No commits yet: compare against the empty tree (hash-object works for SHA-1 and SHA-256 repos).
      const emptyTree = await runGit(dir, ["hash-object", "-t", "tree", "/dev/null"])
      out = await runGit(dir, [...DIFF, "--numstat", "-z", emptyTree])
    }
    let added = 0
    let removed = 0
    for (const stat of parseNumstatZ(out).values()) {
      added += stat.added
      removed += stat.removed
    }
    return { added, removed }
  } catch {
    return { added: 0, removed: 0 }
  }
}

export function getCachedGitStatus(dir: string, includeStats: boolean): GitStatusData | null {
  const cached = gitStatusCache.get(dir)
  if (cached && Date.now() - cached.ts < CACHE_TTL_MS && (cached.hasStats || !includeStats)) {
    return cached.data
  }
  return null
}

export function invalidateGitStatusCache(dir?: string): void {
  if (dir) gitStatusCache.delete(dir)
  else gitStatusCache.clear()
}

/** `## main...origin/main [ahead 1]`, `## No commits yet on main`, `## HEAD (no branch)` */
export function parseBranch(header: string): string {
  const name = header.slice(3).replace(/^No commits yet on /, "").split("...")[0].replace(/ \[.*\]$/, "")
  return name === "HEAD (no branch)" ? "detached" : name
}

export function parseAheadBehind(header: string): { ahead: number; behind: number } {
  const bracket = header.match(/\[([^\]]+)\]$/)?.[1]
  if (!bracket) return { ahead: 0, behind: 0 }
  return {
    ahead: Number(bracket.match(/ahead (\d+)/)?.[1] ?? 0),
    behind: Number(bracket.match(/behind (\d+)/)?.[1] ?? 0),
  }
}

export async function fetchGitStatus(dir: string, includeStats: boolean): Promise<GitStatusData> {
  const cached = getCachedGitStatus(dir, includeStats)
  if (cached) return cached

  let data: GitStatusData
  try {
    const out = await runGit(dir, ["status", "--porcelain", "--branch"])
    const allLines = out ? out.split("\n") : []
    const hasHeader = allLines[0]?.startsWith("## ")
    const { ahead, behind } = hasHeader ? parseAheadBehind(allLines[0]) : { ahead: 0, behind: 0 }
    const branch = hasHeader ? parseBranch(allLines[0]) : ""
    const lines = hasHeader ? allLines.slice(1) : allLines

    if (lines.length === 0) {
      data = { state: "clean", added: 0, removed: 0, untracked: 0, ahead, behind, branch }
    } else {
      const hasStaged = lines.some((l) => l[0] !== " " && l[0] !== "?" && l[0] !== "!")
      const hasUnstaged = lines.some((l) => l[1] !== " " && l[1] !== "?" && l[1] !== "!")
      const untracked = lines.filter((l) => l.startsWith("??")).length
      const state: GitState = hasStaged ? "staged" : hasUnstaged ? "unstaged" : "untracked"

      let added = 0
      let removed = 0
      if (includeStats && (hasStaged || hasUnstaged)) {
        const stats = await fetchDiffStats(dir)
        added = stats.added
        removed = stats.removed
      }
      data = { state, added, removed, untracked, ahead, behind, branch }
    }
  } catch {
    data = EMPTY_STATUS
  }

  gitStatusCache.set(dir, { data, hasStats: includeStats, ts: Date.now() })
  return data
}

/**
 * Parses `git status --porcelain -z`: `XY path\0`, and for renames/copies `XY new\0old\0`.
 * NUL-separated paths are never quoted or escaped, so any filename round-trips exactly.
 */
export function parseChangedFiles(
  statusOut: string,
  stagedStats: Map<string, LineStats>,
  unstagedStats: Map<string, LineStats>,
): ChangedFile[] {
  const staged: ChangedFile[] = []
  const unstaged: ChangedFile[] = []
  const untracked: ChangedFile[] = []
  const records = statusOut.split("\0")

  for (let i = 0; i < records.length; i++) {
    const record = records[i]
    if (record.length < 4) continue
    const x = record[0]
    const y = record[1]
    const filePath = record.slice(3)
    if (x === "R" || x === "C" || y === "R" || y === "C") i++ // skip the original path record

    if (x === "?" && y === "?") {
      untracked.push({ path: filePath, category: "Untracked", code: "?", added: 0, removed: 0 })
      continue
    }
    if (x !== " " && x !== "!") {
      const stat = stagedStats.get(filePath)
      staged.push({ path: filePath, category: "Staged", code: x, added: stat?.added ?? 0, removed: stat?.removed ?? 0 })
    }
    if (y !== " " && y !== "!") {
      const stat = unstagedStats.get(filePath)
      unstaged.push({ path: filePath, category: "Unstaged", code: y, added: stat?.added ?? 0, removed: stat?.removed ?? 0 })
    }
  }

  return [...staged, ...unstaged, ...untracked]
}

export async function fetchChangedFiles(dir: string): Promise<ChangedFile[]> {
  try {
    const [statusOut, stagedNumstatOut, unstagedNumstatOut] = await Promise.all([
      runGit(dir, ["status", "--porcelain", "-z", "-uall"]),
      runGit(dir, [...DIFF, "--numstat", "-z", "--cached"]).catch(() => ""),
      runGit(dir, [...DIFF, "--numstat", "-z"]).catch(() => ""),
    ])
    return parseChangedFiles(statusOut, parseNumstatZ(stagedNumstatOut), parseNumstatZ(unstagedNumstatOut))
  } catch {
    return []
  }
}

export type FileDiffResult = { patch: string } | { notice: string }

const UNTRACKED_PREVIEW_LINES = 300

/** Untracked files get a synthetic "new file" patch so the diff view renders them like any other. */
function buildUntrackedPatch(filePath: string, content: string): string {
  const missingNewline = !content.endsWith("\n")
  const lines = (missingNewline ? content.split("\n") : content.split("\n").slice(0, -1)).slice(
    0,
    UNTRACKED_PREVIEW_LINES,
  )
  const body = lines.map((l) => `+${l}`)
  if (missingNewline && body.length > 0) body.push("\\ No newline at end of file")
  return [
    `diff --git a/${filePath} b/${filePath}`,
    "new file mode 100644",
    "--- /dev/null",
    `+++ b/${filePath}`,
    `@@ -0,0 +1,${lines.length} @@`,
    ...body,
  ].join("\n")
}

export async function fetchFileDiff(dir: string, file: ChangedFile): Promise<FileDiffResult> {
  if (file.category === "Untracked") {
    try {
      const fullPath = path.join(dir, file.path)
      const stat = fs.statSync(fullPath)
      if (stat.size > 64 * 1024) return { notice: `Untracked file (${Math.round(stat.size / 1024)} KB, preview skipped)` }
      const content = fs.readFileSync(fullPath, "utf8")
      return { patch: buildUntrackedPatch(file.path, content) }
    } catch {
      return { notice: "Unable to read untracked file" }
    }
  }

  try {
    const staged = file.category === "Staged" ? ["--cached"] : []
    const out = await runGit(dir, ["-c", "core.quotepath=false", ...DIFF, ...staged, "--", file.path])
    return out ? { patch: out } : { notice: "No textual diff (binary or empty change)" }
  } catch {
    return { notice: "Unable to load diff" }
  }
}

export function copyToClipboard(text: string): Promise<boolean> {
  const candidates: Array<[string, string[]]> =
    process.platform === "darwin"
      ? [["pbcopy", []]]
      : [
          ["wl-copy", []],
          ["xclip", ["-selection", "clipboard"]],
          ["xsel", ["--clipboard", "--input"]],
        ]

  const tryNext = (index: number): Promise<boolean> => {
    const cmd = candidates[index]
    if (!cmd) return Promise.resolve(false)
    return new Promise((resolve) => {
      try {
        const child = spawn(cmd[0], cmd[1], { stdio: ["pipe", "ignore", "ignore"] })
        child.on("error", () => {
          void tryNext(index + 1).then(resolve)
        })
        child.on("close", (code) => {
          if (code === 0) resolve(true)
          else void tryNext(index + 1).then(resolve)
        })
        child.stdin.write(text)
        child.stdin.end()
      } catch {
        void tryNext(index + 1).then(resolve)
      }
    })
  }

  return tryNext(0)
}

function shellQuote(value: string): string {
  return `'${value.replace(/'/g, "'\\''")}'`
}

function expandPlaceholders(template: string, vars: Record<string, string>, quotePaths: boolean): string {
  return template.replace(/\{(file|abs|dir|staged)\}/g, (_match, key: string) => {
    const val = vars[key] ?? ""
    if (!quotePaths || key === "staged") return val
    return shellQuote(val)
  })
}

export function runCustomCommand(
  command: string | string[],
  dir: string,
  file: ChangedFile,
): { ok: boolean; error?: string } {
  const abs = path.join(dir, file.path)
  const staged = file.category === "Staged" ? "--cached" : ""
  const vars = { file: file.path, abs, dir, staged }
  const env = {
    ...process.env,
    PI_GIT_FILE: file.path,
    PI_GIT_ABS: abs,
    PI_GIT_DIR: dir,
    PI_GIT_STAGED: staged,
  }

  try {
    if (Array.isArray(command)) {
      const expanded = command
        .map((part) => expandPlaceholders(part, vars, false))
        .filter((part, idx) => idx === 0 || part.length > 0)
      const [bin, ...args] = expanded
      if (!bin) return { ok: false, error: "Custom command is empty" }
      const child = spawn(bin, args, { cwd: dir, env, detached: true, stdio: "ignore" })
      child.on("error", () => {})
      child.unref()
      return { ok: true }
    }

    const expanded = expandPlaceholders(command, vars, true).trim()
    if (!expanded) return { ok: false, error: "Custom command is empty" }
    const child = spawn("/bin/sh", ["-c", expanded], { cwd: dir, env, detached: true, stdio: "ignore" })
    child.on("error", () => {})
    child.unref()
    return { ok: true }
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Failed to run command" }
  }
}

const WATCHED_FILES = new Set(["HEAD", "index"])

/**
 * Cheap external-change detection: staging, commits, checkouts from any terminal
 * touch HEAD or index. Unstaged edits outside Pi are not detected.
 */
export function watchGitDir(gitDir: string, onChange: () => void): () => void {
  try {
    const watcher = fs.watch(gitDir, (_event, filename) => {
      if (!filename || WATCHED_FILES.has(filename)) onChange()
    })
    watcher.on("error", () => {})
    return () => watcher.close()
  } catch {
    return () => {}
  }
}
