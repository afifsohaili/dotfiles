# 002 — One ntfy broker on k12

Status: shipped, except the macOS publisher (machine asleep) and the phone
resubscription (manual).

## Phase log

| Phase | State | Commit / evidence |
| --- | --- | --- |
| 1. k12 broker | done | `1fc145a`; ACL `afif:opencode:rw` + `afif:alert:rw`; anonymous 403; publish 200 |
| 2. g4 publisher | done | no tracked file (env is gitignored); serve `:15002` off, `ntfy.service` disabled, publish 200 |
| 3. mac publisher | pending | `ssh mac` timed out 23:33; machine off the tailnet |
| 4. installer + docs | done | `8d7fd81`, `f775927` |
| 5. phone + e2e | half | proof messages from k12 and g4 read back from `opencode`; phone edit is manual |

## Divergences from the plan

- The broker flag is `DOTFILES_NTFY_SERVER=1` in `shell/shared/opencode.env`,
  not a one-shot env var. The post-update hook runs `install.sh` unattended, so
  a one-shot flag would have made k12 delete its own serve mapping on the next
  `omarchy update`. The environment variable still overrides it.
- k12 publishes through its own MagicDNS URL, not loopback, so the three client
  keys are identical on every host.
- Restarting `opencode-server.service` does not reload a detached daemon: the
  unit launches `opencode serve --service`, which daemonizes and reparents to
  PID 1. Restart with `opencode service restart` from a shell that sourced
  `opencode.env`, or the daemon keeps the env it was born with.
- Two proof messages landed in `opencode` from g4 (one shell timed out after
  publishing). They age out with the 72h cache.

## Next phase must-know

- Wake the Mac, then repeat phase 3: append `OPENCODE_NTFY_TOPIC=opencode`,
  `OPENCODE_NTFY_SERVER=http://asohailik12.taila5c1b8.ts.net:15002`, the shared
  token, and `DOTFILES_NTFY_SERVER=` (unset) to its `opencode.env`; run
  `opencode service restart` from that shell.
- Phone: subscription server `http://asohailik12.taila5c1b8.ts.net:15002`,
  topic `opencode`, user `afif`. History from `afif-opencode` does not move.
- The `alert` topic exists with an ACL grant and no publisher. A notify skill is
  the only thing left to add.

## Goal

One ntfy server, on k12 (`asohailik12.taila5c1b8.ts.net`). Every machine
publishes to it. The phone subscribes once and sees every scheduled task report.

## Why

Two servers ran the same topic name, each publishing to its own loopback. k12
held `kurungmoden` reports, g4 held `calregister`, `cntct.us`, `pelaburtv` and
projexn. The phone could watch only one stream. macOS had no ntfy settings at
all, so its reports posted to `https://ntfy.sh/` with an empty topic.

## Decisions

| | |
| --- | --- |
| Broker | k12 only; g4's server disabled, binary and data kept |
| Reach | `tailscale serve --bg --http=15002`; HTTP, tailnet only |
| Topics | `opencode` (all reports), `alert` (reserved for a notify skill) |
| Auth | deny-all default; one shared token on k12, g4, mac, phone |
| Login | `afif` stays |
| Devices | Android app only; no `upstream-base-url`, nothing leaves the box |

## Phases

### 1. k12 is the broker

- `config/ntfy/server.yml`: `behind-proxy: true` (tailscale serve hides every
  publisher behind 127.0.0.1, so rate limits saw one visitor), `cache-duration:
  "72h"`, header comment rewritten for one-broker-many-clients.
- ACL: `afif:opencode:rw`, `afif:alert:rw`; drop the `afif-opencode` grant.
- Keep the existing token as the shared one.
- Check: `/v1/health` 200; publish and read back on both topics with the token;
  anonymous read 403.

### 2. g4 becomes a publisher

- `shell/shared/opencode.env`: `TOPIC=opencode`,
  `SERVER=http://asohailik12.taila5c1b8.ts.net:15002`, shared token.
- Restart `opencode-server.service`; the unit reads the env file at start.
- `tailscale serve --http=15002 off`; `systemctl --user disable --now ntfy.service`.
- Check: publish from g4 with its own env, read back on k12; serve status no
  longer lists 15002; the running server's `/proc/<pid>/environ` carries the
  broker URL.

### 3. mac joins as a publisher

- Append the three keys to its `opencode.env`; drop the stale
  `OPENCODE_PASSWORD` line (the managed service owns its password).
- Check: publish from mac, read back on k12.

### 4. Repo stops installing a server per host

- `install.sh`: link and expose the unit only when the host is the broker
  (`DOTFILES_NTFY_SERVER=1`); other Linux hosts and macOS get the client
  settings. ACL examples become `opencode` and `alert`.
- `README.md`, `agents/skills/setup-omarchy/SKILL.md`: one broker, clients
  elsewhere; fix the `:15002` listener check.
- `shell/shared/opencode.env.example`: document the broker URL and both topics.
- Drop the unused `OPENCODE_NTFY_TOPIC` from `shell/shared/secrets.example`.

### 5. Phone and end to end

- Edit the subscription: server `http://asohailik12.taila5c1b8.ts.net:15002`,
  topic `opencode`, user `afif` + password (or the token).
- Run one scheduled task on g4 and one on k12, confirm both land in `opencode`.

## Risks

- Renaming the topic loses history: g4's cached messages stay under
  `afif-opencode` and never appear in `opencode`.
- A publisher fails while k12 is down; ntfy caches only what arrived. Reports
  during k12 downtime are lost, not queued.
- One shared token grants both topics; it lives only in gitignored files.

## Rollback

- g4: re-enable `ntfy.service`, re-add the serve mapping, restore
  `opencode.env` from its timestamped backup.
- k12: `git revert` the `config/ntfy/server.yml` commit and restart the unit.
