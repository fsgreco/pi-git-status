#!/usr/bin/env bash
# Builds a throwaway repo for the demo recording (see demo.tape):
# a feature branch 1 commit ahead of its upstream, with staged, unstaged and untracked changes.
set -euo pipefail

DEMO=/tmp/pi-git-status-demo
REMOTE=/tmp/pi-git-status-demo-remote.git
CONFIG=/tmp/pi-git-status-demo.json

rm -rf "$DEMO" "$REMOTE"
git init -q --bare -b main "$REMOTE"
git init -q -b main "$DEMO"
cd "$DEMO"
g() { git -c user.name=demo -c user.email=demo@example.com "$@"; }

mkdir -p src
cat > src/greet.ts <<'EOF'
import fs from "node:fs"

/* Greets someone.
   Multi-line comments keep their highlighting. */
export function greet(name: string): string {
  const greeting = "Hello"
  return `${greeting}, ${name}!`
}

export const VERSION = "1.0.0"
EOF
cat > src/math.ts <<'EOF'
export function sum(values: number[]): number {
  let total = 0
  for (const v of values) total += v
  return total
}
EOF
printf '# demo\n' > README.md
g add -A
g commit -q -m "init"
git remote add origin "$REMOTE"
git push -q -u origin main
git checkout -q -b feature/greetings
git push -q -u origin feature/greetings

# 1 local commit ahead of upstream
printf '\nRun `npm start`.\n' >> README.md
g commit -q -am "docs: usage"

# Staged change (first entry in the picker)
cat > src/greet.ts <<'EOF'
import fs from "node:fs"
import path from "node:path"

/* Greets someone.
   Multi-line comments keep their highlighting. */
export function greet(name: string): string {
  const greeting = "Hi there"
  return `${greeting}, ${name}!`
}

export const VERSION = "1.1.0"
EOF
git add src/greet.ts

# Unstaged change
cat > src/math.ts <<'EOF'
export function sum(values: number[]): number {
  return values.reduce((a, b) => a + b, 0)
}
EOF

# Untracked file
printf 'export const DEBUG = false\n' > src/config.ts

# Known starting config for the extension (kept outside the repo so it is not an untracked file)
cat > "$CONFIG" <<'EOF'
{
  "placement": "belowEditor",
  "align": "left",
  "stats": true,
  "showType": true,
  "showBranch": false,
  "overlay": true,
  "enterAction": "diff",
  "reopenList": true
}
EOF
