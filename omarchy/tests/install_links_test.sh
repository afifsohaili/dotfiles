#!/bin/bash

# Tests that install.sh links the Omarchy desktop config and the post-update
# hook into place.
#
# Covers: hypr/bindings.lua, hypr/input.lua, omarchy-extensions/omarchy-menu.jsonc,
# and omarchy/hooks/post-update.d. These live outside the config trees that
# install.sh linked originally, so a fresh machine silently lost them.
#
# Runs install.sh with --dry-run and a throwaway HOME, so nothing on this
# machine is touched.

set -uo pipefail

HERE="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=lib.sh
source "$HERE/lib.sh"

INSTALL="$HERE/../../install.sh"

if [[ ! -f $INSTALL ]]; then
  fail "install.sh not found at $INSTALL"
fi

tmp="$(make_fixture_dir)"
home="$tmp/home"
mkdir -p "$home"

out="$(
  HOME="$home" SHELL=/bin/bash DOTFILES_SKIP_SHELL_RC=1 \
    bash "$INSTALL" --dry-run 2>&1
)"

assert_contains "$out" "omarchy/hypr/bindings.lua" \
  "plans the hypr bindings link"
assert_contains "$out" "omarchy/hypr/input.lua" \
  "plans the hypr input link"
assert_contains "$out" "omarchy-extensions/omarchy-menu.jsonc" \
  "plans the Omarchy menu extension link"
assert_contains "$out" "hooks/post-update.d" \
  "plans the post-update hook link"
assert_contains "$out" "$home/.config/hypr/bindings.lua" \
  "links bindings.lua into ~/.config/hypr"
assert_contains "$out" "$home/.config/hypr/input.lua" \
  "links input.lua into ~/.config/hypr"
input_lua="$HERE/../../omarchy/hypr/input.lua"
assert_contains "$(cat "$input_lua")" 'kb_options = "caps:escape"' \
  "tracked input.lua maps Caps Lock to Escape"
assert_contains "$out" "$home/.config/omarchy/extensions/omarchy-menu.jsonc" \
  "links the menu extension into ~/.config/omarchy/extensions"
assert_contains "$out" "$home/.config/omarchy/hooks/post-update.d" \
  "links the hook directory into ~/.config/omarchy/hooks"
assert_contains "$out" "omarchy/shell.json" \
  "plans the shell.json link"
assert_contains "$out" "$home/.config/omarchy/shell.json" \
  "links the bar layout into ~/.config/omarchy"
assert_contains "$out" "omarchy/plugins/local.leapmotor" \
  "plans the Leapmotor plugin link"
assert_contains "$out" "omarchy/bin/omarchy-leapmotor" \
  "plans the Leapmotor CLI link"
