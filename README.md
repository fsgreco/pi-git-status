# pi-git-status

Worktree-aware Git status line for [Pi](https://pi.dev), with an interactive changed-files picker and a theme-aware diff viewer.

```
◉ worktree my-feature ↑1 ↓2 +12 -3 ?1
```

- `◉` color reflects the working tree: clean (theme success), staged (theme warning), unstaged (yellow), untracked only (muted).
- `branch` or `worktree <name>` tells you where you are. Pi's footer already shows the branch name, so it is hidden by default (`showBranch`).
- `↑N ↓M` ahead/behind the upstream (local refs only, no auto-fetch).
- `+N -M ?U` tracked line changes and untracked entries (`stats`).

Open the changed-files picker with `alt+g` or `/git-status`: files grouped as Staged, Unstaged and Untracked, a fuzzy filter, a single-file diff viewer, copy path, or launch your own command (e.g. a tmux popup with your editor).

## Install

```sh
pi install git:github.com/fsgreco/pi-git-status
```

Try it once without installing:

```sh
pi -e git:github.com/fsgreco/pi-git-status
```

No build step and no runtime dependencies: Pi loads `src/index.ts` directly.

## Commands and keys

| Entry | Action |
|---|---|
| `alt+g`, `/git-status` | Open the changed-files picker |
| `/git-status refresh` | Force-refresh the status line |
| `/git-status settings` | Open the settings panel |

**Picker**

| Key | Action |
|---|---|
| `j` / `k`, `↑` / `↓` | Move |
| `enter` | Run the Enter action (`diff` by default) |
| `ctrl+d` / `ctrl+y` / `ctrl+e` | View diff / copy path / run custom command (the ones that are not the Enter action) |
| `/` | Fuzzy filter by path or category (`stag` matches staged files). While typing, letters go to the filter |
| `esc` | Clear the filter, or close when there is none |
| `q` | Close (when not typing a filter) |

With `reopenList` on, the picker comes back after each action on the same file, keeping the filter.

**Diff viewer**

Syntax highlighting from Pi's theme, old/new line numbers, tinted added/removed rows and emphasis on the changed part of a modified line.

| Key | Action |
|---|---|
| `j` / `k` | Scroll |
| `space` / `pgdn`, `pgup` | Page |
| `n` / `p` | Next / previous hunk |
| `g` / `G` | Top / bottom |
| `y` | Copy path |
| `q` / `esc` | Back |

Untracked files up to 64 KB are shown as a new-file diff.

## Configure

Works with defaults; no config file needed. Change everything live from `/git-status settings` (`j`/`k` to move, `enter`/`space` to change). Settings are saved to `git-status.json` in Pi's agent directory (`~/.pi/agent/git-status.json` by default, respects `PI_CODING_AGENT_DIR`). See [`examples/git-status.json.example`](./examples/git-status.json.example).

| Key | Values | Default | Description |
|---|---|---|---|
| `placement` | `belowEditor`, `aboveEditor`, `footer` | `belowEditor` | Shown as Below / Top / Footer in settings. `footer` adds the status to Pi's footer line alongside other extensions |
| `align` | `left`, `right` | `left` | Edge of the line. Top and Below only; the footer line is shared, so it cannot be aligned |
| `stats` | boolean | `true` | Show `+N -M ?U` |
| `showType` | boolean | `true` | Show the `branch` / `worktree` label |
| `showBranch` | boolean | `false` | Show the branch name (`branch main`, `worktree my-wt (main)`) |
| `enterAction` | `diff`, `copy`, `command` | `diff` | What Enter does in the picker |
| `customCommand` | `null`, string, or string array | `null` | Command for `ctrl+e` (or Enter with `enterAction: command`) |
| `reopenList` | boolean | `true` | Return to the picker after each action |
| `overlay` | boolean | `true` | Picker, diff and settings float above the chat instead of replacing the editor area |

### Custom command

Runs detached in the repository directory. Placeholders: `{file}` (relative path), `{abs}` (absolute path), `{dir}` (repo dir), `{staged}` (`--cached` for staged entries, empty otherwise). In a string template, path placeholders are shell-quoted. The same values are exported as `PI_GIT_FILE`, `PI_GIT_ABS`, `PI_GIT_DIR`, `PI_GIT_STAGED`.

Example, a tmux popup with Neovim and `codediff.nvim`:

```sh
tmux display-popup -d {dir} -xC -yC -w95% -h90% -E "nvim {file} -c 'autocmd User CodeDiffClose qa' -c 'CodeDiff file HEAD'"
```

Setting a command for the first time switches `enterAction` to `command`; clearing it switches back to `diff`.

### Environment variables

Used when the key is not set in the config file (the file written by the settings panel wins):

`PI_GIT_STATUS_CONFIG` (config file path), `PI_GIT_STATUS_PLACEMENT`, `PI_GIT_STATUS_ALIGN`, `PI_GIT_STATUS_STATS`, `PI_GIT_STATUS_SHOW_TYPE`, `PI_GIT_STATUS_SHOW_BRANCH`, `PI_GIT_STATUS_ENTER_ACTION`, `PI_GIT_STATUS_COMMAND`, `PI_GIT_STATUS_REOPEN_LIST`, `PI_GIT_STATUS_OVERLAY`.

## How it works

- All Git calls are async `execFile("git", ...)` with timeouts and `--no-optional-locks`, so nothing blocks the TUI and read-only calls never rewrite the index.
- No polling. The status refreshes (debounced 750 ms, cached 2 s) after `bash`/`edit`/`write` tool calls, when the agent settles, when the picker closes, and when `HEAD` or `index` change in the git dir (staging, commits and checkouts from another terminal).
- Linked worktrees are detected with `git rev-parse --git-dir --git-common-dir --show-toplevel`.
- Outside a Git repository the status line is hidden, and `/git-status` shows a warning.
- In `pi -p` and JSON modes the extension stays silent; the picker and settings panel require the TUI.

Limitations: unstaged edits made outside Pi are picked up on the next refresh trigger, not instantly. Mouse input is not used.

## Related

- [opencode-git-status](https://github.com/fsgreco/opencode-git-status): the same workflow for OpenCode.

## License

MIT
