# Setup

1. git clone to ~/Projects/dotfiles
2. install homebrew
3. `brew bundle install --file ~/Projects/dotfiles/Brewfile`
3. `asdf plugin add ruby`
3. `asdf plugin add nodejs`
3. `asdf plugin add python`
3. `asdf plugin add postgres`
3. `asdf plugin add redis`
4. ln -s $HOME/Projects/dotfiles/tmux/tmux.conf $HOME/.tmux.conf
5. ln -s $HOME/Projects/dotfiles/starship/starship.toml $HOME/.config/
6. Install oh my zsh
7. Install opencode v2 (`curl --proto '=https' --tlsv1.2 -fsSL https://opencode.ai/v2/install | bash`) and
   herdr (`brew install herdr`), then `herdr integration install opencode`.
   bun (`brew install oven-sh/bun/bun`) installs the opencode plugin
   dependencies; run `cd ~/.config/opencode && bun install` (or let `install.sh`
   do it) so the local plugins load. OpenCode Desktop is the Brewfile cask
   `opencode-desktop`, so `brew bundle` installs it with the rest.
8. Load `source $HOME/Projects/dotfiles/init.zsh` to .zshrc

`install.sh` automates steps 4-8 and links the repo-owned `~/.config` trees. It
detects the login shell (`$SHELL`) and appends the matching shim — `init.zsh`
for zsh, `init.bash` for bash:

```
bash ~/Projects/dotfiles/install.sh --dry-run   # preview, changes nothing
bash ~/Projects/dotfiles/install.sh             # apply
```

## Shell config

One config tree, two shells. `shell/shared/*.sh` holds everything that works in
both bash and zsh (aliases, functions, git helpers, AI helpers, secrets). At
the bottom of each file, `[[ -n "${ZSH_VERSION:-}" ]]` / `[[ -n
"${BASH_VERSION:-}" ]]` guards handle the few genuinely shell-specific lines.
`shell/mac/` and `shell/linux/` are OS splits; `shell/zsh/` holds zsh-only
extras (vi mode keys, zsh completions) that are skipped under bash.

```
shell/init.bash   # sourced from ~/.bashrc via ./init.bash
shell/init.zsh    # sourced from ~/.zshrc via ./init.zsh
```

Secrets live in `shell/shared/secrets.sh` (gitignored). `install.sh` creates it
from the tracked `shell/shared/secrets.example`; fill it in locally and keep it
mode `0600`.

## Linux (Omarchy / Arch)

Omarchy runs bash as the login shell; the config loads from `~/.bashrc` and
does not need zsh at all.

Provisioning a machine is the `setup-omarchy` skill
(`agents/skills/setup-omarchy/SKILL.md`): ordered steps, completion checks, and
the per-machine values. Short version:

1. `git clone git@github.com:afifsohaili/dotfiles.git ~/Projects/dotfiles`
2. `omarchy-pkg-add neovim jq uv opencode-desktop`, `mise use -g go@latest`,
   then herdr, plus `mailpit-bin` and `ntfysh-bin` from the AUR.
   `opencode-desktop` pulls the matching `opencode` v2 CLI from the omarchy
   repo; do not install opencode from mise, that registry tracks v1 only.
3. `bash ~/Projects/dotfiles/install.sh` (add `--dry-run` to preview). It moves
   an existing `~/.config/{opencode,herdr,nvim}` aside to
   `*.pre-dotfiles-YYYYmmdd-HHMMSS` and links the repo copies.
4. `herdr integration install opencode` **after** the installer: it writes into
   the linked `~/.config/opencode`, so running it first puts those files in the
   directory that gets moved aside.
5. Fill `shell/shared/secrets.sh` and `shell/shared/opencode.env`, then enable
   `opencode-server`, `mailpit`, and `ntfy`.

`install.sh` is re-runnable and only rewrites what is out of place.

### Omarchy updates and config drift

Omarchy writes configs with `mv`, which replaces a symlink with a plain file
(omarchy#17054). That silently detaches the repo: the desktop keeps working,
the repo stops tracking it. `install.sh` links
`omarchy/hooks/post-update.d/relink-dotfiles`, so every `omarchy update`
re-runs the installer and reports what it repaired in
`~/.local/state/dotfiles/post-update.log`.

`omarchy reinstall configs` resets configs and keeps your copy as
`.bak.<timestamp>`; the next update repairs the links, or run `install.sh`
yourself. Nvim is covered by the same run: this repo's config replaces
`omarchy-nvim`, and `omarchy-nvim-refresh` may move the link aside.

### Mailpit (local email catcher, used by OpenCodeHub in dev), from the AUR

   ```
   yay -S mailpit-bin
   systemctl --user enable --now mailpit.service
   ```

   The repo ships `omarchy/systemd/mailpit.service`; `install.sh` links it.
   It binds loopback only (`127.0.0.1:8025` UI/API, `127.0.0.1:1025` SMTP) and
   keeps no database, so captured mail is dropped on restart. The AUR package
   also installs a system-scope `/usr/lib/systemd/system/mailpit.service` that
   binds `0.0.0.0`; leave it disabled.

### ntfy (one self-hosted broker, tailnet only), from the AUR

   Scheduled task reports (for example `cntctus-seo-daily`) post here. Agent
   notifications come from OpenCode Desktop and Mobile; ntfy is no longer part
   of that path.

   One broker serves the house, on k12. Every other machine is a publisher,
   macOS included. The broker host sets `DOTFILES_NTFY_SERVER=1` in
   `shell/shared/opencode.env`; `install.sh` reads it, links the unit and
   exposes loopback `:15002` with
   `tailscale serve --bg --http=15002 http://127.0.0.1:15002`. On any other host
   the installer removes a stale `:15002` mapping instead, so the post-update
   hook keeps the tailnet honest after a role change.

   Install `ntfysh-bin` (the binary is `/usr/bin/ntfy`) on the broker only. Do
   **not** install the AUR package named `ntfy` — that is a different project
   (dschep/ntfy).

   ```
   # after adding DOTFILES_NTFY_SERVER=1 to shell/shared/opencode.env:
   ./install.sh
   yay -S ntfysh-bin
   systemctl --user disable --now ntfy-client.service  # preset-enabled, no config
   systemctl --user enable --now ntfy.service
   source ~/.bashrc   # shell/linux/ntfy.sh exports NTFY_AUTH_FILE for the CLI
   ntfy user add afif
   ntfy access afif opencode rw
   ntfy access afif alert rw    # reserved for a notify skill
   ntfy token add afif          # one token, pasted into every machine
   ```

   The server must start once before `ntfy user add`; that first start creates
   `~/.local/share/ntfy/{user.db,cache.db}`. Until then the CLI errors with
   `option database-url or auth-file not set`.

   Topics: `opencode` carries every scheduled report. `alert` is reserved for a
   notify skill, so the phone can give it louder, persistent notification
   behaviour without touching the report stream.

   The repo ships `omarchy/systemd/ntfy.service` and `config/ntfy/server.yml`.
   It binds loopback only and requires auth for every topic. Set on every
   machine in `shell/shared/opencode.env`:

   ```
   OPENCODE_NTFY_TOPIC=opencode
   OPENCODE_NTFY_SERVER=http://<broker-host>:15002
   OPENCODE_NTFY_TOKEN=<the shared token>
   OPENCODE_NTFY_URL=http://<this-machine>.<tailnet>.ts.net:15001
   ```

   `OPENCODE_NTFY_URL` builds the tap-through link in task reports, set per
   machine: it must be reachable from whatever taps the notification (the
   phone). Use this machine's tailnet MagicDNS URL, never another machine's.
   Unset => reports carry no link.

   Leaving `OPENCODE_NTFY_SERVER` unset falls back to the public `https://ntfy.sh`.
   A publisher only works while the broker is reachable; a report published
   while it is down is lost, not queued.

## How it is wired

| Piece | Wiring |
| --- | --- |
| `~/.config/opencode` | symlink to `$DOTFILES/config/opencode` |
| `~/.config/herdr` | symlink to `$DOTFILES/config/herdr` |
| `~/.config/nvim` | symlink to `$DOTFILES/config/nvim` |
| `~/.agents/skills` | symlink to `$DOTFILES/agents/skills` (shared global skill store, managed by `npx skills add -g`; writes land in the repo) |
| `$XDG_STATE_HOME/skills/.skill-lock.json` | symlink to `$DOTFILES/agents/.skill-lock.json`; the path `npx skills` reads when `XDG_STATE_HOME` is set (Linux) |
| `~/.agents/.skill-lock.json` | symlink to `$DOTFILES/agents/.skill-lock.json`; fallback lock path when `XDG_STATE_HOME` is unset (macOS) |
| `~/.agents/marketing-skills` | symlink to `$DOTFILES/agents/marketing-skills` (submodule `coreyhaines31/marketingskills`; playbooks read on demand by the `marketing` router skill) |
| shell | `shell/{shared,mac,linux,zsh}/`; login shell's rc (`~/.zshrc` or `~/.bashrc`) gains `# dotfiles` + `source "$HOME/Projects/dotfiles/init.{zsh,bash}"` |
| `bin/` | cross-platform scripts (`transcribe-youtube`) symlinked into `~/.local/bin` by `install.sh` on Linux and macOS |
| secrets | `shell/shared/secrets.sh` is gitignored; `install.sh` copies it from the tracked `shell/shared/secrets.example` and sets mode `0600` |
| herdr plugins | not in the repo; reinstall with the `herdr plugin install` commands above |
| opencode plugin deps | `config/opencode/package.json` is tracked; `node_modules` is not. Run `bun install` in `~/.config/opencode` after a fresh clone or config-tree move; `install.sh` does it when needed |
| nvim under Omarchy | repo config replaces `omarchy-nvim`; `omarchy-nvim-refresh` may move the link aside, and the post-update hook restores it |
| `~/.config/hypr/bindings.lua` | symlink to `$DOTFILES/omarchy/hypr/bindings.lua`; keybinding overrides, loaded after Omarchy defaults |
| `~/.config/omarchy/extensions/omarchy-menu.jsonc` | symlink to `$DOTFILES/omarchy/omarchy-extensions/omarchy-menu.jsonc`; custom rows in `Super + Space` |
| Omarchy config drift | `omarchy/hooks/post-update.d/relink-dotfiles` reruns `install.sh` after `omarchy update`, logging to `~/.local/state/dotfiles/post-update.log` |
| new-machine setup | `agents/skills/setup-omarchy/SKILL.md`: ordered steps, end state, per-machine values |
| mailpit | `yay -S mailpit-bin`; `omarchy/systemd/mailpit.service` linked to `~/.config/systemd/user/`, enabled manually with `systemctl --user enable --now mailpit.service` |
| ntfy | one broker on k12 for every host's scheduled task reports; `yay -S ntfysh-bin` (binary `/usr/bin/ntfy`; AUR `ntfy` is a different project); `omarchy/systemd/ntfy.service` + `config/ntfy/server.yml`; loopback `:15002` exposed with `tailscale serve --bg --http=15002` only when `DOTFILES_NTFY_SERVER=1`; topics `opencode` + `alert`; auth required |
| shared server | the managed background service owns `0.0.0.0:15001` on both platforms; `install.sh` provisions port and hostname in `~/.config/opencode/service.json`. Tailnet clients reach `http://<host>:15001` directly, no serve (`install.sh` removes any stale mapping for 15001) |
| OpenCode Desktop | macOS: Brewfile cask `opencode-desktop`; Linux: `opencode-desktop` from the omarchy repo, which pulls the matching `opencode` CLI. The package ships the `ai.opencode.desktop` launcher |
| hop | `shell/shared/hop.sh`, auto-sourced on every platform; peers from `shell/shared/hop-peers`, local host skipped, `push` copies to all and `pull` takes the first hit. Mac->Linux rides `~/.ssh/id_ed25519_hex`; Mac gets `~/.ssh/id_ed25519`; Linux peers get `ssh-copy-id <host>` once |
| hex annotate | `capture.folder` is `/var/tmp/opencode-hex` on both machines; `capture.routing.agentHost` is `g4`, so a send copies the bundle over SSH; g4 prunes old copies with `hex-captures-prune.timer` |

## OpenCode v2

`~/.config/opencode/opencode.json` is native V2 (`permissions`, `agents`,
`mcp.servers`). The TUI config lives in `cli.json` (V2 replaced `tui.json`).
Platform-specific permission rules are merged into the one file; the old
`OPENCODE_CONFIG` split (`opencode.mac.json` / `opencode.linux.json`) is gone.
Omarchy-only MCP servers are injected by a Linux-gated plugin in
`config/opencode/plugins/cua-driver.ts`, so the shared `opencode.json` stays
Mac-clean and no platform-specific config file is needed.

OpenCode Desktop is a separate GUI package: the Brewfile cask
`opencode-desktop` on macOS, `omarchy-pkg-add opencode-desktop` on Linux. The
Linux package depends on the same-version `opencode` CLI and installs the
`ai.opencode.desktop` launcher.

### Secret entry

A local copy of `opencode-blindfold` 0.5.1 in
`config/opencode/plugins/blindfold-local` lets the agent use API keys without
reading them. Secrets are memory-only, and the copy also scrubs shell capture
files after each command; live terminal output while a command runs is still
visible. The TUI uses the masked dialog in
`config/opencode/plugins/blindfold-masked`; the package's own unmasked TUI
prompt is disabled in `cli.json`. Desktop uses the local copy's masked dialog.
Code Mode gets the value in running code; shell commands get it only when they
name it, with approval. On Android, use Termius and the TUI; the mobile app
cannot load plugin dialogs. The `secrets` skill teaches the agent the safe
commands.

The shared server on port 15001 is OpenCode's managed background service.
`install.sh` provisions its port (`15001`) and hostname (`0.0.0.0`) in
`~/.config/opencode/service.json`; `opencode serve --service` reads both. Each
host generates its own service password there. Clients (`oc`) discover the
registered service and start it on demand, so there is no `--server` flag and no
shared `OPENCODE_PASSWORD`.

`install.sh` also compares what is *running* to what is provisioned. Correct
config is not enough: systemd serves a cached copy of the unit until
`daemon-reload` runs, so a restart alone can relaunch the old argv, and an old
explicit `serve --port 15001` keeps the port. When `opencode service status`
reports an address other than `0.0.0.0:15001`, the installer reloads and restarts the
service on Linux, or restarts the managed service on macOS.

Both platforms bind the server to `0.0.0.0`: the systemd unit on Linux, the
managed service on macOS. Tailnet clients reach `http://<host>:15001` directly,
so `opencode pair` links work as printed. `install.sh` removes any old
`tailscale serve` mapping for 15001; it would contend with the bind for the
node's port. HTTPS certs are only issued on `443`/`8443`/`10000`, and tailnet
traffic is WireGuard-encrypted, so plain HTTP on 15001 is fine. A `0.0.0.0`
bind is also reachable from the LAN; the service password gates it.

Pair a phone or browser with `opencode pair`: it mints a one-time link and QR
for the reachable URLs (`http://<host>:15001/auth/connect/<code>`, plus LAN and
loopback). Links die in 5 minutes and work once; the key the app receives lasts
about 30 days. The 15001 server must be running: the systemd unit on Linux, the
managed service on macOS (`oc` starts it on demand).

If OpenCode v2 is installed after `install.sh`, provision the service once per
machine (or re-run `install.sh`):

```sh
opencode service set port 15001
opencode service set hostname 0.0.0.0
```

On a machine upgrading from the old explicit server, the installer restarts the
unit and that old process dies with it. A foreign listener can still hold 15001;
`install.sh` warns when it does, and the fix is to stop it once:

```sh
pkill -f 'serve --port 15001'
```

`herdr integration install opencode` writes files into `~/.config/opencode`
(`plugins/`, `herdr-opencode/`, `cli.json` entry); those are gitignored. Reinstall
it after a fresh clone.

The local plugins under `config/opencode/plugins/` import bare packages at
runtime (`@opencode/plugin`, `@opencode-ai/plugin`, `opencode-tasks`). Those are
declared in the tracked `config/opencode/package.json`, but `node_modules` is
gitignored, so each machine must run `bun install` in `~/.config/opencode` once.
Without it, `opencode-tasks-v2.ts` fails to load with
`Cannot find package '@opencode/plugin'` and its tools never register.
`install.sh` runs it automatically when `package.json` is newer than
`node_modules`. After installing, restart the shared server (`oc --restart` on
macOS, `systemctl --user restart opencode-server.service` on Linux).

Conversation history is queried with the `opencode-history` skill
(`config/opencode/skills/opencode-history/SKILL.md`). The old `history-search`
plugin was removed: it scanned the multi-GB `opencode.db` inside the server
process and stalled sessions under load. The skill points agents at the same DB
and lets them run their own `sqlite3` queries, or build a smaller indexed copy.

## hop (file transfers across machines)

`shell/shared/hop.sh` defines `hop`; `shell/shared/*.sh` auto-sources on every
platform, so the same command exists on each machine:

```
hop push <src> [dst]   # send to every machine in the peer list
hop pull <src> [dst]   # fetch from the first machine that has it
```

- Peers come from `shell/shared/hop-peers`, one hostname per line. The same
  file is correct everywhere: the local host is skipped at runtime.
- Adding a machine: add its hostname there, commit, pull on the others, then
  `ssh-copy-id <host>` from every existing machine.
- `hop push` prints one line per peer and exits non-zero when any copy fails.
- `hop pull` asks peers in file order and takes the first that has the path.
- `HOP_HOST=<host> hop ...` targets a single machine.
- `~/x` means "x under the home directory of whichever machine holds the
  file" (g4 `/home/afifsohaili`, macOS `/Users/afifsohaili`); absolute paths
  stay literal.
- Without `dst` the copy lands at the same path it came from; with `dst` it
  renames or moves. Directories copy recursively.

Auth rides ssh in every direction, with one separate key for the Mac:

| Direction | Transport | Credential |
| --- | --- | --- |
| Mac -> any Linux peer | OpenSSH on the peer | `~/.ssh/id_ed25519_hex`, a dedicated no-passphrase key |
| Linux -> Mac | macOS Remote Login (OpenSSH) | `~/.ssh/id_ed25519`, installed once with `ssh-copy-id afifs-macbook-pro` |
| Linux -> Linux | OpenSSH on the peer | any key in the agent; install with `ssh-copy-id <host>` |

Mac -> Linux must work without an agent: Hex's capture router calls
`ssh -o BatchMode=yes` from a GUI app, so a passphrase key cannot be unlocked.
`id_ed25519_hex` is separate for that reason, and `Host g4 afifsohailig4` pins
it on the Mac. Tailscale SSH is off on g4 (`sudo tailscale set --ssh=false`):
it owned port 22 and its ACL rejected the Unix user, so plain sshd serves the
tailnet. The Mac cannot serve Tailscale SSH anyway: the server component exists
only on Linux and the Homebrew `tailscaled` variant, not the macOS GUI app.
rsync interops both ways (GNU rsync on g4, Apple `openrsync` on the Mac);
verified with files and directories in both directions.

## Hex Annotate -> g4

Annotate (Hex 3.x, Labs) writes one Scrawl bundle per capture. The bundle is
produced on the Mac and copied to g4 when it is sent to a g4 session.

| Piece | Value |
| --- | --- |
| `capture.folder` (Hex `settings.json`) | `/var/tmp/opencode-hex` on both machines |
| `capture.routing.agentHost` | `g4` |
| `capture.routing.agentOpencode` | `/home/afifsohaili/.opencode/bin/opencode` |
| Mac `~/.ssh/config` | `Host g4 afifsohailig4`: user `afifsohaili`, `id_ed25519_hex`, `IdentitiesOnly yes` |
| g4 `authorized_keys` | the Mac's `hex-agent` key |
| g4 prune | `hex-captures-prune.timer`, daily, 30 days, skips `.pinned` |

Send path: the router tars the light files to the same absolute path on g4
(`mkdir -p` first), posts the prompt through `opencode api` over SSH, then
streams video and `frames-full/` in the background behind a `.media-pending`
marker. The prompt's `Recorded at` path resolves on g4 because both sides use
the same path. `agentOpencode` must be absolute: non-interactive SSH has no
`~/.opencode/bin` on `PATH`.

`agentHost` is global. While it is set, the Mac's Send-to list shows g4's
sessions and no local Mac sessions. Bundle names are unix milliseconds, so
adding Hex on g4 later (same `capture.folder`, no `agentHost`) does not collide.

There is no CLI key for `capture.folder`. Quit Hex, edit
`~/Library/Application Support/hex/settings.json`, relaunch.
`capture.routing` can be set with `hex settings set capture.routing '<json>'`,
but that replaces the whole object.
