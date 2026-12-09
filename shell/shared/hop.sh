# hop: copy files between this machine and the others over Tailscale.
#
#   hop push <src> [dst]   send to every machine in the peer list
#   hop pull <src> [dst]   fetch from the first machine that has it
#
# Peers live in shell/shared/hop-peers, one host per line. This machine is
# skipped automatically, so the same file is correct everywhere. HOP_HOST
# overrides the list with a single host when you want just one.
#
# Paths:
#   ~/x or $HOME/x  ->  x under the home dir of whichever machine holds the
#                       file (g4 /home/afifsohaili, macOS /Users/afifsohaili)
#   /abs            ->  the same absolute path on both sides
#   no dst          ->  mirror: the copy lands at the path it came from
#   relative dst    ->  rsync's rule: cwd locally, home dir on the peer
#
# Auth: every pair crosses ssh. g4 -> Mac rides macOS's OpenSSH with
# ~/.ssh/id_ed25519; install it once with `ssh-copy-id afifs-macbook-pro`.
# Mac -> g4 rides ~/.ssh/id_ed25519_hex, a dedicated no-passphrase key (Hex's
# capture router calls ssh with BatchMode=yes from a GUI app, so an
# agent-unlocked key is not enough). Add a new machine with `ssh-copy-id <host>`
# from every existing machine, then add its hostname to the peer list.

_hop_err() { printf 'hop: %s\n' "$1" >&2; }

_hop_peers_file() {
  printf '%s' "${HOP_PEERS_FILE:-$HOME/Projects/dotfiles/shell/shared/hop-peers}"
}

# Print every peer to copy to: comments and blanks dropped, this host skipped,
# duplicates sent once. HOP_HOST collapses the list to one host.
_hop_peers() {
  local file line self self_lc line_lc cmp seen=""
  if [ -n "${HOP_HOST:-}" ]; then
    printf '%s\n' "$HOP_HOST"
    return 0
  fi

  file=$(_hop_peers_file)
  if [ ! -f "$file" ]; then
    _hop_err "peer list not found: $file"
    return 1
  fi

  # macOS reports `ComputerName.local` from hostname, while the tailnet name in
  # the peers file has neither the domain nor the capital. Compare both lowercased.
  self=$(hostname 2>/dev/null || uname -n)
  self=${self%%.*}
  self_lc=$(printf '%s' "$self" | tr '[:upper:]' '[:lower:]')

  while IFS= read -r line || [ -n "$line" ]; do
    line=${line%%#*}
    line=${line#"${line%%[![:space:]]*}"}
    line=${line%"${line##*[![:space:]]}"}
    [ -n "$line" ] || continue
    cmp=${line%%.*}
    line_lc=$(printf '%s' "$cmp" | tr '[:upper:]' '[:lower:]')
    [ "$line_lc" = "$self_lc" ] && continue
    case " $seen " in
      *" $line "*) continue ;;
    esac
    seen="$seen $line"
    printf '%s\n' "$line"
  done <"$file"
}

# How the peer should address the path: home-relative inside $HOME, else as-is.
_hop_remote_path() {
  case "$1" in
    "$HOME")   printf '.' ;;
    "$HOME"/*) printf '%s' "${1#"$HOME"/}" ;;
    *)         printf '%s' "$1" ;;
  esac
}

# Where a copy lands when no dst is given: the same path on this machine.
_hop_mirror_path() {
  case "$1" in
    /*) printf '%s' "$1" ;;
    *)  printf '%s/%s' "$HOME" "$1" ;;
  esac
}

_hop_push_one() {
  local peer="$1" src="$2" dst="${3:-}" rpath
  rpath=$(_hop_remote_path "${dst:-$src}")

  ssh -o BatchMode=yes -o ConnectTimeout=10 "$peer" \
    "mkdir -p \"$(dirname "$rpath")\"" >/dev/null 2>&1 || true

  if [ -d "$src" ]; then
    rsync -az "$src/" "$peer:$rpath/" || { _hop_err "rsync failed: $peer"; return 1; }
  else
    rsync -az "$src" "$peer:$rpath" || { _hop_err "rsync failed: $peer"; return 1; }
  fi

  printf 'hop: pushed %s -> %s:%s\n' "$src" "$peer" "$rpath"
}

# 0 pulled, 1 transfer failed, 2 the peer does not have the path.
_hop_pull_one() {
  local peer="$1" src="$2" dst="${3:-}" rpath kind
  rpath=$(_hop_remote_path "$src")
  [ -n "$dst" ] || dst=$(_hop_mirror_path "$src")

  kind=$(ssh -o BatchMode=yes -o ConnectTimeout=10 "$peer" \
    "test -e \"$rpath\" && { test -d \"$rpath\" && echo d || echo f; }" 2>/dev/null) || true
  [ -n "$kind" ] || return 2

  mkdir -p "$(dirname "$dst")" 2>/dev/null || true
  if [ "$kind" = d ]; then
    rsync -az "$peer:$rpath/" "$dst/" || { _hop_err "rsync failed: $peer"; return 1; }
  else
    rsync -az "$peer:$rpath" "$dst" || { _hop_err "rsync failed: $peer"; return 1; }
  fi

  printf 'hop: pulled %s:%s -> %s\n' "$peer" "$rpath" "$dst"
}

hop() {
  command -v rsync >/dev/null 2>&1 || { _hop_err "rsync is not installed"; return 1; }

  local cmd=${1:-}
  case "$cmd" in
    push|pull) shift ;;
    help|-h|--help)
      cat <<'EOF' >&2
usage: hop push <src> [dst]   send to every machine in the peer list
       hop pull <src> [dst]   fetch from the first machine that has it

~/x means "x under the home dir" of whichever machine holds the file.
Without [dst] the copy lands at the same path. Peers come from
shell/shared/hop-peers; HOP_HOST overrides the list with one host.
EOF
      return 0 ;;
    *) _hop_err "usage: hop push|pull <src> [dst]"; return 2 ;;
  esac

  local src=${1:-} dst=${2:-} peers peer sent=0 failed=0 rc=0 code
  if [ -z "$src" ]; then _hop_err "missing source path"; return 2; fi

  peers=$(_hop_peers) || return 1
  if [ -z "$peers" ]; then
    _hop_err "no peers listed in $(_hop_peers_file)"
    return 1
  fi

  if [ "$cmd" = push ]; then
    while IFS= read -r peer; do
      [ -n "$peer" ] || continue
      if _hop_push_one "$peer" "$src" "$dst"; then
        sent=$((sent + 1))
      else
        failed=$((failed + 1))
        rc=1
      fi
    done <<<"$peers"
    if [ "$failed" -gt 0 ]; then
      _hop_err "$failed of $((sent + failed)) pushes failed"
    fi
    return "$rc"
  fi

  while IFS= read -r peer; do
    [ -n "$peer" ] || continue
    _hop_pull_one "$peer" "$src" "$dst"
    code=$?
    case "$code" in
      0) return 0 ;;
      1) return 1 ;;
    esac
  done <<<"$peers"

  _hop_err "no peer has $src"
  return 1
}
