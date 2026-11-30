#!/usr/bin/env bash
# Serve an evidence directory on the tailnet and print the reachable URLs.
set -euo pipefail

dir=${1:?usage: serve-tailnet.sh <dir> [port]}
want_port=${2:-0}
dir=$(cd "$dir" && pwd)

if [[ "$want_port" == "0" ]]; then
  want_port=$(python3 - <<'PY'
import socket
s = socket.socket()
s.bind(("", 0))
print(s.getsockname()[1])
s.close()
PY
)
fi

if lsof -nP -iTCP:"$want_port" -sTCP:LISTEN >/dev/null 2>&1; then
  echo "port $want_port already in use" >&2
  exit 1
fi

tmpdir=${TMPDIR:-/tmp}
log="${tmpdir%/}/screenshot-evidence-$want_port.log"
(cd "$dir" && nohup python3 -m http.server "$want_port" --bind 0.0.0.0 >"$log" 2>&1 &)

for _ in $(seq 1 20); do
  if curl -fsS --max-time 2 -o /dev/null "http://127.0.0.1:$want_port/" 2>/dev/null; then
    break
  fi
  sleep 0.25
done

if ! curl -fsS --max-time 2 -o /dev/null "http://127.0.0.1:$want_port/" 2>/dev/null; then
  echo "server did not start; see $log" >&2
  exit 1
fi

dns=""
ip=""
if command -v tailscale >/dev/null 2>&1; then
  dns=$(tailscale status --json 2>/dev/null | jq -r '.Self.DNSName // empty' | sed 's/\.$//' || true)
  ip=$(tailscale status --json 2>/dev/null | jq -r '.Self.TailscaleIPs[0] // empty' || true)
fi

printf 'local   http://127.0.0.1:%s/\n' "$want_port"
[[ -n "$dns" ]] && printf 'tailnet http://%s:%s/\n' "$dns" "$want_port"
[[ -n "$ip" ]] && printf 'ip      http://%s:%s/\n' "$ip" "$want_port"
printf 'log     %s\n' "$log"

check() {
  printf '%s -> %s\n' "$1" "$(curl -s --max-time 5 -o /dev/null -w '%{http_code}' "$1")"
}

check "http://127.0.0.1:$want_port/"
if [[ -n "$ip" ]]; then check "http://$ip:$want_port/"; fi
if [[ -n "$dns" ]]; then check "http://$dns:$want_port/"; fi
