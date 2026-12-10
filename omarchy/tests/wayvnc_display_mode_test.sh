#!/bin/bash

# Tests for omarchy/bin/wayvnc-display-mode.
#
# Covers: first-client save+apply, extra clients ignored, last-disconnect
# restore, stale-state recovery on startup, and no-client/no-state no-op.
# hyprctl, wlr-randr and wayvncctl are replaced by fakes so nothing touches
# the session.

set -uo pipefail

HERE="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=lib.sh
source "$HERE/lib.sh"

SCRIPT="$HERE/../bin/wayvnc-display-mode"

if [[ ! -f $SCRIPT ]]; then
  fail "wayvnc-display-mode not found at $SCRIPT"
fi

tmp="$(make_fixture_dir)"
fakebin="$tmp/bin"
mkdir -p "$fakebin"

cat > "$fakebin/hyprctl" <<'FAKE'
#!/bin/bash
if [[ ${1:-} == monitors ]]; then
  cat "$FAKE_MONITOR_JSON"
  exit 0
fi
exit 1
FAKE

cat > "$fakebin/wlr-randr" <<'FAKE'
#!/bin/bash
printf '%s\n' "$*" >> "$FAKE_RANDR_LOG"
exit 0
FAKE

cat > "$fakebin/wayvncctl" <<'FAKE'
#!/bin/bash
for arg in "$@"; do
  if [[ $arg == client-list ]]; then
    jq -n --argjson n "${FAKE_CLIENTS:-0}" '[range(0; $n) | {id: (. | tostring)}]'
    exit 0
  fi
done
exit 1
FAKE

chmod +x "$fakebin/hyprctl" "$fakebin/wlr-randr" "$fakebin/wayvncctl"

run() {
  PATH="$fakebin:$PATH" \
    FAKE_MONITOR_JSON="$tmp/monitor.json" \
    FAKE_RANDR_LOG="$tmp/randr.log" \
    FAKE_CLIENTS="${FAKE_CLIENTS:-0}" \
    WAYVNC_DISPLAY_STATE="$tmp/state" \
    bash "$SCRIPT" "$@"
}

setup() {
  cat > "$tmp/monitor.json" <<'JSON'
[{"name":"DP-1","width":3840,"height":2160,"refreshRate":59.99700,"scale":1.5,"x":0,"y":0,"disabled":false,"mirrorOf":"none"}]
JSON
  rm -f "$tmp/state"
  : > "$tmp/randr.log"
}

saved_state() {
  cat > "$tmp/state" <<'JSON'
{"mode":"3840x2160@59.99700","scale":1.5,"position":"0,0"}
JSON
}

# ---------------------------------------------------------------- first client

setup
FAKE_CLIENTS=1 run --startup >/dev/null 2>&1
assert_contains "$(cat "$tmp/randr.log")" '--mode 2560x1440@59.951' \
  "first client applies the low mode"
assert_contains "$(cat "$tmp/randr.log")" '--scale 1.6' \
  "low mode uses the 1:1 scale"
assert_contains "$(cat "$tmp/randr.log")" '--output DP-1' \
  "low mode targets the active monitor"
assert_eq "3840x2160@59.99700" "$(jq -r .mode "$tmp/state")" \
  "state saves the pre-VNC mode"

# --------------------------------------------------------------- extra clients

setup
saved_state
FAKE_CLIENTS=2 run --event 2 >/dev/null 2>&1
assert_eq "" "$(cat "$tmp/randr.log")" \
  "second client does not reapply the mode"
assert_eq "3840x2160@59.99700" "$(jq -r .mode "$tmp/state")" \
  "second client keeps the original state"

# ---------------------------------------------------------- partial disconnect

setup
saved_state
FAKE_CLIENTS=1 run --event 1 >/dev/null 2>&1
assert_eq "" "$(cat "$tmp/randr.log")" \
  "partial disconnect does not revert"
assert_eq "3840x2160@59.99700" "$(jq -r .mode "$tmp/state")" \
  "partial disconnect keeps the state"

# ------------------------------------------------------------- last disconnect

setup
saved_state
FAKE_CLIENTS=0 run --event 0 >/dev/null 2>&1
assert_contains "$(cat "$tmp/randr.log")" '--mode 3840x2160@59.99700' \
  "last disconnect restores the saved mode"
assert_contains "$(cat "$tmp/randr.log")" '--scale 1.5' \
  "last disconnect restores the saved scale"
assert_eq "0" "$([[ -f $tmp/state ]] && echo 1 || echo 0)" \
  "last disconnect clears the state"

# ------------------------------------------------------------- stale recovery

setup
saved_state
FAKE_CLIENTS=0 run --startup >/dev/null 2>&1
assert_contains "$(cat "$tmp/randr.log")" '--mode 3840x2160@59.99700' \
  "startup with stale state restores the monitor"
assert_eq "0" "$([[ -f $tmp/state ]] && echo 1 || echo 0)" \
  "startup clears stale state"

# ------------------------------------------------------------------ clean noop

setup
FAKE_CLIENTS=0 run --startup >/dev/null 2>&1
assert_eq "" "$(cat "$tmp/randr.log")" \
  "startup without clients or state touches nothing"
