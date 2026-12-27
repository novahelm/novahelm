#!/bin/zsh
# Starts a built NovaGear.app, freezes its agent, and checks that the app restarts it. For CI: it ends any running
# NovaGear first, so don't run it on a Mac where you use NovaGear.
set -euo pipefail
APP="${1:A}"
[[ -n "${CI:-}" ]] || { echo "!! This ends any running NovaGear. Set CI=1 to run it anyway." >&2; exit 1; }
AGENT="$APP/Contents/Helpers/novagear-agent"
LOGS="$HOME/Library/Logs/NovaGear"
fail() { echo "!! $*" >&2; tail -n 40 "$LOGS/novagear.log" 2>/dev/null >&2 || true; exit 1; }
agent() { pgrep -f "^$AGENT" | head -n1 || true; }
answers() { curl -s -m 3 -o /dev/null "http://127.0.0.1:47820/"; }
wait_for() { local n; for n in {1..$1}; do "${@:2}" && return 0; sleep 1; done; return 1; }

pkill -x NovaGear || true
"$APP/Contents/MacOS/NovaGear" & MENU=$!
trap 'kill $MENU 2>/dev/null || true; pkill -KILL -f "^$AGENT" || true' EXIT
wait_for 60 answers || fail "the agent did not start"
OLD="$(agent)"
echo "==> Agent $OLD answers; freezing it"
kill -STOP "$OLD"
replaced() { local now="$(agent)"; [[ -n "$now" && "$now" != "$OLD" ]] && answers; }
wait_for 120 replaced || fail "the frozen agent was not replaced"
[[ -s "$LOGS/frozen-agent.txt" ]] || fail "the frozen agent's open files were not saved"
grep -q "open files (" "$LOGS/novagear.log" || fail "the agent did not log its open files"

echo "==> OK: replaced by $(agent), and what it had open was saved"
