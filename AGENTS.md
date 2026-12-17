# AGENTS.md
<!-- markdownlint-disable MD033 MD032 MD022 MD012 -->

## Scope
A single Pi extension (TUI workflow, no LLM tools). Entry: `src/index.ts` via `package.json` `pi.extensions`. Pi loads TypeScript directly; there is no build step.

## Layout
- `src/index.ts`: lifecycle events, refresh debounce, `/git-status [refresh|settings]`, `alt+g`.
- `src/git.ts`: all git access (status, worktree detection, changed files, file diffs, clipboard, custom command, `.git` watcher). No Pi imports.
- `src/config.ts`: config file (`getAgentDir()/git-status.json`) and `PI_GIT_STATUS_*` env. Precedence: file > env > defaults.
- `src/widget.ts`: status line formatting and placement/alignment renderers; hosts segments from other extensions on the same line (shared-row protocol, `fsgreco:row:*` over `pi.events`, versioned with `ROW_PROTOCOL_VERSION`). Changing the payload means bumping the version in this repo and in pi-github-notifications.
- `src/dialogs.ts`: changed-files picker (fuzzy filter) and SettingsList panel.
- `src/diff-view.ts`: diff viewer (hunk parsing, syntax highlight, tints, changed-span emphasis).
- `src/frame.ts`: rounded box used by all panels.
- `tests/git.test.ts`: parser unit tests plus integration tests against throwaway repos (`node --test`, no deps).

## Rules
- Git calls go through `runGit` only: async `execFile`, timeout, `--no-optional-locks`, `color.ui=false`. Never `execSync`. Diff calls use `DIFF` (`--no-ext-diff --no-textconv`); path-listing calls use `-z` and the `parse*Z`/`parseChangedFiles` parsers. Without `--no-optional-locks` our own `git status` can rewrite `index` and retrigger the watcher in a loop.
- Do not spawn git outside the refresh path (debounced, 2s cache) or explicit user actions (picker, diff).
- Refresh triggers are deliberate: `tool_execution_end` for mutating tools, `agent_settled`, the `HEAD`/`index` watcher, picker close. Do not add `turn_end` or `user_bash` (fires before the command runs) or polling.
- Never leak git errors. Non-git directories hide the status line; `/git-status` warns.
- Guard `ctx.ui.custom()` with `ctx.mode === "tui"`; guard notify/status/widget with `ctx.hasUI`.
- Do not replace Pi's footer (`setFooter`). Footer placement uses `setStatus`, which cannot be aligned.
- Use theme tokens (`theme.fg`, `getBgAnsi`, `theme.colors`), not hardcoded colors (exception: the unstaged yellow).
- Code style: lookup maps over if/switch ladders, `as const` arrays as the single source of truth, flat types, no `as unknown as`.

## Adding a config key
Update together: `GitStatusConfig`, `DEFAULT_CONFIG`, `PARSERS`, `ENV_KEYS`, `resolveConfig` (config.ts); `TO_UPDATES`, `DISPLAY` and the settings item (dialogs.ts); `examples/git-status.json.example`; README config table and env list.

## Verification
- `npm run typecheck` and `npm test`.
- Live: `pi -ne -e .` from a second terminal (never type into an already running Pi session from automation: it submits a prompt). `-ne` disables configured extensions: with the package also installed, plain `pi -e .` loads it twice (Pi reports an `alt+g` conflict and the installed copy wins the shortcut). Check a normal branch, a linked worktree, a clean repo, a non-git dir, and `pi -p "say ok"` (no git noise).
- When driving Pi through tmux, `capture-pane` can show the previous frame; capture twice before concluding.

## Commits
Conventional commits, author `fsgreco@fastmail.com`, no `Assisted-by:` trailer. Keep the repo free of personal paths.
