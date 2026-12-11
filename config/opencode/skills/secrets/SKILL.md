---
name: secrets
description: Use when a task needs an API key, token, password, or other credential, or when the user asks to put a secret in .env or pass it to a command. Keeps values out of chat, logs, and shell output.
---

# Secrets

`opencode-blindfold` keeps secrets in memory. The agent sees names and uses values without reading them.

## Get a secret

- In Code Mode, call `tools.blindfold.get({ name, reason })`. The value is returned to the running code only. Never print, log, return, or echo it.
- Without Code Mode, call `blindfold_get`. It stores the secret but returns no value.
- Do not ask the user to paste a secret in chat. If the secret is missing, the plugin opens a masked TUI or Desktop dialog.

## Use it

- Shell: name the environment variable in the command. The plugin injects it only then, and approval is required.
  - `printf 'CLOUDFLARE_API_TOKEN=%s\n' "$CLOUDFLARE_API_TOKEN" >> .env && chmod 600 .env`
  - `printf '%s' "$CLOUDFLARE_API_TOKEN" | wrangler secret put CLOUDFLARE_API_TOKEN`
  - `CLOUDFLARE_API_TOKEN="$CLOUDFLARE_API_TOKEN" wrangler deploy`
- Code Mode: use the returned value directly, e.g. in a `fetch` header.
- Never use `echo`, `env`, `printenv`, `set -x`, `curl -v`, or `--debug` in a command that names a secret.
- Never read `.env` or any secret file.

## Rules

- Values are memory-only. A service restart forgets them.
- Redaction is best effort. It catches plain, JSON, URL, base64, and hex forms. It does not stop a hostile command.
- Shell capture files are scrubbed after each command. Live terminal output while a command runs is still visible.
- If a command prints the value, the result is replaced with `[REDACTED:NAME]`. Do not try to recover it.
- Write to `.env` only when the user asks. Use `printf`, not `echo`, and `chmod 600` after creating it.
- Check the file is gitignored before writing. Never commit a file that holds a secret.
