#!/bin/bash

# Tests for hop's multi-machine fan-out.
#
# Covers: every peer in the list receives a push, this machine is skipped,
# duplicates are sent once, a failing peer makes hop exit non-zero, and pull
# takes the first peer that has the path.
#
# ssh and rsync are replaced with fakes on PATH, so no traffic leaves the box.

set -uo pipefail

HERE="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=lib.sh
source "$HERE/lib.sh"

HOP="$HERE/../../shell/shared/hop.sh"
if [[ ! -f $HOP ]]; then
  fail "hop.sh not found at $HOP"
fi

tmp="$(make_fixture_dir)"
bin="$tmp/bin"
home="$tmp/home"
mkdir -p "$bin" "$home"
self="$(hostname)"

cat >"$tmp/peers" <<EOF
# machines hop copies to
$self
g4-peer
mac-peer
mac-peer
EOF

cat >"$bin/ssh" <<'SH'
#!/bin/bash
printf 'ssh %s\n' "$*" >>"$HOP_TEST_LOG"
# Fail the host named in HOP_TEST_FAIL_HOST, when set.
for arg in "$@"; do
  if [[ -n ${HOP_TEST_FAIL_HOST:-} && $arg == *"$HOP_TEST_FAIL_HOST"* ]]; then
    exit 255
  fi
  # Pretend the path exists and is a file, so pull stops at this peer.
  if [[ $arg == *"test -e"* ]]; then
    echo f
  fi
done
exit 0
SH

cat >"$bin/rsync" <<'SH'
#!/bin/bash
printf 'rsync %s\n' "$*" >>"$HOP_TEST_LOG"
for arg in "$@"; do
  if [[ -n ${HOP_TEST_FAIL_HOST:-} && $arg == *"$HOP_TEST_FAIL_HOST"* ]]; then
    exit 23
  fi
done
exit 0
SH

chmod +x "$bin/ssh" "$bin/rsync"

run_hop() {
  PATH="$bin:$PATH" HOME="$home" HOP_TEST_LOG="$tmp/log" \
    HOP_PEERS_FILE="$tmp/peers" HOP_TEST_FAIL_HOST="${HOP_TEST_FAIL_HOST:-}" \
    bash -c "source \"$HOP\"; hop $*"
}

: >"$tmp/log"
src="$tmp/payload.txt"
printf 'x\n' >"$src"

run_hop push "$src" >/dev/null 2>&1
status=$?
log="$(cat "$tmp/log")"

assert_status 0 "$status" "push succeeds when every peer answers"
assert_contains "$log" "g4-peer:" "pushes to g4-peer"
assert_contains "$log" "mac-peer:" "pushes to mac-peer"
assert_not_contains "$log" "$self:" "skips this machine"
assert_eq 2 "$(printf '%s\n' "$log" | grep -c '^rsync')" \
  "sends once per peer despite the duplicate line"

: >"$tmp/log"
HOP_TEST_FAIL_HOST=mac-peer run_hop push "$src" >/dev/null 2>&1
status=$?
assert_status 1 "$status" "push exits non-zero when a peer fails"
assert_contains "$(cat "$tmp/log")" "g4-peer:" "the reachable peer still gets the file"

: >"$tmp/log"
run_hop pull "$src" "$tmp/out.txt" >/dev/null 2>&1
status=$?
log="$(cat "$tmp/log")"
assert_status 0 "$status" "pull succeeds"
assert_contains "$log" "g4-peer:" "pull asks the first listed peer"
assert_not_contains "$log" "mac-peer:" "pull stops at the first peer that has the path"
