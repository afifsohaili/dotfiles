# Nexus CLI for OpenCode

Status: Shipped. Live request through `nexus-fireworks` returned OK.

## Goal

Route OpenCode through Fireworks with Nexus CLI, pinned to `deepseek-v4p1-flash-1214`.

## Decisions

- CLI: Nexus CLI v0.12.12 from `https://nexus.fireworks.ai/install.sh`, installed at `~/.nexus/cli`, launcher `~/.local/bin/nexus`.
- Auth: API key from blindfold, stored by `nexus login --with-token` in Secret Service (libsecret). Config ref `{keychain:fireworks-api-key}`.
- Model: `nexus-fireworks/accounts/fireworks/models/deepseek-v4p1-flash-1214` (pinned).
- Key in repo: never literal. Both `provider.nexus-fireworks.options.apiKey` and `providers.nexus-fireworks.settings.apiKey` use `{file:~/.local/share/opencode/secrets/fireworks_api_key}`, owner-only file written with `nexus key export`, matching the existing `ollama_api_key` pattern. Rejected: literal key in `opencode.json` (dotfiles auto-commits, key would leak); `{env:FIREWORKS_API_KEY}` (needs shell export).
- Plugin: `config/opencode/plugins/fireworks-nexus/` copied by `nexus opencode`, committed (no secrets). OpenCode 2.x loads it.
- Known drift: re-running `nexus opencode on` re-bakes the literal key into both apiKey fields and chmods `opencode.json` 0600. After any re-run, replace both apiKey fields with the file ref and `chmod 644`. `nexus opencode status` then reports the model access check as `other-account`; `opencode` itself resolves the ref.

## Shipped

| Path | Purpose |
|---|---|
| `config/opencode/opencode.json` | Adds `nexus-fireworks` provider (v1 + v2 mirror), sets model |
| `config/opencode/plugins/fireworks-nexus/` | Nexus sidebar card and Ultra-fast plugin |

## Verification

- `nexus opencode status`: Connection on, Provider Fireworks, Model `deepseek-v4p1-flash-1214`.
- `opencode --standalone debug config`: model resolves to `nexus-fireworks/accounts/fireworks/models/deepseek-v4p1-flash-1214`; provider `apiKey` resolved.
- `opencode --standalone models`: 15 `nexus-fireworks` models.
- `opencode --standalone run -m nexus-fireworks/accounts/fireworks/models/deepseek-v4p1-flash-1214 "Reply with exactly: OK"`: printed OK.
- Restart OpenCode to reload config (background service caches the old config).
