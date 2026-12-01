# Dependency folders by stack

Use the marker file to identify the stack, then delete only the folders listed. All entries are regenerable from the repo plus the lockfile.

| Stack | Marker | Delete | Restore | Gotchas |
|---|---|---|---|---|
| npm | `package-lock.json` | `node_modules`, `.next`, `.nuxt`, `.output`, `.svelte-kit`, `.turbo`, `.parcel-cache`, `dist`, `build` | `npm ci` | `dist`/`build` may be tracked by the repo; check `git ls-files` |
| pnpm | `pnpm-lock.yaml` | same, plus `apps/*/node_modules`, `packages/*/node_modules` | `pnpm install --frozen-lockfile` | Store is global; `pnpm store prune` only drops unreferenced packages |
| yarn | `yarn.lock` | same | `yarn install --frozen-lockfile` | Yarn Berry uses `.yarn/cache`; keep it unless the lockfile is present |
| Bun | `bun.lock` or `bun.lockb` | same | `bun install --frozen-lockfile` | Workspace deps can sit at every package root |
| Composer | `composer.json` + `composer.lock` | `vendor` | `composer install --no-interaction` | Platform PHP version must match; keep `composer.lock` |
| Laravel extras | `artisan` | `bootstrap/cache/*.php`, `storage/framework/cache/data/*`, `storage/framework/views/*` | `php artisan optimize:clear` | Never delete `storage/app`, `storage/logs/*.log` is optional, `public/storage` is a symlink |
| uv | `uv.lock` | `.venv` | `uv sync` | `UV_CACHE_DIR` is global, not in the project |
| Poetry | `poetry.lock` | `.venv` | `poetry install` | |
| pip/venv | `requirements.txt` | `.venv`, `venv` | `python -m venv .venv && pip install -r requirements.txt` | |
| pytest/mypy | `pyproject.toml` | `.pytest_cache`, `.mypy_cache`, `__pycache__` | recreated on next run | Repo-wide `find -name __pycache__` is safe |
| Cargo | `Cargo.toml` | `target` | `cargo build` | `~/.cargo/registry` is global; `cargo cache` is not a stock command |
| Go | `go.mod` | `vendor` only if vendored | `go mod vendor` | Build cache: `go clean -cache` (global) |
| Gradle | `build.gradle*`, `gradlew` | `build`, project `.gradle` | `./gradlew build` | `~/.gradle/caches` is global and large |
| Maven | `pom.xml` | `target` | `mvn package` | `~/.m2/repository` is global |
| Flutter | `pubspec.yaml` | `.dart_tool`, `build` | `flutter pub get` | `~/.pub-cache` is global |
| Elixir | `mix.exs` | `deps`, `_build` | `mix deps.get && mix compile` | |
| Ruby | `Gemfile` | `vendor/bundle`, `.bundle` (only if vendored) | `bundle install` | System gems are not in the project |
| CocoaPods | `Podfile` | `Pods` | `pod install` | Keep `Podfile.lock` |
| SwiftPM | `Package.swift` | `.build` | `swift build` | |
| Terraform | `*.tf` | `.terraform` | `terraform init` | Keep state files: `*.tfstate*` |
| Next.js | `next.config.*` | `.next`, `out` | `next build` | `out` only for static export |

## Monorepos

`scan.sh` searches four levels down, so `apps/web/node_modules` is counted against the root repo. Delete from the root after checking each workspace has a lockfile at the repo root.

## When not to delete

- No lockfile and no vendoring decision. The folder cannot be rebuilt exactly.
- The directory is tracked: `git -C <repo> ls-files --error-unmatch <dir>` succeeds.
- A dev server, watcher, or test run is using it.
- The project lives on an external or network volume that is slow to reinstall.

## Global package caches

Clearing these is separate from project folders; see `system.md`.
