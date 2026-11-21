#!/usr/bin/env bash
# Read-only disk audit. Prints stale projects, regenerable dependency folders,
# git worktrees, and global caches with sizes. Deletes nothing.
#
# Usage:
#   bash scan.sh [ROOT...]      default roots: ~/Work ~/Tiga ~/Projects
#   DAYS=90 bash scan.sh        staleness window in days (default 60)
#
# Works on macOS and Linux. Requires bash, git, find, du, awk.

set -uo pipefail

DAYS="${DAYS:-60}"
NOW="$(date +%s)"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

if [ "$#" -gt 0 ]; then
  ROOTS=("$@")
else
  ROOTS=("$HOME/Work" "$HOME/Tiga" "$HOME/Projects")
fi

STAT_ARG="-c"
if stat -f %m / >/dev/null 2>&1; then STAT_ARG="-f"; fi

# One find expression for every regenerable dependency folder.
DEP_FIND="( -name node_modules -o -name vendor -o -name .venv -o -name target \
-o -name build -o -name dist -o -name out -o -name .next -o -name .nuxt \
-o -name .output -o -name .turbo -o -name .parcel-cache -o -name .svelte-kit \
-o -name Pods -o -name .dart_tool -o -name __pycache__ -o -name .pytest_cache \
-o -name .mypy_cache -o -name .phpunit.cache -o -name .terraform \
-o -name .serverless -o -name .expo -o -name .angular )"

human_k() {
  awk -v k="${1:-0}" 'BEGIN {
    split("KB MB GB TB", u, " "); i = 1; v = k + 0
    while (v >= 1024 && i < 4) { v /= 1024; i++ }
    if (i == 1) printf "%dKB\n", v; else printf "%.1f%s\n", v, u[i]
  }'
}

dir_k() {
  du -sk "$1" 2>/dev/null | awk '{print $1}'
}

newest_mtime() {
  find "$1" -maxdepth 3 \( -name '.*' -o -name node_modules -o -name vendor \
    -o -name target -o -name dist -o -name build \) -prune -o \
    -type f -exec stat "$STAT_ARG" %m {} + 2>/dev/null |
    awk 'BEGIN { m = 0 } { if ($1 > m) m = $1 } END { print m }'
}

is_git() { [ -d "$1/.git" ] || [ -f "$1/.git" ]; }

is_project() {
  is_git "$1" && return 0
  for f in package.json composer.json go.mod Cargo.toml pyproject.toml \
    requirements.txt Gemfile build.gradle pom.xml pubspec.yaml mix.exs \
    Package.swift deno.json; do
    [ -e "$1/$f" ] && return 0
  done
  ls "$1"/*.xcodeproj >/dev/null 2>&1 && return 0
  return 1
}

last_ts() {
  local ts=0 c=0 m=0
  if is_git "$1"; then
    c="$(git -C "$1" log -1 --format=%ct 2>/dev/null)"
    ts="${c:-0}"
  fi
  if [ "$ts" -eq 0 ]; then
    m="$(newest_mtime "$1")"
    if [ "${m:-0}" -gt "$ts" ]; then ts="$m"; fi
  fi
  printf '%s\n' "${ts:-0}"
}

# Prints "<dep_kb>\t<comma list of dep dirs relative to project>"
project_deps() {
  local proj="$1" list="$TMP/list.$$" total=0 names_sum="" p k
  find "$proj" -maxdepth 4 \( -name .git -prune \) -o \( $DEP_FIND -prune -print \) 2>/dev/null |
    sort -u >"$list"
  while IFS= read -r p; do
    [ -n "$p" ] || continue
    k="$(dir_k "$p")"
    total=$((total + ${k:-0}))
    names_sum="${names_sum}${names_sum:+, }${p#"$proj"/}"
  done <"$list"
  printf '%s\t%s\n' "$total" "${names_sum:-none}"
}

printf '\n=== DISK ===\n'
df -h / 2>/dev/null | tail -1
printf '\nScan roots:'
for r in "${ROOTS[@]}"; do
  printf ' %s' "$r"
  [ -d "$r" ] || printf '(missing)'
done
printf '\nStale after: %s days\n' "$DAYS"

: >"$TMP/projects"
: >"$TMP/worktrees"

for root in "${ROOTS[@]}"; do
  [ -d "$root" ] || continue
  for proj in "$root"/*/; do
    [ -d "$proj" ] || continue
    proj="${proj%/}"
    is_project "$proj" || continue
    ts="$(last_ts "$proj")"
    if [ "${ts:-0}" -gt 0 ]; then days=$(( (NOW - ts) / 86400 )); else days=-1; fi
    dirty="clean"
    branch="-"
    if is_git "$proj"; then
      [ -n "$(git -C "$proj" status --porcelain 2>/dev/null | head -1)" ] && dirty="DIRTY"
      branch="$(git -C "$proj" rev-parse --abbrev-ref HEAD 2>/dev/null)"
      [ -n "$(git -C "$proj" log '@{u}..' --oneline 2>/dev/null | head -1)" ] && dirty="${dirty}+UNPUSHED"
    fi
    read -r depk depnames < <(project_deps "$proj")
    stale="no"
    if [ "$days" -ge "$DAYS" ]; then stale="STALE"; fi
    printf '%s\t%s\t%s\t%s\t%s\t%s\t%s\t%s\n' \
      "$depk" "$stale" "$days" "$branch" "$dirty" "$depnames" "$proj" "$ts" >>"$TMP/projects"
  done
done

AWK_HUMAN='
function human(k,   i, v) {
  split("KB MB GB TB", u, " "); i = 1; v = k + 0
  while (v >= 1024 && i < 4) { v /= 1024; i++ }
  if (i == 1) return sprintf("%dKB", v)
  return sprintf("%.1f%s", v, u[i])
}'

printf '\n=== STALE PROJECTS (>= %s days since last activity) ===\n' "$DAYS"
printf '%-8s %6s  %-24s %-16s %s\n' "DEPS" "AGE" "BRANCH" "STATE" "PATH"
sort -t"$(printf '\t')" -k1,1nr "$TMP/projects" |
  awk -F'\t' "$AWK_HUMAN"'
    $2 == "STALE" {
      age = ($3 < 0) ? "?" : $3 "d"
      printf "%-8s %6s  %-24s %-16s %s\n", human($1), age, $4, $5, $7
    }'
stale_total="$(awk -F'\t' '$2 == "STALE" { s += $1 } END { print s + 0 }' "$TMP/projects")"
printf 'Reclaimable from stale dependency folders: %s\n' "$(human_k "$stale_total")"

printf '\n=== PROJECTS BY DEPENDENCY SIZE (top 25) ===\n'
printf '%-8s %-8s %6s  %-10s %s\n' "DEPS" "TOTAL" "AGE" "STATE" "PATH"
sort -t"$(printf '\t')" -k1,1nr "$TMP/projects" | head -25 |
  while IFS=$'\t' read -r depk stale days branch dirty depnames proj ts; do
    printf '%-8s %-8s %6s  %-10s %s\n' \
      "$(human_k "$depk")" "$(human_k "$(dir_k "$proj")")" "${days}d" "$dirty" "$proj"
  done

for root in "${ROOTS[@]}"; do
  [ -d "$root" ] || continue
  for proj in "$root"/*/; do
    [ -d "$proj" ] || continue
    proj="${proj%/}"
    is_git "$proj" || continue
    git -C "$proj" worktree list --porcelain 2>/dev/null |
      awk -v repo="$proj" '
        function flush() {
          if (p != "" && p != repo) print p "\t" b "\t" pr
          p = ""; b = "-"; pr = "ok"
        }
        /^worktree / { flush(); p = $0; sub(/^worktree /, "", p) }
        /^branch / { b = $0; sub(/^branch /, "", b); sub(/^refs\/heads\//, "", b) }
        /^detached/ { b = "detached" }
        /^prunable/ { pr = "PRUNABLE" }
        END { flush() }' >>"$TMP/worktrees"
  done
done

printf '\n=== WORKTREES ===\n'
if [ -s "$TMP/worktrees" ]; then
  printf '%-8s %-22s %-10s %s\n' "SIZE" "BRANCH" "STATE" "PATH"
  sort -u "$TMP/worktrees" | while IFS=$'\t' read -r p b pr; do
    k="$(dir_k "$p")"
    dirty=""
    if [ -d "$p" ]; then
      [ -n "$(git -C "$p" status --porcelain 2>/dev/null | head -1)" ] && dirty=" DIRTY"
    fi
    printf '%-8s %-22s %-10s %s%s\n' "$(human_k "${k:-0}")" "$b" "$pr" "$p" "$dirty"
  done
else
  printf 'none\n'
fi

printf '\n=== CACHES ===\n'
CACHE_PATHS="
$HOME/.npm
$HOME/.bun
$HOME/.cache
$HOME/.cache/whisper
$HOME/.gradle
$HOME/.cargo
$HOME/Library/Caches
$HOME/Library/Caches/Homebrew
$HOME/Library/Caches/ms-playwright
$HOME/Library/pnpm/store
$HOME/Library/Android/sdk
$HOME/Library/Android/avd
$HOME/Library/Developer/CoreSimulator
$HOME/Library/Developer/Xcode/DerivedData
$HOME/Library/Developer/Xcode/iOS DeviceSupport
$HOME/Library/Application Support/MobileSync
$HOME/.local/share/opencode/worktree
$HOME/.Trash
$HOME/Downloads
"
printf '%s\n' "$CACHE_PATHS" | sed '/^$/d' | while IFS= read -r p; do
  [ -e "$p" ] || continue
  printf '%s\t%s\n' "$(dir_k "$p")" "$p"
done | sort -k1,1nr | awk -F'\t' "$AWK_HUMAN"'{ printf "%-8s %s\n", human($1), $2 }'

printf '\n=== DOCKER ===\n'
if command -v docker >/dev/null 2>&1; then
  docker system df 2>/dev/null || printf 'docker not running\n'
else
  printf 'docker not installed\n'
fi

printf '\n=== LARGE FILES IN ~/Downloads (>200MB) ===\n'
find "$HOME/Downloads" -maxdepth 3 -type f -size +200M 2>/dev/null | while IFS= read -r f; do
  printf '%-8s %s\n' "$(human_k "$(dir_k "$f")")" "$f"
done | head -20

printf '\nDone. Nothing was deleted.\n'
