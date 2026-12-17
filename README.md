# pi-git-status
<!-- markdownlint-disable MD033 MD032 MD022 MD012 MD040 -->

Worktree-aware Git status line for [Pi](https://pi.dev), with an interactive changed-files picker and a theme-aware diff viewer.

<p align="center">
  <img src="https://raw.githubusercontent.com/fsgreco/pi-git-status/main/assets/statusline.png" alt="Status line: branch master, 2 ahead, 1 behind, +36 -12, 3 untracked" width="520" />
</p>

- `◉` color reflects the working tree and follows your theme:
	Clean (theme success), staged (theme warning), unstaged (yellow), untracked only (muted).
- `branch` or `worktree <name>` tells you where you are.
	Shown by default; turn it off with `showBranch` if it duplicates Pi's footer.
- `↑N ↓M` ahead/behind the upstream (local refs only, no auto-fetch).
- `+N -M ?U` tracked line changes and untracked entries.

Open the changed-files picker with `alt+g` or `/git-status`: files grouped as Staged, Unstaged and Untracked, a fuzzy filter, a single-file diff viewer, copy path, or launch your own command (e.g. a tmux popup with your editor).

<p align="center">
  <img src="https://raw.githubusercontent.com/fsgreco/pi-git-status/main/demo/demo.gif" alt="pi-git-status demo: status line, settings, picker and diff viewer" />
</p>

## Install

```sh
pi install npm:pi-git-status
```

Or from the git repository:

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
  <img src="https://raw.githubusercontent.com/fsgreco/pi-git-status/main/assets/picker.png" alt="Changed-files picker" width="560" />
</p>

**Diff viewer**

Syntax highlighting from Pi's theme. You can navigate through the diffs (`j`/`k` scroll, `n`/`p` hunks, `q` back). Untracked files up to 64 KB are shown as a new-file diff.

<p align="center">
  <img src="https://raw.githubusercontent.com/fsgreco/pi-git-status/main/assets/diff.png" alt="Diff viewer" width="640" />
</p>

## Configure (optional)

Works with defaults; no config file needed.  
Change everything live from `/git-status settings` (arrows or `j`/`k` to move, `enter`/`space` to change).  

<p align="center">
  <img src="https://raw.githubusercontent.com/fsgreco/pi-git-status/main/assets/settings.png" alt="Settings panel" width="480" />
</p>

Settings are saved to `git-status.json` in Pi's agent directory (`~/.pi/agent/git-status.json` by default, respects `PI_CODING_AGENT_DIR`).  
See [`examples/git-status.json.example`](./examples/git-status.json.example).


| Setting | Key | Values | Default | Notes |
|---|---|---|---|---|
| Placement | `placement` | `belowEditor` (Below), `aboveEditor` (Top), `footer` (Footer) | `aboveEditor` | Footer shares Pi's footer line with other extensions |
| Alignment | `align` | `left`, `right` | `left` | Top and Below only; grayed out with Footer |
| Diff stats | `stats` | boolean | `true` | Show `+N -M ?U` |
| Type label | `showType` | boolean | `true` | Show `branch` / `worktree` |
| Branch name | `showBranch` | boolean | `true` | `branch main`, `worktree my-wt (main)` |
| Reopen list | `reopenList` | boolean | `true` | Return to the picker after each action |
| Floating overlay | `overlay` | boolean | `true` | Picker, diff and settings float above the chat |
| Enter action | `enterAction` | `diff`, `copy`, `command` | `diff` | What Enter does in the picker |
| Custom command | `customCommand` | `null`, string, or string array | `null` | Runs on `ctrl+e`, or on Enter with `command`; see below |

### Custom command (optional)

This command runs detached in the repository directory.  
Placeholders: `{file}` (relative path), `{abs}` (absolute path), `{dir}` (repo dir), `{staged}` (`--cached` for staged entries, empty otherwise). In a string template, path placeholders are shell-quoted. The same values are exported as `PI_GIT_FILE`, `PI_GIT_ABS`, `PI_GIT_DIR`, `PI_GIT_STAGED`.

Example, a tmux popup with Neovim and `codediff.nvim`:

```sh
tmux display-popup -d {dir} -xC -yC -w95% -h90% -E "nvim {file} -c 'autocmd User CodeDiffClose qa' -c 'CodeDiff file HEAD'"
```

Setting a command for the first time switches `enterAction` to `command`; clearing it switches back to `diff`.

### Environment variables

Used when the key is not set in the config file (the file written by the settings panel wins):

- `PI_GIT_STATUS_CONFIG`: config file path
- `PI_GIT_STATUS_PLACEMENT`
- `PI_GIT_STATUS_ALIGN`
- `PI_GIT_STATUS_STATS`
- `PI_GIT_STATUS_SHOW_TYPE`
- `PI_GIT_STATUS_SHOW_BRANCH`
- `PI_GIT_STATUS_REOPEN_LIST`
- `PI_GIT_STATUS_OVERLAY`
- `PI_GIT_STATUS_ENTER_ACTION`
- `PI_GIT_STATUS_COMMAND`

## How it works

- Async, non-blocking Git calls; no polling.  
	The status refreshes after the agent edits files or runs commands, when it finishes, and when you stage, commit or check out from another terminal.
- Hidden outside a Git repository; silent in `pi -p` and JSON modes.
- Since it has no polling unstaged edits made outside Pi show up on the next refresh, not instantly.
- Other extensions can share the status line instead of adding their own row (e.g. [pi-github-notifications](https://github.com/fsgreco/pi-github-notifications) on the same row, any side). It is opt-in over `pi.events` (`fsgreco:row:*`, see `src/widget.ts`); without such an extension nothing changes.

## Development

```sh
npm install          # dev types only
npm run typecheck
npm test
pi -ne -e .          # run Pi with only this checkout loaded
```

`-ne` (`--no-extensions`) matters when pi-git-status is also installed: plain `pi -e .` loads both copies, and the installed one wins `alt+g`. It also turns off your other extensions for that run.

## Related

- [opencode-git-status](https://github.com/fsgreco/opencode-git-status): the same workflow for OpenCode.

## License

MIT
