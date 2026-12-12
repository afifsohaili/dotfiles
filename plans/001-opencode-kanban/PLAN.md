# OpenCode kanban board

Status: Phases 0-5 shipped. Browser and tailnet verified. Desktop browser-panel bookmark is manual. Phase 4 review pending.

## Goal

One ticket board shared by three surfaces:

- OpenCode TUI: `/board` full-screen panel.
- OpenCode Desktop: the same board in the browser panel.
- Browser: `http://127.0.0.1:7777`.

Agents work tickets through `kanban_*` tools. A card is a ticket, not a session. The start comment records the session id.

## Decisions

- Backend: `agent-kanban` v0.4.0, a Go binary with SQLite, HTTP API, and a browser UI.
- Agent access: local OpenCode server plugin, not MCP per repo. It resolves the project from the session directory.
- Desktop: browser panel, not a native GUI plugin.
- TUI: full-screen plugin route plus an optional `session.panel` contribution.
- No custom browser UI.
- No automatic session start from a card in v1.
- Agent discovery: a `## Kanban` section in `config/opencode/AGENTS.md`; the detailed loop stays in the `kanban` skill. Tickets are created on request or after plan approval, not for every multi-step task.
- URL surfacing: `kanban_url` returns the tailnet URL when `tailscale serve` is configured, else localhost; `kanban_board` also prints it. The TUI keeps `/board`.
- Tailnet access: `tailscale serve` maps `7778` to `127.0.0.1:7779`; `kanban-proxy.service` rewrites Host to `127.0.0.1:7777` because agent-kanban rejects non-loopback Host headers.

## Phases

| Phase | Work | Status | Commit |
|---|---|---|---|
| 0 | Install `agent-kanban`, run it under systemd, register projects | Done | `fbd7700` |
| 1 | Server plugin with `kanban_*` tools and the `kanban` skill | Done | `fbd7700` |
| 2 | TUI `/board` route, columns, cards, detail, new, move, project picker | Done | `fbd7700` |
| 3 | Browser board verified; Desktop browser-panel bookmark is manual | Done, manual Desktop | `fbd7700` |
| 4 | Model/API tests, typecheck, live tool loop, TUI manual check | Review pending | `fbd7700` |
| 5 | Tailscale serve + Host-rewriting proxy; `kanban_url` returns the tailnet URL | Done | `114fb05` |

## Shipped

| Path | Purpose |
|---|---|
| `omarchy/systemd/agent-kanban.service` | Keeps the board server on `127.0.0.1:7777` |
| `omarchy/systemd/kanban-proxy.service` | Host-rewriting proxy on `127.0.0.1:7779` for Tailscale serve |
| `config/opencode/plugins/kanban/proxy.ts` | Bun reverse proxy used by the Tailscale mapping |
| `config/opencode/plugins/kanban/package.json` | Local plugin package with `./` and `./tui` exports |
| `config/opencode/plugins/kanban/src/api.ts` | HTTP client, project resolution, tailnet URL, test seams |
| `config/opencode/plugins/kanban/src/model.ts` | Pure board, ticket, and checklist functions |
| `config/opencode/plugins/kanban/src/index.ts` | `kanban_board`, `kanban_url`, `kanban_next`, `kanban_start`, `kanban_progress`, `kanban_finish`, `kanban_create` |
| `config/opencode/plugins/kanban/src/tui.tsx` | Full-screen board route and session panel |
| `config/opencode/plugins/kanban/tui.tsx` | Directory-convention entry point |
| `config/opencode/plugins/kanban/test/*.test.ts` | 26 model and API tests |
| `config/opencode/skills/kanban/SKILL.md` | Agent ticket workflow |
| `config/opencode/AGENTS.md` | Five-bullet discovery nudge |
| `config/opencode/opencode.json` | Loads the server plugin |
| `config/opencode/cli.json` | Loads the TUI plugin |

## Install

- Linux: `agent-kanban_0.4.0_linux_amd64.tar.gz` from the release page, extracted to `~/.local/bin/agent-kanban`.
- macOS: `agent-kanban_0.4.0_darwin_arm64.tar.gz` from the same release, extracted to `~/.local/bin/agent-kanban`.
- Linux services: `omarchy/systemd/agent-kanban.service` and `omarchy/systemd/kanban-proxy.service`, linked and enabled by `install.sh`.
- macOS: run `agent-kanban serve --addr 127.0.0.1:7777` and `bun config/opencode/plugins/kanban/proxy.ts`, or add launchd agents.
- Tailscale: `tailscale serve --bg --http=7778 http://127.0.0.1:7779` (tailnet only). The mapping persists across restarts.
- Verify the checksum against `checksums.txt` before installing either binary.

## Verification

- `bun test` in `config/opencode/plugins/kanban`: 26 pass, 0 fail.
- `bunx tsc --noEmit -p plugins/kanban/tsconfig.json`: clean.
- `curl http://127.0.0.1:7777/api/projects`: returns registered projects.
- Tool loop: `kanban_board` → `kanban_next` → `kanban_start` → `kanban_progress` → `kanban_finish` moved KB-1 to Review.
- `kanban_next` returns `No open tickets` when the only open ticket is in Review; fixed in `4a84e01`.
- TUI: `/board` renders five columns; `n` creates a ticket; `m` moves it; `p` switches project; `d` toggles detail; `Esc` returns home.
- Browser: `http://127.0.0.1:7777/#dotfiles` renders the board and the activity feed; verified with the browse MCP.
- Agent discovery: `config/opencode/AGENTS.md` has the `## Kanban` section; the skill is listed as `kanban` in the available skills.
- URL surfacing: `kanban_url` returns `http://asohailik12.taila5c1b8.ts.net:7778/#dotfiles`; `kanban_board` ends with the same `Board:` line.
- Tailnet: `curl http://asohailik12.taila5c1b8.ts.net:7778/api/projects` returns 200; the board renders over Tailscale in the browser.
- SSE: `curl -N http://asohailik12.taila5c1b8.ts.net:7778/api/events` emits `retry: 2000` through the proxy.
- Tool create: `kanban_create` created KB-3 with a checklist and label, then the ticket was removed.
- Desktop: the app is installed and running. Desktop observation was refused by the cua-driver capability manifest, so the browser-panel bookmark is manual.

## Divergences

- `agent-kanban` stores config in `~/.config/agent-kanban`, not `~/.config/kanban` as its README says.
- The MCP-per-repo path was dropped for one local server plugin. This avoids a project-specific `opencode.json` in every repo.
- The TUI uses a plugin route, not only `session.panel`, so `/board` works from the home screen.
- The board opens on the project's default column (`Todo`), not the first column (`Not planned`).
- `kanban_create` does not assign the ticket. `kanban_start` assigns `opencode` and adds the member if missing.
- `agent-kanban` stores tickets as `.agent-kanban/tasks/*.yml` because its storage mode is `files`. The dotfiles repo ignores `.agent-kanban/`; the SQLite board remains the live source.
- `create_task.checklist` is `[]string`; `update_task.checklist` is `[{text,done}]`. The API client maps them separately.

## Next phase notes

- Phase 3: open `http://127.0.0.1:7777` in OpenCode Desktop's browser panel. The board has no auth by default, so keep it on loopback or set `AGENT_KANBAN_TOKEN` before binding wider.
- Desktop observation needs the cua-driver capability; ask the user to allow it if automated Desktop verification is required.
- Phase 4: add a TUI component test if the TUI test harness supports slots; otherwise keep the manual tmux check in this doc.
- Session linking is a later feature. The start comment is the current link.
- If `agent-kanban` changes its HTTP shape, only `src/api.ts` needs an update.

## Risks

- `agent-kanban` is v0.4.0; pin the release and keep the client thin.
- The TUI plugin API is experimental; verify after each OpenCode upgrade.
- Two servers must stay up: OpenCode's shared server and `agent-kanban`.
