# pi-git-status demo. Run from the repo root:
#   vhs demo/demo.tape
# Requires PI_CODING_AGENT_DIR (if you use one) to be set in the shell that runs vhs.

Output demo/demo.gif

Require pi
Require git

Set Shell "bash"
Set FontSize 18
Set Width 1400
Set Height 820
Set Padding 20
Set TypingSpeed 60ms
Set Theme "Catppuccin Mocha"
Set WaitTimeout 20s

# Setup off camera: demo repo, known extension config, `pi` loads this checkout.
Hide
Type `bash demo/setup.sh && export PI_GIT_STATUS_CONFIG=/tmp/pi-git-status-demo.json && alias pi="command pi -e $PWD" && cd /tmp/pi-git-status-demo && clear`
Enter
Sleep 1s
Show

# 1. The status line in place (demo config pins placement to belowEditor)
Type "pi"
Enter
Wait+Screen /◉ branch/
Sleep 2s

# 2. Settings: cycle placement Below -> Top -> Footer -> Below
Type "/git-status settings"
Sleep 500ms
Enter
Enter
Wait+Screen /Git status settings/
Sleep 1s
Enter
Sleep 1s
Enter
Sleep 1s
Enter
Sleep 1s

# 3. Branch name on (row 5), type label off/on (row 4), diff stats off/on (row 3)
Down 4
Sleep 500ms
Enter
Sleep 1s
Up
Sleep 500ms
Enter
Sleep 1s
Enter
Sleep 1s
Up
Sleep 500ms
Enter
Sleep 1s
Enter
Sleep 1s
Escape
Sleep 1s

# 4. Picker -> diff of the first file -> back -> close
# (alt+g opens it too, but VHS's browser terminal sends macOS Option as a plain key)
Type "/git-status"
Sleep 500ms
Enter
Wait+Screen /changed\)/
Sleep 1500ms
Enter
Wait+Screen /@@/
Sleep 3s
Escape
Sleep 1s
Escape
Sleep 2s
