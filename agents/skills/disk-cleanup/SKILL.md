---
name: disk-cleanup
description: "Audit and free SSD space by removing regenerable junk: dependency folders in stale projects (node_modules, vendor, .venv, target, build, dist), old git worktrees, app and dev caches, Docker images, installers, and trash. Use when the user says the disk is full, asks to free up space, clean up the Mac or Linux machine, clean old projects, prune worktrees, remove node_modules or vendor, or asks what can be deleted. Runs mole on macOS."
---

# Disk cleanup

Audit first. Delete only what the user approves.

## Workflow

1. **Scan.** Run `bash scripts/scan.sh`. Roots default to the parent directories `~/Work ~/Tiga ~/Projects`; pass different parent directories as args. `DAYS` sets the staleness window, default 60. A full scan takes 1-3 minutes.
2. **Report.** Show the stale-project, worktree, cache, and Docker tables. State the total reclaimable.
3. **Check** every candidate against the safety list below.
4. **Propose** one table: item, size, tier, what it costs to restore, risk.
5. **Delete** approved rows only, one path at a time.
6. **Verify.** Run `df -h /` before and after. Report freed bytes as before-free minus after-free.

## What counts as stale

- No commit and no source edit for `DAYS` days. `scan.sh` prints the age per project.
- `DIRTY` means uncommitted changes. `UNPUSHED` means commits missing upstream.
- Either is acceptable when deleting dependency folders. Neither is acceptable when deleting a worktree.
- Age is a proxy, not proof. Confirm with `git -C <path> log -1 --format=%cs` before anything irreversible.
- Never delete the project directory itself unless the user asks for it. This skill removes artifacts, not repos.

## Tiers

| Tier | Contents | Rule |
|---|---|---|
| 0 Safe | App and browser caches, brew/npm/pnpm/bun/uv caches, installer files, trash, dangling Docker images, Xcode DerivedData | Delete after approval. Costs a re-download or a rebuild. |
| 1 Regenerable | Project dependency folders and build output | Only when the project is stale, a lockfile exists, and nothing is running. |
| 2 Worktrees | Worktree directories no longer in use | Only when the worktree is clean, merged or abandoned, and its branch has no unpushed commits. |
| 3 Ask | Docker volumes, simulators, Android SDK, whisper models, `~/Downloads`, project folders | Name what breaks and wait for an explicit yes. |

## Dependency folders

Delete these only for stale projects. Restore with the lockfile.

| Stack | Delete | Restore |
|---|---|---|
| Node/Bun | `node_modules`, `.next`, `.nuxt`, `.output`, `.svelte-kit`, `.turbo`, `.parcel-cache`, `dist`, `build` | `npm ci` / `pnpm install --frozen-lockfile` / `bun install --frozen-lockfile` |
| Laravel/PHP | `vendor` | `composer install --no-interaction` |
| Python | `.venv`, `__pycache__`, `.pytest_cache`, `.mypy_cache` | `uv sync` / `python -m venv .venv && pip install -r requirements.txt` |
| Rust | `target` | `cargo build` |
| Go | `vendor` (only if vendored on purpose) | `go mod vendor` |
| Java/Kotlin | `build`, `.gradle` | `./gradlew build` |
| Flutter/Dart | `.dart_tool`, `build` | `flutter pub get` |
| Ruby | `vendor/bundle` | `bundle install` |
| iOS | `Pods` | `pod install` |
| Terraform | `.terraform` | `terraform init` |

More stacks and exact markers: `references/targets.md`.

`scan.sh` also reports `dist`, `build`, and `out` in stacks that commit them. Check the repo before deleting those; if `git ls-files <dir>` returns files, it is tracked and must stay.

## Safety checks

Run all of these before a delete. A failed check means skip the item and say why.

- Path is under an approved root or a known cache path. Never `$HOME`, `/`, or a bare glob.
- Quote the path: `rm -rf -- "<path>"`. No `sudo`.
- No process is using it: `pgrep -fl "<project>"`, and no dev server on its port.
- A lockfile exists, so the folder can be rebuilt exactly.
- Keep `.env*`, `.git`, `storage/`, `database/`, `*.sqlite`, `*.dump`, `public/uploads`, and any user files.
- If the path is a symlink, delete the link, not its target.

## Worktrees

```bash
git -C <repo> worktree list --porcelain
git -C <worktree> status --porcelain          # must be empty
git -C <worktree> log @{u}.. --oneline        # must be empty
git -C <repo> worktree remove <path>          # refuses when dirty
git -C <repo> worktree prune                  # drops records for deleted dirs
```

`git worktree remove` is safer than `rm -rf`: it refuses to destroy uncommitted work. Use `rm -rf` only after `prune` has already dropped the record and the directory is orphaned.

For worktrees with unpushed commits, ask first. Then either push the branch or confirm the work is disposable.

## Mole (macOS)

`mole` is installed as `mole`, aliased `mo`. It covers app caches, installers, and project artifacts. Always dry-run first.

| Command | What it frees | Notes |
|---|---|---|
| `mole clean --dry-run` then `mole clean` | App and browser caches | Respects `~/.config/mole/whitelist` |
| `mole purge --dry-run` then `mole purge` | Project artifacts in configured paths | `~/.config/mole/purge_paths` already includes `~/Projects` and `~/Tiga` |
| `mole installer --dry-run` then `mole installer` | Old DMG/PKG installers | Safe |
| `mole slim --dry-run` then `mole slim` | Intel slices from universal apps | Breaks Rosetta-only apps |
| `mole analyze` | Interactive disk map | Use when the tables miss something |
| `mole optimize` | Refreshes caches and services | Little space; not a cleanup |

`mole purge` may already delete some dependency folders. Run `scan.sh` first, and do not double-count in the report.

## Other space to check

`scan.sh` lists the big ones. Beyond it, look at:

- `~/Library/Caches` (Chrome, Edge, Electron updaters). Mole covers these.
- `~/Library/Caches/ms-playwright` — `npx playwright uninstall --all`.
- `~/.gradle` and `~/Library/Android/sdk` — only if Android work is not planned.
- `~/Library/Developer/CoreSimulator` — `xcrun simctl delete unavailable`.
- Docker: `docker system prune`, `docker builder prune -af`, `docker image prune -a`. Volumes are data: ask.
- `~/Downloads` and trash. List files above 200 MB; never bulk delete.
- Time Machine local snapshots: `tmutil listlocalsnapshots /`.

Linux equivalents, package caches, and download-model caches: `references/system.md`.

## Report

```markdown
Freed 12.4 GB (free 94 GB -> 106 GB)

| Item | Size | Action | Restore |
|---|---|---|---|
| ~/Projects/old-app/node_modules | 1.2 GB | removed | pnpm install |
| ~/Tiga/projexn/.worktrees/billing-c2 | 2.2 GB | worktree removed | git worktree add |
| Docker dangling images | 1.3 GB | pruned | pull again |
```

Then list what was skipped and why (dirty worktree, running process, tracked directory).
