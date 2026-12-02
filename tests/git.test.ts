import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { describe, it } from "node:test"
import { markChangedSpans, parsePatch } from "../src/diff-view.ts"
import {
  fetchChangedFiles,
  fetchFileDiff,
  fetchGitStatus,
  parseAheadBehind,
  parseBranch,
  parseChangedFiles,
  parseNumstatZ,
} from "../src/git.ts"

describe("parseNumstatZ", () => {
  it("parses plain, binary and renamed records", () => {
    const out = ["3\t1\tsrc/a.ts", "-\t-\timg.png", "2\t0\t", "old name.ts", "new name.ts", ""].join("\0")
    const map = parseNumstatZ(out)
    assert.deepEqual(map.get("src/a.ts"), { added: 3, removed: 1 })
    assert.deepEqual(map.get("img.png"), { added: 0, removed: 0 })
    assert.deepEqual(map.get("new name.ts"), { added: 2, removed: 0 })
    assert.equal(map.has("old name.ts"), false)
  })

  it("keeps tabs inside paths", () => {
    assert.deepEqual(parseNumstatZ("1\t1\ttab\there.txt\0").get("tab\there.txt"), { added: 1, removed: 1 })
  })
})

describe("parseChangedFiles", () => {
  it("splits staged/unstaged/untracked and skips the rename source record", () => {
    const status = ["MM src/a.ts", "R  new.ts", "old.ts", '?? a "quoted" file.txt', ""].join("\0")
    const staged = new Map([["src/a.ts", { added: 2, removed: 1 }]])
    const unstaged = new Map([["src/a.ts", { added: 1, removed: 0 }]])
    const files = parseChangedFiles(status, staged, unstaged)
    assert.deepEqual(
      files.map((f) => [f.category, f.code, f.path, f.added, f.removed]),
      [
        ["Staged", "M", "src/a.ts", 2, 1],
        ["Staged", "R", "new.ts", 0, 0],
        ["Unstaged", "M", "src/a.ts", 1, 0],
        ["Untracked", "?", 'a "quoted" file.txt', 0, 0],
      ],
    )
  })
})

describe("branch header", () => {
  it("parses branch names", () => {
    assert.equal(parseBranch("## main...origin/main [ahead 1]"), "main")
    assert.equal(parseBranch("## No commits yet on main"), "main")
    assert.equal(parseBranch("## HEAD (no branch)"), "detached")
    assert.equal(parseBranch("## feature/x"), "feature/x")
  })

  it("parses ahead/behind", () => {
    assert.deepEqual(parseAheadBehind("## main...origin/main [ahead 2, behind 1]"), { ahead: 2, behind: 1 })
    assert.deepEqual(parseAheadBehind("## main"), { ahead: 0, behind: 0 })
  })
})

describe("parsePatch", () => {
  const patch = [
    "diff --git a/a.ts b/a.ts",
    "--- a/a.ts",
    "+++ b/a.ts",
    "@@ -5,3 +5,3 @@ function greet",
    " keep",
    '-const g = "Hello"',
    '+const g = "Hi there"',
    " end",
  ].join("\n")

  it("tracks old/new line numbers", () => {
    const [hunk] = parsePatch(patch)
    assert.equal(hunk.context, "function greet")
    assert.deepEqual(
      hunk.lines.map((l) => [l.type, l.oldNo, l.newNo]),
      [
        [" ", 5, 5],
        ["-", 6, undefined],
        ["+", undefined, 6],
        [" ", 7, 7],
      ],
    )
  })

  it("marks only the changed span of a modified line", () => {
    const [hunk] = parsePatch(patch)
    markChangedSpans(hunk)
    assert.deepEqual(hunk.lines[1].span, [12, 16]) // ello
    assert.deepEqual(hunk.lines[2].span, [12, 19]) // i there
  })
})

describe("real repositories", () => {
  const git = (cwd: string, ...args: string[]) =>
    execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...args], { cwd, encoding: "utf8" })
  const tmpRepo = () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pi-git-status-test-"))
    git(dir, "init", "-q", "-b", "main")
    return dir
  }

  it("returns exact paths for odd filenames and renames", async () => {
    const dir = tmpRepo()
    fs.writeFileSync(path.join(dir, "old.txt"), "a\nb\n")
    git(dir, "add", "-A")
    git(dir, "commit", "-q", "-m", "init")
    git(dir, "mv", "old.txt", "new.txt")
    fs.writeFileSync(path.join(dir, 'a "quoted"\tfile.txt'), "x\n")
    fs.writeFileSync(path.join(dir, "café.txt"), "y\n")

    const files = await fetchChangedFiles(dir)
    assert.deepEqual(files.map((f) => [f.category, f.path]).sort(), [
      ["Staged", "new.txt"],
      ["Untracked", 'a "quoted"\tfile.txt'],
      ["Untracked", "café.txt"],
    ])
  })

  it("counts staged and unstaged lines before the first commit", async () => {
    const dir = tmpRepo()
    fs.writeFileSync(path.join(dir, "a.txt"), "1\n2\n")
    git(dir, "add", "a.txt")
    fs.writeFileSync(path.join(dir, "a.txt"), "1\n2\n3\n")

    const status = await fetchGitStatus(dir, true)
    assert.equal(status.added, 3)
    assert.equal(status.branch, "main")
  })

  it("ignores color.ui=always and external diff tools", async () => {
    const dir = tmpRepo()
    fs.writeFileSync(path.join(dir, "a.txt"), "1\n")
    git(dir, "add", "-A")
    git(dir, "commit", "-q", "-m", "init")
    git(dir, "config", "color.ui", "always")
    git(dir, "config", "diff.external", "false")
    fs.writeFileSync(path.join(dir, "a.txt"), "2\n")

    const [file] = await fetchChangedFiles(dir)
    const result = await fetchFileDiff(dir, file)
    assert.ok("patch" in result)
    assert.equal(result.patch.includes("\x1b"), false)
    assert.equal(parsePatch(result.patch).length, 1)
    assert.deepEqual([file.added, file.removed], [1, 1])
  })
})
