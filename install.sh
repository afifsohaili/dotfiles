#!/usr/bin/env bash
# Dotfiles installer: links this repo into $HOME and wires the login shell's rc.
# Re-runnable. Use --dry-run to preview every action without touching anything.
set -euo pipefail

DOTFILES="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

DRY_RUN=0
for arg in "$@"; do
  case "$arg" in
    --dry-run) DRY_RUN=1 ;;
    -h|--help)
      printf 'Usage: %s [--dry-run]\n' "${BASH_SOURCE[0]}"
      exit 0
      ;;
    *)
      printf 'error: unknown argument: %s\n' "$arg" >&2
      exit 2
      ;;
  esac
done

HERDR_INSTALL_URL="https://herdr.dev/install.sh"
OPENCODE_DOWNLOAD_URL="https://opencode.ai/v2"
SECRETS_PATH="shell/shared/secrets.sh"
# The managed service owns this port on both platforms. A running instance that
# reports anything else means provisioning drifted, not that the config is wrong.
OPENCODE_SERVICE_PORT=15001
OPENCODE_SERVICE_HOSTNAME=0.0.0.0
# ntfy runs in one place. The broker host sets DOTFILES_NTFY_SERVER=1 in
# shell/shared/opencode.env (or the environment) so the installer exposes
# :15002; every other host removes a stale mapping and only publishes.
OPENCODE_ENV="$DOTFILES/shell/shared/opencode.env"
NTFY_SERVER="${DOTFILES_NTFY_SERVER:-}"
if [ -z "$NTFY_SERVER" ] && [ -r "$OPENCODE_ENV" ]; then
  NTFY_SERVER="$(sed -n 's/^DOTFILES_NTFY_SERVER=//p' "$OPENCODE_ENV" | tail -1)"
fi
NTFY_SERVER="${NTFY_SERVER:-0}"

# Which rc file gets the shim. The login shell decides; overridable for testing
# with DOTFILES_SHELL_RC=~/.some-rc or DOTFILES_SKIP_SHELL_RC=1.
LOGIN_SHELL="$(basename "${SHELL:-/bin/bash}")"
case "$LOGIN_SHELL" in
  zsh) INIT_FILE="init.zsh"; DEFAULT_RC="$HOME/.zshrc" ;;
  *)   INIT_FILE="init.bash"; DEFAULT_RC="$HOME/.bashrc" ;;
esac
SHELL_RC="${DOTFILES_SHELL_RC:-$DEFAULT_RC}"
SHIM_LINE="source \"\$HOME/Projects/dotfiles/$INIT_FILE\""

say() { printf '%s\n' "$*"; }

run() {
  if [ "$DRY_RUN" -eq 1 ]; then
    printf '[dry-run]'
  else
    printf '+'
  fi
  printf ' %q' "$@"
  printf '\n'
  if [ "$DRY_RUN" -ne 1 ]; then
    "$@"
  fi
}

append_lines() {
  local file="$1"
  shift
  if [ "$DRY_RUN" -eq 1 ]; then
    printf '[dry-run] append to %s:\n' "$file"
  else
    printf '\n' >> "$file"
    printf '%s\n' "$@" >> "$file"
    printf 'append to %s:\n' "$file"
  fi
  printf '  %s\n' "$@"
}

say "dotfiles: $DOTFILES"
if [ "$DRY_RUN" -eq 1 ]; then
  say "dry-run: no changes will be made"
fi

# 1. ~/.config symlinks for repo-owned config trees. The repo stores these under
#    `config/<name>` (no leading dot); only the symlink target lives at
#    `~/.config/<name>`.
if [ ! -d "$HOME/.config" ]; then
  run mkdir -p "$HOME/.config"
fi

for name in opencode herdr nvim; do
  src="$DOTFILES/config/$name"
  dest="$HOME/.config/$name"

  if [ -L "$dest" ] && [ "$(readlink "$dest")" = "$src" ]; then
    say "already linked: $dest -> $src"
    continue
  fi

  # A pre-existing symlink (possibly from a different path, possibly with a
  # trailing slash) is fine to relink, but back it up like a real file so the
  # old target can be restored. Only the exact match above is left alone.
  if [ ! -e "$src" ]; then
    say "warn: $src does not exist yet; the link will dangle until that repo slice lands" >&2
  fi

  if [ -e "$dest" ] || [ -L "$dest" ]; then
    backup="$dest.pre-dotfiles-$(date +%Y%m%d-%H%M%S)"
    run mv "$dest" "$backup"
  fi

  run ln -s "$src" "$dest"
done

# 1b. ~/.agents links. This directory is the shared global skill store for many
#     agents (~10 via `npx skills`), and it is NOT under ~/.config. The repo
#     `agents/` slice is canonical; symlink the paths `npx skills` manages (the
#     `skills` tree and its lock) back into it, plus `marketing-skills`, the
#     submodule the `marketing` router skill reads playbooks from. Anything else
#     in ~/.agents stays untracked.
if [ ! -d "$HOME/.agents" ]; then
  run mkdir -p "$HOME/.agents"
fi

for rel in "skills" ".skill-lock.json" "marketing-skills"; do
  src="$DOTFILES/agents/$rel"
  dest="$HOME/.agents/$rel"

  if [ ! -e "$src" ]; then
    say "warn: $src does not exist; skipping $dest" >&2
    continue
  fi

  if [ -L "$dest" ] && [ "$(readlink "$dest")" = "$src" ]; then
    say "already linked: $dest -> $src"
    continue
  fi

  if [ -e "$dest" ] || [ -L "$dest" ]; then
    backup="$dest.pre-dotfiles-$(date +%Y%m%d-%H%M%S)"
    run mv "$dest" "$backup"
  fi

  run ln -s "$src" "$dest"
done

# 1b-ter. Other agents (Claude and peers) read the global contract from
#     ~/.agents/AGENTS.md. The repo copy under config/opencode is canonical;
#     link it here so a second copy cannot silently drift.
src="$DOTFILES/config/opencode/AGENTS.md"
dest="$HOME/.agents/AGENTS.md"

if [ -L "$dest" ] && [ "$(readlink "$dest")" = "$src" ]; then
  say "already linked: $dest -> $src"
else
  if [ -e "$dest" ] || [ -L "$dest" ]; then
    backup="$dest.pre-dotfiles-$(date +%Y%m%d-%H%M%S)"
    run mv "$dest" "$backup"
  fi

  run ln -s "$src" "$dest"
fi

# 1b-bis. `npx skills` reads its lock from $XDG_STATE_HOME/skills when that
#     variable is set, and from ~/.agents otherwise. Link the XDG path too so
#     both spellings resolve to the repo copy; macOS leaves XDG_STATE_HOME
#     unset and keeps using ~/.agents.
if [ -n "${XDG_STATE_HOME:-}" ]; then
  src="$DOTFILES/agents/.skill-lock.json"
  dest="$XDG_STATE_HOME/skills/.skill-lock.json"

  if [ -L "$dest" ] && [ "$(readlink "$dest")" = "$src" ]; then
    say "already linked: $dest -> $src"
  else
    run mkdir -p "$(dirname "$dest")"
    if [ -e "$dest" ] || [ -L "$dest" ]; then
      backup="$dest.pre-dotfiles-$(date +%Y%m%d-%H%M%S)"
      run mv "$dest" "$backup"
    fi
    run ln -s "$src" "$dest"
  fi
fi

# 1c. OpenCode plugin dependencies. `config/opencode/package.json` declares the
#     packages the local plugins import at runtime (@opencode/plugin,
#     @opencode-ai/plugin, opencode-tasks). `node_modules` is gitignored, so a
#     fresh clone or a config-tree move leaves those imports unresolved and
#     `opencode-tasks-v2.ts` fails to load with "Cannot find package
#     '@opencode/plugin'". bun installs them here. Skipped once node_modules is
#     newer than package.json.
opencode_dir="$DOTFILES/config/opencode"
if [ -f "$opencode_dir/package.json" ]; then
  if [ -d "$opencode_dir/node_modules" ] &&
     [ "$opencode_dir/node_modules" -nt "$opencode_dir/package.json" ]; then
    say "opencode plugins: node_modules up to date"
  elif ! command -v bun >/dev/null 2>&1; then
    say "warn: bun not found; run 'cd \"$opencode_dir\" && bun install' so the opencode plugins load" >&2
  elif [ "$DRY_RUN" -eq 1 ]; then
    printf '[dry-run] cd %q && bun install\n' "$opencode_dir"
  else
    if ( cd "$opencode_dir" && bun install ); then
      say "opencode plugins: installed dependencies in $opencode_dir"
    else
      say "warn: bun install failed in $opencode_dir; opencode plugins will not load" >&2
    fi
  fi
fi

# 1d. Git config. Git resolves a relative `include.path` against the directory of
#     the config file it opened, not the symlink target. The tracked `git/gitconfig`
#     includes `.gitconfig.user` relatively, so it must open from $HOME for that to
#     resolve: link ~/.gitconfig -> git/gitconfig. The machine-local identity then
#     lives at ~/.gitconfig.user as a real file, never in the repo. Without it git
#     falls back to an auto-detected name <user@host>, which is exactly the commit
#     warning "Your name and email address were configured automatically".
git_config_src="$DOTFILES/git/gitconfig"
git_config_dest="$HOME/.gitconfig"
if [ -L "$git_config_dest" ] && [ "$(readlink "$git_config_dest")" = "$git_config_src" ]; then
  say "already linked: $git_config_dest -> $git_config_src"
else
  if [ -e "$git_config_dest" ] || [ -L "$git_config_dest" ]; then
    backup="$git_config_dest.pre-dotfiles-$(date +%Y%m%d-%H%M%S)"
    run mv "$git_config_dest" "$backup"
  fi
  run ln -s "$git_config_src" "$git_config_dest"
fi

# Machine-local Git identity, prompted once. A rerun is a no-op while the file
# exists. Non-interactive runs fall back to GIT_USER_NAME/GIT_USER_EMAIL, then
# warn and skip rather than hang on a prompt.
git_identity="$HOME/.gitconfig.user"
write_git_identity() {
  if [ "$DRY_RUN" -eq 1 ]; then
    printf '[dry-run] write %s:\n  [user]\n  \tname = %s\n  \temail = %s\n' "$git_identity" "$1" "$2"
    return
  fi
  printf '[user]\n\tname = %s\n\temail = %s\n' "$1" "$2" > "$git_identity"
  chmod 600 "$git_identity"
  say "git identity: wrote $git_identity"
}

if [ -e "$git_identity" ]; then
  say "git identity: $git_identity present"
elif [ -n "${GIT_USER_NAME:-}" ] && [ -n "${GIT_USER_EMAIL:-}" ]; then
  write_git_identity "$GIT_USER_NAME" "$GIT_USER_EMAIL"
elif [ "$DRY_RUN" -eq 1 ]; then
  printf '[dry-run] prompt for Git name/email and write %s\n' "$git_identity"
elif [ -t 0 ]; then
  printf 'Git author name: '
  read -r git_name || git_name=""
  printf 'Git author email: '
  read -r git_email || git_email=""
  if [ -n "$git_name" ] && [ -n "$git_email" ]; then
    write_git_identity "$git_name" "$git_email"
  else
    say "warn: empty name or email; skipped $git_identity" >&2
  fi
else
  say "warn: no TTY and GIT_USER_NAME/GIT_USER_EMAIL unset; skipped $git_identity" >&2
fi

# 2. Machine glue. `bin/` scripts are cross-platform (Linux + macOS) and land
#    in ~/.local/bin. The Omarchy-only glue: omarchy/bin -> ~/.local/bin and
#    the systemd units -> ~/.config/systemd/user. Also restores links that
#    `omarchy reinstall configs` may have moved aside.
#
#    Sets LINK_FILES_CHANGED=1 when it creates or relinks anything. Only the
#    systemd unit directory can require a daemon-reload/restart; callers must
#    capture that after linking `systemd`, not after bin/config links.
LINK_FILES_CHANGED=0
# Link one path into place, moving anything already there aside. Kept separate
# from link_files because Omarchy's config is a handful of single files in
# directories that also hold machine-owned files, so the whole directory cannot
# be linked.
link_path() {
  local src="$1" dest="$2" destdir backup
  if [ ! -e "$src" ]; then
    say "warn: $src does not exist; skipped $dest" >&2
    return 0
  fi
  destdir="$(dirname "$dest")"
  if [ ! -d "$destdir" ]; then
    run mkdir -p "$destdir"
  fi

  if [ -L "$dest" ] && [ "$(readlink "$dest")" = "$src" ]; then
    say "already linked: $dest -> $src"
    return 0
  fi

  if [ -e "$dest" ] || [ -L "$dest" ]; then
    backup="$dest.pre-dotfiles-$(date +%Y%m%d-%H%M%S)"
    run mv "$dest" "$backup"
  fi

  run ln -s "$src" "$dest"
  LINK_FILES_CHANGED=1
}

link_files() {
  local srcdir="$1" destdir="$2" src
  [ -d "$srcdir" ] || return 0
  for src in "$srcdir"/*; do
    [ -e "$src" ] || continue
    link_path "$src" "$destdir/$(basename "$src")"
  done
}

link_files "$DOTFILES/bin" "$HOME/.local/bin"

# bin/oc-pair is gone; native `opencode pair` replaces it. Drop the stale
# symlink so the old command cannot talk to a server that no longer answers.
if [ -L "$HOME/.local/bin/oc-pair" ]; then
  run rm -f "$HOME/.local/bin/oc-pair"
fi

# 2b. Shared opencode service. Port 15001 belongs to the managed background
#     service, not to an explicit `opencode serve`. Its settings live in
#     ~/.config/opencode/service.json and are machine state, so provision them
#     here. `service set` stops the service on every write: only write when the
#     value differs, or an unchanged rerun would kill running sessions.
OPENCODE_BIN="${OPENCODE_BIN:-}"
if [ -z "$OPENCODE_BIN" ]; then
  for candidate in "$HOME/.opencode/bin/opencode" "$(command -v opencode 2>/dev/null || true)" /usr/bin/opencode "$HOME/.local/bin/opencode"; do
    [ -n "$candidate" ] && [ -x "$candidate" ] || continue
    # v1 has no `service` command; the probe is the cheapest version gate.
    if "$candidate" service get port >/dev/null 2>&1; then
      OPENCODE_BIN="$candidate"
      break
    fi
  done
fi

OPENCODE_SERVICE_CHANGED=0
if [ -n "$OPENCODE_BIN" ]; then
  pending=()
  for setting in "port $OPENCODE_SERVICE_PORT" "hostname $OPENCODE_SERVICE_HOSTNAME"; do
    key="${setting%% *}"
    value="${setting#* }"
    current="$("$OPENCODE_BIN" service get "$key" 2>/dev/null || true)"
    if [ "$current" = "$value" ]; then
      say "opencode: service $key already $value"
    else
      pending+=("$key $value")
    fi
  done
  if [ "$("$OPENCODE_BIN" service get disabled 2>/dev/null || true)" = "true" ]; then
    pending+=("disabled")
  fi
  if [ "${#pending[@]}" -gt 0 ]; then
    # Stop before writing. Each `service set` restarts the service, and a client
    # can win that race and bind a half-written config: on 2026-10-24 the port
    # landed, the hostname did not, and the server stayed on 127.0.0.1.
    run "$OPENCODE_BIN" service stop
    for setting in "${pending[@]}"; do
      if [ "$setting" = "disabled" ]; then
        run "$OPENCODE_BIN" service unset disabled
      else
        run "$OPENCODE_BIN" service set "${setting%% *}" "${setting#* }"
      fi
    done
    OPENCODE_SERVICE_CHANGED=1
  fi
else
  say "opencode: v2 not found; after installing it run:"
  say "  opencode service set port $OPENCODE_SERVICE_PORT"
  say "  opencode service set hostname $OPENCODE_SERVICE_HOSTNAME"
fi

# Config can be correct while the process is not: a unit restarted without
# daemon-reload keeps its old argv, and an old explicit `serve --port 15001`
# keeps the port. Compare what is running against what was provisioned.
OPENCODE_SERVICE_DRIFT=0
OPENCODE_SERVICE_URL=""
if [ -n "$OPENCODE_BIN" ]; then
  OPENCODE_SERVICE_URL="$("$OPENCODE_BIN" service status 2>/dev/null | head -1 | sed 's:/*$::')"
  # Compare the host too, not just the port: a service bound to 127.0.0.1 still
  # reports :15001, and tailnet clients cannot reach it.
  case "$OPENCODE_SERVICE_URL" in
    *"://$OPENCODE_SERVICE_HOSTNAME:$OPENCODE_SERVICE_PORT") ;;
    *) OPENCODE_SERVICE_DRIFT=1 ;;
  esac
fi

# macOS has no unit to reload; restart the managed service when it is not on the
# provisioned address. If a foreign listener still holds the port, say so rather
# than killing a process that may host live sessions.
if [ "$(uname -s)" = "Darwin" ] && [ -n "$OPENCODE_BIN" ] && [ "$OPENCODE_SERVICE_DRIFT" -eq 1 ]; then
  say "opencode: service is ${OPENCODE_SERVICE_URL:-not running}, expected $OPENCODE_SERVICE_HOSTNAME:$OPENCODE_SERVICE_PORT; restarting"
  run "$OPENCODE_BIN" service stop
  run "$OPENCODE_BIN" service start
  if [ "$DRY_RUN" -ne 1 ]; then
    sleep 1
    restarted_url="$("$OPENCODE_BIN" service status 2>/dev/null | head -1 | sed 's:/*$::')"
    case "$restarted_url" in
      *":$OPENCODE_SERVICE_PORT") say "opencode: service on $restarted_url" ;;
      *)
        if lsof -nP -iTCP:"$OPENCODE_SERVICE_PORT" -sTCP:LISTEN >/dev/null 2>&1; then
          say "warn: :$OPENCODE_SERVICE_PORT is held by another process; the managed service stayed on ${restarted_url:-an unknown port}"
          say "  stop the old explicit serve once: pkill -f 'serve --port $OPENCODE_SERVICE_PORT'"
        fi
        ;;
    esac
  fi
fi

if [ "$(uname -s)" = "Linux" ]; then
  link_files "$DOTFILES/omarchy/bin" "$HOME/.local/bin"
  # Capture only unit changes: bin/config links do not need the service bounced.
  LINK_FILES_CHANGED=0
  link_files "$DOTFILES/omarchy/systemd" "$HOME/.config/systemd/user"
  SYSTEMD_UNITS_CHANGED=$LINK_FILES_CHANGED
  # Omarchy rewrites these two with `mv`, which replaces a symlink with a plain
  # file. Re-linking is what keeps the repo in charge; the post-update hook
  # repeats it after every `omarchy update`.
  link_files "$DOTFILES/omarchy/hooks/post-update.d" "$HOME/.config/omarchy/hooks/post-update.d"
  link_path "$DOTFILES/omarchy/hypr/bindings.lua" "$HOME/.config/hypr/bindings.lua"
  link_path "$DOTFILES/omarchy/hypr/input.lua" "$HOME/.config/hypr/input.lua"
  link_path "$DOTFILES/omarchy/omarchy-extensions/omarchy-menu.jsonc" "$HOME/.config/omarchy/extensions/omarchy-menu.jsonc"
  # The bar layout is part of the setup: it is what enables the linked local
  # widgets (Caffeinate, Leapmotor) and keeps the same bar on every machine.
  link_path "$DOTFILES/omarchy/shell.json" "$HOME/.config/omarchy/shell.json"

  # Idempotent rerun: act only when a link, a setting, or the running port
  # changed. A restart kills running TUI sessions, so never do it for nothing.
  # Every restart is preceded by daemon-reload: systemd serves a cached copy of
  # the unit until then, so a restart alone can relaunch the old argv.
  if [ "$SYSTEMD_UNITS_CHANGED" -eq 1 ] || [ "$OPENCODE_SERVICE_CHANGED" -eq 1 ] || [ "$OPENCODE_SERVICE_DRIFT" -eq 1 ]; then
    if [ "$OPENCODE_SERVICE_DRIFT" -eq 1 ]; then
      say "opencode: service is ${OPENCODE_SERVICE_URL:-not running}, expected $OPENCODE_SERVICE_HOSTNAME:$OPENCODE_SERVICE_PORT; restarting"
      # The unit delegates to any registered service and exits 0, so a
      # client-started instance would keep the port and the unit would stay dead.
      run "$OPENCODE_BIN" service stop
    fi
    run systemctl --user daemon-reload 2>/dev/null || \
      say "warn: systemctl --user unavailable; skipped daemon-reload"

    opencode_unit="$HOME/.config/systemd/user/opencode-server.service"
    if [ -e "$opencode_unit" ] && [ -n "$OPENCODE_BIN" ]; then
      # Always-on is the Linux contract; enable so boot starts it even before a
      # local client runs.
      run systemctl --user enable opencode-server.service 2>/dev/null || \
        say "warn: could not enable opencode-server.service"
      run systemctl --user restart opencode-server.service 2>/dev/null || \
        say "warn: could not restart opencode-server.service"
    fi
  else
    say "opencode service on $OPENCODE_SERVICE_HOSTNAME:$OPENCODE_SERVICE_PORT: no reload, no restart"
  fi

  # pnpm global-install policy. pnpm v11 resolves bare imports from a hoisted
  # node_modules only; @pen.dev/cli imports css-tree without declaring it, so the
  # default isolated layout breaks `pen`. This file is read whenever a global
  # command runs from $PNPM_HOME. minimumReleaseAge is deliberately left alone:
  # the CLI needs its newest release, so upgrade it with
  # `pnpm add -g @pen.dev/cli@latest --config.minimumReleaseAge=0`.
  PNPM_HOME="${PNPM_HOME:-${XDG_DATA_HOME:-$HOME/.local/share}/pnpm}"
  pnpm_global_dir="$PNPM_HOME/global/v11"
  pnpm_workspace="$pnpm_global_dir/pnpm-workspace.yaml"
  if [ -d "$pnpm_global_dir" ] && [ ! -e "$pnpm_workspace" ]; then
    if [ "$DRY_RUN" -eq 1 ]; then
      printf '[dry-run] write %s: nodeLinker: hoisted\n' "$pnpm_workspace"
    else
      printf 'nodeLinker: hoisted\n' > "$pnpm_workspace"
      say "wrote $pnpm_workspace"
    fi
  fi

  # Timers shipped with the repo are opt-in units, not services: enable the
  # ones we know about so the data they refresh stays current on a fresh box.
  for timer in omarchy-agent-usage-ollama.timer; do
    unit="$HOME/.config/systemd/user/$timer"
    [ -e "$unit" ] || continue
    run systemctl --user enable "$timer" 2>/dev/null || true
  done

  # Shell plugins (e.g. local.caffeinate) are directories, not single files.
  # Symlink each plugin dir into the Omarchy plugin path, then rescan so the
  # shell picks them up without a restart. A bar widget is enabled by its id
  # appearing in shell.json's bar layout (linked above), so the rescan both
  # discovers and enables it; no `omarchy plugin enable` call is needed.
  if [ -d "$DOTFILES/omarchy/plugins" ]; then
    plugins_dest="$HOME/.config/omarchy/plugins"
    plugins_linked=0
    if [ "$DRY_RUN" -eq 1 ]; then
      printf '[dry-run] mkdir -p %q\n' "$plugins_dest"
    else
      mkdir -p "$plugins_dest"
    fi
    for src in "$DOTFILES/omarchy/plugins"/*/; do
      [ -d "$src" ] || continue
      src="${src%/}"
      name="$(basename "$src")"
      dest="$plugins_dest/$name"

      if [ -L "$dest" ] && [ "$(readlink "$dest")" = "$src" ]; then
        say "already linked: $dest -> $src"
        continue
      fi

      if [ -e "$dest" ] || [ -L "$dest" ]; then
        backup="$dest.pre-dotfiles-$(date +%Y%m%d-%H%M%S)"
        run mv "$dest" "$backup"
      fi

      run ln -s "$src" "$dest"
      plugins_linked=1
    done
    if [ "$plugins_linked" -eq 1 ] && [ "$DRY_RUN" -ne 1 ]; then
      # A new/changed plugin dir is picked up without a restart; enable it on
      # first install so the widget lands in the bar.
      run omarchy-shell shell rescanPlugins >/dev/null 2>&1 || true
    fi
  fi
else
  say "machine glue: Omarchy-only parts skipped (not Linux)"
fi

# Expose the shared server to the tailnet. Both platforms bind it to 0.0.0.0
# (Linux systemd unit, macOS managed service), so the tailnet reaches
# http://<magicdns>:15001 directly. A serve mapping for 15001 would contend
# with that bind for the node's port, so any stale mapping from older installs
# is removed (idempotent). HTTPS certs are only issued on 443/8443/10000, so
# use plain HTTP on 15001; the tailnet transport is already WireGuard-encrypted.
# The ntfy broker runs on one host. `DOTFILES_NTFY_SERVER=1` exposes it on
# 15002; any other host drops a stale mapping, so a retired server stops
# advertising itself on the tailnet. Publishers reach the broker by MagicDNS
# name from shell/shared/opencode.env, not through their own serve mapping.
# macOS often has only the Tailscale app's bundled CLI, not `tailscale` on PATH.
TAILSCALE_BIN=""
if command -v tailscale >/dev/null 2>&1; then
  TAILSCALE_BIN="$(command -v tailscale)"
elif [ -x /Applications/Tailscale.app/Contents/MacOS/Tailscale ]; then
  TAILSCALE_BIN=/Applications/Tailscale.app/Contents/MacOS/Tailscale
fi
if [ -n "$TAILSCALE_BIN" ]; then
  if "$TAILSCALE_BIN" serve status 2>/dev/null | grep -q ':15001'; then
    if [ "$DRY_RUN" -eq 1 ]; then
      printf '[dry-run] tailscale serve --http=15001 off\n'
    else
      "$TAILSCALE_BIN" serve --http=15001 off >/dev/null 2>&1 || \
        say "warn: could not remove stale tailscale serve for :15001"
    fi
  fi
  if [ "$NTFY_SERVER" = "1" ] && command -v ntfy >/dev/null 2>&1; then
    if [ "$DRY_RUN" -eq 1 ]; then
      printf '[dry-run] tailscale serve --bg --http=15002 http://127.0.0.1:15002\n'
    else
      "$TAILSCALE_BIN" serve --bg --http=15002 http://127.0.0.1:15002 >/dev/null 2>&1 || \
        say "warn: could not configure tailscale serve for :15002"
    fi
  elif "$TAILSCALE_BIN" serve status 2>/dev/null | grep -q ':15002'; then
    if [ "$DRY_RUN" -eq 1 ]; then
      printf '[dry-run] tailscale serve --http=15002 off\n'
    else
      "$TAILSCALE_BIN" serve --http=15002 off >/dev/null 2>&1 || \
        say "warn: could not remove stale tailscale serve for :15002"
    fi
  fi
fi

# 3. Login-shell rc shim.
if [ "${DOTFILES_SKIP_SHELL_RC:-0}" = "1" ]; then
  say "shell rc: skipped (DOTFILES_SKIP_SHELL_RC=1)"
elif [ -f "$SHELL_RC" ]; then
  if grep -Fq -- "$SHIM_LINE" "$SHELL_RC" || grep -Fq -- 'source $HOME/Projects/dotfiles/init.zsh' "$SHELL_RC"; then
    say "already present: $SHIM_LINE (in $SHELL_RC)"
  else
    append_lines "$SHELL_RC" "# dotfiles" "$SHIM_LINE"
  fi
else
  if [ "$DRY_RUN" -eq 1 ]; then
    printf '[dry-run] create %s with:\n' "$SHELL_RC"
  else
    printf '%s\n' "# dotfiles" "$SHIM_LINE" > "$SHELL_RC"
    printf 'create %s with:\n' "$SHELL_RC"
  fi
  printf '  %s\n' "# dotfiles" "$SHIM_LINE"
fi

# 4. Machine-local secrets. secrets.sh is gitignored; create it from the tracked
#    example on first run and keep the file mode 0600.
if [ -e "$DOTFILES/$SECRETS_PATH" ]; then
  say "secrets: $SECRETS_PATH present"
else
  run cp "$DOTFILES/shell/shared/secrets.example" "$DOTFILES/$SECRETS_PATH"
  say "secrets: created $SECRETS_PATH from secrets.example; fill it in"
fi
if [ -e "$DOTFILES/$SECRETS_PATH" ]; then
  run chmod 600 "$DOTFILES/$SECRETS_PATH"
fi

# 4b. opencode env file: ntfy settings only. The managed service owns its
#     password in ~/.config/opencode/service.json; install.sh provisions only
#     the port and hostname.
if [ -e "$OPENCODE_ENV" ]; then
  run chmod 600 "$OPENCODE_ENV"
fi

# 5. Next steps, per OS.
say ""
say "== Next steps =="
case "$(uname -s)" in
  Darwin)
    say "macOS:"
    say "  - Tools (herdr, neovim, OpenCode Desktop) come from Homebrew:"
    say "      brew bundle install --file \"$DOTFILES/Brewfile\""
    say "  - opencode v2 (curl installer replaces the v1 ~/.opencode/bin binary):"
    say "      curl --proto '=https' --tlsv1.2 -fsSL https://opencode.ai/v2/install | bash"
    say "  - OpenCode Desktop cask alone, if the Brewfile was not applied:"
    say "      brew install --cask opencode-desktop"
    say "  - Shared server on :15001 is the managed background service, bound"
    say "    to 0.0.0.0; tailnet clients reach it directly. Pair a phone with:"
    say "      opencode pair"
    say "  - If opencode v2 was not installed yet, provision the service after:"
    say "      opencode service set port 15001"
    say "      opencode service set hostname 0.0.0.0"
    say "  - ntfy client: scheduled task reports publish to the house broker on k12."
    say "    No server runs here. In shell/shared/opencode.env:"
    say "      #   OPENCODE_NTFY_TOPIC=opencode"
    say "      #   OPENCODE_NTFY_SERVER=http://<broker-host>:15002"
    say "      #   OPENCODE_NTFY_TOKEN=<shared token>"
    say "    Then restart the managed service so it picks the file up:"
    say "      opencode service restart"
    say "  - hop copies to every host in shell/shared/hop-peers. Add this Mac's"
    say "    hostname there, then run ssh-copy-id afifs-macbook-pro from the other"
    say "    machines once so they can push here."
    say "  - Reload your shell: source ~/.zshrc"
    ;;
  Linux)
    say "Linux / Omarchy:"
    say "  - Packages (neovim, jq, uv; uv runs the websearch MCP server):"
    say "      omarchy-pkg-add neovim jq uv"
    say "  - Go via mise (mise ships with Omarchy):"
    say "      mise use -g go@latest"
    say "  - herdr:"
    say "      curl --proto '=https' --tlsv1.2 -fsSL $HERDR_INSTALL_URL | sh"
    say "  - opencode v2. NOT via mise: the mise/aqua registry only tracks v1."
    say "    Omarchy package with the desktop GUI (pulls the matching CLI):"
    say "      omarchy-pkg-add opencode-desktop"
    say "    CLI only, either the AUR package (native, /usr/bin/opencode):"
    say "      yay -S opencode-beta"
    say "    or the curl installer (~/.opencode/bin/opencode):"
    say "      curl --proto '=https' --tlsv1.2 -fsSL https://opencode.ai/v2/install | bash"
    say "    If v1 was mise-managed, drop it so the v2 binary wins:"
    say "      mise uninstall opencode"
    say "  - Shared server on :15001: the systemd unit runs"
    say "    'opencode serve --service', reading port, hostname, and password from"
    say "    ~/.config/opencode/service.json. Tailnet clients reach"
    say "    http://<magicdns>:15001 directly. Pair a phone with:"
    say "      opencode pair"
    say "  - If opencode v2 was not installed yet, provision the service after:"
    say "      opencode service set port 15001"
    say "      opencode service set hostname 0.0.0.0"
    say "  - hop copies to every host in shell/shared/hop-peers. Add this machine's"
    say "    hostname there, then run ssh-copy-id <this-host> from the others once."
    say "    Mac -> Linux uses ~/.ssh/id_ed25519_hex; Linux -> Mac uses ~/.ssh/id_ed25519."
    say "  - ntfy: one broker for the house, on k12. Scheduled task reports post"
    say "    there; agent notifications come from the OpenCode Desktop and Mobile"
    say "    apps. Every host sets these in shell/shared/opencode.env:"
    say "      #   OPENCODE_NTFY_TOPIC=opencode"
    say "      #   OPENCODE_NTFY_SERVER=http://<broker-host>:15002"
    say "      #   OPENCODE_NTFY_TOKEN=<shared token>"
    say "    Broker host only (DOTFILES_NTFY_SERVER=1 in shell/shared/opencode.env):"
    say "      yay -S ntfysh-bin   # NOT AUR 'ntfy' (a different project)"
    say "      systemctl --user disable --now ntfy-client.service  # preset-enabled, no config"
    say "      systemctl --user enable --now ntfy.service          # first start creates user.db"
    say "      source ~/.bashrc   # shell/linux/ntfy.sh exports NTFY_AUTH_FILE"
    say "      ntfy user add afif"
    say "      ntfy access afif opencode rw"
    say "      ntfy access afif alert rw   # reserved for a notify skill"
    say "      ntfy token add afif         # one token, pasted into every host"
    say "  - herdr plugins and integration:"
    say "      herdr plugin install crierr/herdr-arrange"
    say "      herdr plugin install abrose/herdr-numbered-workspaces"
    say "      herdr integration install opencode"
    say "  - This installer reloads systemd and restarts opencode-server only when"
    say "    a binary, unit link, or service setting changed, or the running"
    say "    service is not on $OPENCODE_SERVICE_HOSTNAME:$OPENCODE_SERVICE_PORT."
    say "  - Mailpit (local email catcher for OpenCodeHub dev), then enable its unit:"
    say "      yay -S mailpit-bin"
    say "      systemctl --user enable --now mailpit.service"
    say "    (loopback-only 127.0.0.1:8025 UI/API, :1025 SMTP; no persistent database)"
    say "  - Shell config loads from ~/.bashrc (no zsh needed)."
    say "  - Fill shell/shared/secrets.sh (created from secrets.example above)."
    say "  - After 'omarchy reinstall configs' or 'omarchy-nvim-refresh', symlinks may be"
    say "    moved aside. The post-update hook repairs them on the next update;"
    say "    otherwise re-run install.sh."
    ;;
  *)
    say "Unknown OS ($(uname -s)): set up tools manually."
    ;;
esac

exit 0
