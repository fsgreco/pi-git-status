# Changelog

## 0.2.1

- Add `pi-extension` and `pi-coding-agent` keywords so the pi.dev gallery labels the card as an extension

## 0.2.0

- Share the status line with other extensions (opt-in `fsgreco:row:*` protocol over `pi.events`), e.g. pi-github-notifications on the same row

## 0.1.1

- Fix image paths in the README so they render on npmjs.com

## 0.1.0

Initial release.

- Worktree-aware git status line (`branch`/`worktree`, ahead/behind, diff stats), configurable placement and alignment
- Changed-files picker (`alt+g`, `/git-status`) with staged/unstaged/untracked groups and fuzzy filter
- Theme-aware single-file diff viewer with hunk navigation
- Copy path or run a custom command (e.g. tmux popup with your editor) on selected files
- Settings panel writing to `git-status.json`, plus `PI_GIT_STATUS_*` environment variables
- Floating overlay panels, config file > env > defaults precedence
