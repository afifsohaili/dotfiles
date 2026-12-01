# System caches and global stores

Check sizes first. Delete a path only when the user approves. Restore cost is listed so the user can decide.

## macOS

| Path or command | Typical size | Restore cost | Risk |
|---|---|---|---|
| `mole clean --dry-run` then `mole clean` | Several GB | Re-downloads caches | Respects `~/.config/mole/whitelist` |
| `mole purge --dry-run` then `mole purge` | Several GB | Reinstalls project deps | Scans `~/Projects`, `~/Tiga` and other configured roots |
| `mole installer --dry-run` then `mole installer` | Hundreds of MB | Re-download installers | None |
| `brew cleanup --prune=all` | Hundreds of MB | Re-downloads formulae | None |
| `npm cache clean --force` | ~1 GB | Re-downloads packages | None |
| `pnpm store prune` | ~1 GB | Re-downloads unreferenced packages | Keeps referenced packages |
| `bun pm cache rm` | ~1 GB | Re-downloads packages | None |
| `uv cache clean` | Hundreds of MB | Re-downloads wheels | None |
| `pip cache purge` | Hundreds of MB | Re-downloads wheels | Use the venv's pip |
| `gem cleanup` | Tens of MB | Reinstalls old gems | Only removes old versions |
| `~/Library/Caches/ms-playwright` or `npx playwright uninstall --all` | ~2 GB | `npx playwright install` | Breaks e2e until reinstalled |
| `~/Library/Developer/CoreSimulator/Devices` | Several GB | Recreates simulators | Use `xcrun simctl delete unavailable` first |
| `~/Library/Developer/Xcode/DerivedData` | Several GB | Rebuild | None |
| `~/Library/Developer/Xcode/iOS DeviceSupport` | Several GB | Re-copy on next device connect | Ask first |
| `~/Library/Application Support/MobileSync/Backup` | Several GB | Cannot restore | Ask; it is user data |
| `~/.gradle/caches` | ~10 GB | Re-downloads dependencies | Breaks offline Android builds |
| `~/Library/Android/sdk` | ~10 GB | Re-download SDK | Only if Android work is not planned |
| `~/Library/Android/avd` | Several GB | Recreate emulators | Emulator data is lost |
| `~/.cache/whisper` | ~4 GB | Re-downloads models | Models are public; check which are still used |
| `~/.cache/huggingface` | Varies | Re-downloads models | May hold gated models |
| `~/.cache/*` | Several GB | Varies per app | Never delete the whole directory; go app by app |
| `~/.Trash` | Varies | Permanent | Ask before emptying |
| `~/Downloads` | Varies | Re-download | List large files, never bulk delete |

Docker:

| Command | Frees | Risk |
|---|---|---|
| `docker system df` | nothing; reports usage | None |
| `docker system prune` | stopped containers, unused networks, dangling images | Safe |
| `docker builder prune -af` | build cache | Safe |
| `docker image prune -a` | all unused images | Re-pull needed |
| `docker volume prune` | unused volumes | Data loss. Ask first. |

Time Machine local snapshots can hold tens of GB:

```bash
tmutil listlocalsnapshots /
tmutil deletelocalsnapshots <com.apple.TimeMachine.YYYY-MM-DD-HHMMSS.local>
```

## Linux

| Command or path | Restore cost |
|---|---|
| `journalctl --vacuum-size=500M` | Logs dropped |
| `apt clean` / `dnf clean all` / `pacman -Sc` | Re-download packages |
| `~/.cache` (per app) | Varies |
| `docker system prune -a` | Re-pull images |
| `nix-collect-garbage -d` | Rebuild |
| `flatpak uninstall --unused` | Reinstall |
| `snap set system refresh.retain=2` | Keeps two old revisions |

## Order of operations

Start with tier 0 and the largest single item. Re-run `df -h /` after each batch so the user sees progress, and stop when the user's target is met.
