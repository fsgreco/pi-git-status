# pi-git-status
<!-- markdownlint-disable MD033 MD032 MD022 MD012 MD040 -->

Worktree-aware Git status line for [Pi](https://pi.dev), with an interactive changed-files picker and a theme-aware diff viewer.

<p align="center">
  <img src="./assets/statusline.png" alt="Status line: branch master, 2 ahead, 1 behind, +36 -12, 3 untracked" width="520" />
</p>

- `◉` color reflects the working tree: clean (theme success), staged (theme warning), unstaged (yellow), untracked only (muted).
- `branch` or `worktree <name>` tells you where you are. Pi's footer already shows the branch name, so it is hidden by default (`showBranch`).
- `↑N ↓M` ahead/behind the upstream (local refs only, no auto-fetch).
- `+N -M ?U` tracked line changes and untracked entries (`stats`).

Open the changed-files picker with `alt+g` or `/git-status`: files grouped as Staged, Unstaged and Untracked, a fuzzy filter, a single-file diff viewer, copy path, or launch your own command (e.g. a tmux popup with your editor).

<p align="center">
  <img src="./demo/demo.gif" alt="pi-git-status demo: status line, settings, picker and diff viewer" />
</p>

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

<p align="center">
  <img src="./assets/picker.png" alt="Changed-files picker" width="560" />
</p>

**Diff viewer**

Syntax highlighting from Pi's theme, old/new line numbers, tinted added/removed rows and emphasis on the changed part of a modified line. Keys are shown at the bottom of the viewer (`j`/`k` scroll, `n`/`p` hunks, `q` back). Untracked files up to 64 KB are shown as a new-file diff.

<p align="center">
  <img src="./assets/diff.png" alt="Diff viewer" width="640" />
</p>

## Configure

Works with defaults; no config file needed. Change everything live from `/git-status settings` (`j`/`k` to move, `enter`/`space` to change). Settings are saved to `git-status.json` in Pi's agent directory (`~/.pi/agent/git-status.json` by default, respects `PI_CODING_AGENT_DIR`). See [`examples/git-status.json.example`](./examples/git-status.json.example).

<p align="center">
  <img src="./assets/settings.png" alt="Settings panel" width="480" />
</p>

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

- Async, non-blocking Git calls; no polling. The status refreshes after the agent edits files or runs commands, when it finishes, and when you stage, commit or check out from another terminal.
- Hidden outside a Git repository; silent in `pi -p` and JSON modes.
- Unstaged edits made outside Pi show up on the next refresh, not instantly.

## Related

- [opencode-git-status](https://github.com/fsgreco/opencode-git-status): the same workflow for OpenCode.

## License

MIT
