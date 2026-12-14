---
name: setup-omarchy
description: Provision a fresh or additional Omarchy machine from the afifsohaili dotfiles repo — check the base system, clone, run install.sh, then finish packages, tools, services, per-machine identity, and tailnet peers. Use when setting up a new machine, adding a second Linux box, replacing a laptop, asked to "set up this machine" or "clone g4", or when symlinks drifted after an omarchy update.
---

# Setup Omarchy

Goal: this machine runs the same config as every other one, and carries its own identity.

The repo is the clone. `git clone` plus `install.sh` reproduces config. Packages, tools, services, and identity are built per machine. A disk image copies identity too, and two nodes sharing a tailnet identity break each other.

## End state

Check every box in step 8. Do not stop early.

- [ ] `~/Projects/dotfiles` on `master`, `git status` clean
- [ ] `install.sh` ran; no `warn:` line that still matters
- [ ] links resolve into the repo: `~/.config/{opencode,herdr,nvim}`, `~/.gitconfig`, `~/.config/hypr/bindings.lua`, `~/.config/omarchy/extensions/omarchy-menu.jsonc`, `~/.config/omarchy/hooks/post-update.d/relink-dotfiles`
- [ ] `command -v nvim jq uv go herdr opencode opencode-desktop bun` prints seven paths
- [ ] `opencode service status` reports `0.0.0.0:15001`
- [ ] `hop`, `oc`, `oc-project`, `starship` work in a new login shell
- [ ] `shell/shared/secrets.sh` and `shell/shared/opencode.env` hold this machine's values
- [ ] `tailscale status` shows this host under its own name
- [ ] ntfy: the token publishes to the broker (`curl` with `$OPENCODE_NTFY_TOKEN` to `$OPENCODE_NTFY_SERVER/$OPENCODE_NTFY_TOPIC` returns `200`); the broker host also listens on `127.0.0.1:15002`
- [ ] this hostname is in `shell/shared/hop-peers`, committed and pulled on the other machines

## 1. Inspect

```sh
uname -s; head -3 /etc/os-release; omarchy version
hostname; tailscale status | head -5
ls -d ~/Projects/dotfiles 2>/dev/null
command -v nvim jq uv go herdr opencode bun
```

Completion: you can name which end-state boxes already pass.

If `omarchy` is missing, this is not an Omarchy box. Install Omarchy first, then stop.

If `~/Projects/dotfiles` is already a repo: `git pull --ff-only`, skip step 2.

## 2. Clone

```
git clone git@github.com:afifsohaili/dotfiles.git ~/Projects/dotfiles
cd ~/Projects/dotfiles
git submodule update --init agents/marketing-skills
```

The path is load-bearing: `init.bash` and the shell rc shim hardcode `~/Projects/dotfiles`.

Completion: `test -x ~/Projects/dotfiles/install.sh` exits 0.

## 3. Packages and tools

```
omarchy-pkg-add neovim jq uv opencode-desktop
mise use -g go@latest
yay -S mailpit-bin ntfysh-bin
curl --proto '=https' --tlsv1.2 -fsSL https://herdr.dev/install.sh | sh
```

- `uv` runs the websearch MCP server; `go` builds the herdr plugins.
- `opencode-desktop` is the GUI and pulls the matching `opencode` v2 CLI from the omarchy repo. Do not install opencode from mise: that registry tracks v1 only. Drop an old one with `mise uninstall opencode` so the packaged v2 binary wins.
- `ntfysh-bin` installs `/usr/bin/ntfy`. AUR `ntfy` is a different project.

Completion: `command -v nvim jq uv go herdr opencode opencode-desktop` prints seven paths.

## 4. Install config

```
bash ~/Projects/dotfiles/install.sh --dry-run
bash ~/Projects/dotfiles/install.sh
```

Then the herdr integration:

```
herdr plugin install crierr/herdr-arrange
herdr plugin install abrose/herdr-numbered-workspaces
herdr integration install opencode
```

Order matters: `install.sh` moves a real `~/.config/opencode` aside and links the repo copy. Run the integration first and its files land in the directory that gets moved aside.

Completion: `readlink ~/.config/opencode` points into the repo, and `herdr` lists both plugins.

## 5. Machine identity

Every machine gets its own copy of these. Never bring them over from another machine.

| Value | Where |
| --- | --- |
| git name and email | `~/.gitconfig.user`, prompted by `install.sh` |
| API keys, tokens | `shell/shared/secrets.sh`, 0600 and gitignored |
| ntfy topic, server, shared token | `shell/shared/opencode.env` |
| opencode service password | `~/.config/opencode/service.json`, generated per host |
| ssh host keys, tailnet node | created on first boot |

`opencode.env` for this machine:

```
OPENCODE_NTFY_TOPIC=opencode
OPENCODE_NTFY_SERVER=http://<broker-host>:15002
OPENCODE_NTFY_TOKEN=<the shared token from `ntfy token add afif`>
OPENCODE_NTFY_URL=http://<this-host>.<tailnet>.ts.net:15001
```

The first three are identical on every machine: one broker, one topic for
reports, one token. Only `OPENCODE_NTFY_URL` is per machine.

`OPENCODE_NTFY_URL` is this machine's own MagicDNS name. It is the link a phone opens, so another machine's URL sends the tap to the wrong box.

Completion: both files exist, `stat -c %a shell/shared/secrets.sh` prints `600`, and no value was copied from another machine.

## 6. Services

ntfy on a publisher: nothing to install. The settings from step 5 are the whole
client.

ntfy on the broker host (k12 only), once:

```
# with DOTFILES_NTFY_SERVER=1 in shell/shared/opencode.env
./install.sh
systemctl --user disable --now ntfy-client.service
systemctl --user enable --now ntfy.service
source ~/.bashrc
ntfy user add afif
ntfy access afif opencode rw
ntfy access afif alert rw
ntfy token add afif    # the shared token, pasted into every machine
```

The server must start once before `ntfy user add`; that first start creates `~/.local/share/ntfy/`.

Then:

```
systemctl --user enable --now mailpit.service
systemctl --user daemon-reload
systemctl --user restart opencode-server.service
```

Completion: `ss -ltnp | grep -E ':15001|:15002|:8025'` shows the expected listeners for this role — `:15001` and `:8025` on every host, plus `:15002` on the broker. A publisher with an ntfy listener on `:15002` is a mistake.

## 7. Tailnet and peers

- `tailscale status | head -5` shows this host. Its name must differ from every other machine.
- Add this hostname to `shell/shared/hop-peers`, commit, and pull on the others. Then from each existing machine run `ssh-copy-id <this-host>`.
- `hop push <file> /tmp/` from another machine is the check that fan-out reaches here.
- Hex `capture.routing.agentHost` on the Mac names one target (`g4`). Leave it unless this machine should own captures.

Completion: `hop push` from another machine lands the file at the same path here.

## 8. Verify

```
systemctl --user status opencode-server.service --no-pager
opencode service status
readlink -f ~/.config/hypr/bindings.lua ~/.config/nvim
exec bash -l
type hop oc oc-project starship
```

Every end-state box now passes. If one does not: rerun `install.sh`, then read `~/.local/state/dotfiles/post-update.log` when a link is still wrong.

## Gotchas

- Omarchy rewrites configs with `mv`, which replaces a symlink with a plain file (omarchy#17054). `relink-dotfiles` in `post-update.d` reruns `install.sh` after every update. Keep that link alive.
- `install.sh` restarts `opencode-server` when a link or service setting changed. That kills running sessions, by design.
- `omarchy reinstall configs` resets configs and keeps yours as `.bak.<timestamp>`. Rerun `install.sh` afterwards.
- `herdr integration install opencode` writes gitignored files into `~/.config/opencode`. It is per machine, not in the repo.
- `node_modules` is gitignored. `install.sh` runs `bun install` when `package.json` is newer.
- `hop pull` asks each peer in order and takes the first that has the path. `HOP_HOST=<host> hop ...` targets one machine.
