# AGENTS.md

Ourboros is a Web UI for rclone. One Go HTTP service manages a loopback `rclone rcd` process and proxies it under `/api/rc/*`; the React app in `frontend/` talks only to the typed Ourboros API, never RC directly. The ship target is the server (browser + Docker/NAS); there is no desktop/GUI shell.

## Commands

Toolchain is Go 1.26 and Node 26 (`mise.toml`). CI pins Go 1.26 and Node 22.22 — react-router's engine floor, and still a 22.x that runs `.ts` files without a flag, which `npm test` relies on. Use the local mise toolchain when they differ. README is partly stale (it still says `task dev:server` and omits some web checks); `dekit.yaml`, `package.json`, CI, and this file are authoritative.

- Dev runner is **dekit**, not `task`: `dekit up` starts the Go API on 127.0.0.1:8080 and Vite on 127.0.0.1:1420 (it runs the frontend install job first, then waits for the API). `dekit` attaches the TUI; `dekit ls`, `dekit down`. `Taskfile.yml` no longer exists.
- Go tests (CI scope): `go test ./internal/... ./cmd/ourboros`
- Single Go test: `go test ./internal/rclone -run TestName`
- A few Go tests use the real rclone binary and `t.Skip` when it is missing; the rest use `httptest`/fakes and need no external services.
- Web checks, in order: `cd frontend && npm run typecheck && npm run lint && npm run format:check && npm test && npm run build` (or `npm run check`). `lint` is oxlint and `format` is oxfmt, not ESLint/Prettier.
- Single web test: `cd frontend && node --test src/lib/format.test.ts` (Node's built-in runner; no framework).
- `npm test` runs co-located `*.test.ts` and covers pure logic only. Runtime imports must stay relative: Node does not resolve the `@/` alias (type-only alias imports are erased and fine). `npm run build` runs `tsc -b` then `vite build`, so it typechecks too.
- Browser dev without dekit: start the API first (`go run ./cmd/ourboros server --data-dir .dev-data`, 127.0.0.1:8080), then `cd frontend && npm run dev` (127.0.0.1:1420, strict port). Vite proxies `/api/...` subpaths and `/health`; exact `/api` is the API-playground page, not the API.
- Docker dev: `docker compose -f docker-compose.dev.yml up` binds 0.0.0.0 and requires `OURBOROS_TOKEN` (default `ourboros-dev-token`).
- Serve built UI from Go: `cd frontend && npm run build`, then `go run ./cmd/ourboros server --webui ./frontend/dist --data-dir .dev-data`. Add `--no-auto-rclone` to skip starting rclone.
- Format Go with `gofmt -w cmd internal`; format web with `npm run format`.
- TypeScript is `verbatimModuleSyntax` + `erasableSyntaxOnly`: use `import type` and avoid enums/namespaces/parameter properties, which cannot be stripped at runtime.

## Frontend UI verification

- Frontend changes are verified by screenshot, not just by typecheck/lint/build/tests. With the app running (`dekit up`, or the API + `cd frontend && npm run dev`), capture screenshots of each affected page/state and present them to the user. The user manually confirms the UI is correct; never report a visual change as verified on your own.

## Layout

- `cmd/ourboros`: entrypoint (`server`, `version`). `internal/cli`: flags/env and `AssertBindHost`. `internal/serve`: startup wiring. `internal/app`: `State` composition plus job-result/history/notification wiring.
- `internal/service`: transport-independent use cases; the only entrypoint for HTTP handlers. It owns cross-store validation, orchestration and event publication.
- `internal/httpapi`: transport only (handlers, SSE, auth/CORS, error mapping). Handlers call `internal/service`; they never hold `app.State` or touch domain stores. `/health` and the exact `/api` page are unauthenticated; `/api/...` is authenticated when a token is set. `internal/core` defines typed errors that this layer maps to status codes (revision conflicts become 409).
- Domains: `internal/rclone` (process supervision, RC client, download/version management), `internal/workspace` (versioned JSON; sync tasks are sync edges, mounts are mount edges; revision-based writes), `internal/history` (bbolt runs at `<data-dir>/ourboros.db`), `internal/jobs` (job store/polling/bwlimit), `internal/mounts`, `internal/scheduler`, `internal/settings`, `internal/persist`, `internal/notify`, `internal/logs` (`<data-dir>/log/ourboros.log`). History and logging degrade to no-op/stderr rather than blocking startup.
- `docs/dev/` is Chinese design docs. `10-设计决策与注意事项.md` has the invariants; `11-打包和发布指南.md` covers release.

- `frontend/src` splits by role, not a `features/` tree:
  - `app/`: lazy route table (`app.tsx`, shared ErrorBoundary) and nav registry (`nav.ts` — sidebar, command palette and document title share it). User sidebar order is localStorage-only (`navigation-preferences-store.ts`), not server settings.
  - `layouts/`: app shell, sidebar/mobile drawer, header, command palette, token gate.
  - `pages/<area>/`: sync (`/tasks`, `/tasks/:taskId`), files, mounts, storages, overview, settings (connection/notifications/navigation/binary/runtime subroutes), api.
  - `components/<area>/`: area UI; `components/ui` is shadcn; `components/common` is cross-area (notably `local-path-field`, whose favorites are workspace local nodes and the home dir from `/api/system/info`).
  - `stores/`: Zustand (`storage-store` holds the workspace snapshot/remotes/home dir; `sync-store`, `runs-store`, `mount-store`, `rclone-store`, navigation preferences).
  - `lib/`: transport plus pure logic (`http/transport.ts`, `client.ts` with `call`/`callQuiet` toasts, `sse.ts`, `sync/`, `files/`, `mounts/`, `local-paths/`, `nav-order.ts`); use `client.ts` rather than raw fetch. Tests sit beside pure modules. i18n locales are `i18n/locales/{en,zh}.json`; add copy to both, `locales.test.ts` enforces key and placeholder parity.

## Build & release

- Release is `release.docker.yml` on `v*` tags or manual dispatch. It reruns the Go/web checks (CI ignores tags), builds the web UI and cross-compiles `cmd/ourboros` for linux/amd64+arm64 with `-X .../internal/version.Version=<tag without v>` (manual builds use `<branch>-<sha>`), stages SHA256-verified rclone from downloads.rclone.org into `dist/`, and pushes `ghcr.io/gsxhnd/ourboros`.
- A tag push also creates a GitHub Release through a separate `contents: write` job. The image is the only release artifact; there is no binary release.
- Root `Dockerfile` never compiles: it copies `dist/web`, `dist/linux/<arch>/ourboros`, `dist/linux/<arch>/rclone` prepared by the workflow, and `.dockerignore` admits only `dist/`. Runtime is alpine + fuse3 (rclone mount needs `fusermount3`; distroless/static cannot mount), non-root uid 65532, binaries outside `/app` because `/app` is the one persistence volume.
- `RCLONE_VERSION` is pinned in the workflow; bump it there, never fetch latest at build time. See `docs/dev/11-打包和发布指南.md`.

## Constraints that are easy to break

- A loopback bind needs no auth; any non-loopback bind requires `--auth-token` / `OURBOROS_TOKEN` (`cli.AssertBindHost`). With a token, `/api/...` requires `Authorization: Bearer` (SSE may use `?access_token=`) and foreign `Origin` is rejected. This is minimal dev/trusted-LAN auth with no TLS — not production security.
- Ourboros spawns RC on `127.0.0.1` only with generated credentials; an explicit `--rclone-url` attaches to a user-owned RC. Never return RC URLs, RC credentials, remote tokens, or `config/dump` to the browser or logs. Browser downloads go through `/api/files/download`.
- Typed API input must validate remote names, relative paths, absolute local paths, operation kind, and sync/mount endpoints. Upload object names are plain names only (no separators, no `..`); the RC target path is constructed server-side.
- `internal/httpapi` must call use cases through `internal/service`; never bypass it to manipulate domain stores. The scheduler is a domain consumer and may use `Workspace`/`Jobs` directly. `internal/service` stays transport-independent (no `net/http`).
- Dangerous operations (`sync`, `move`, `bisync`, delete, purge, mount) must show source, target and impact in the UI before running. A first bisync run needs explicit resync confirmation.
- `workspace.json` and `settings.json` carry a schema version and are written atomically. Sync-task writes use revision-based optimistic concurrency; stale revisions return 409.
- The default data dir is the Ourboros executable's directory (not macOS Application Support, XDG, etc.): settings, workspace, `ourboros.db`, logs and managed rclone versions live there. Docker fixes it with `OURBOROS_DATA_DIR=/app/data`; dekit and `go run` use `--data-dir .dev-data`.
- rclone may be missing: the service must still start, and rclone-dependent operations return a diagnosable not-ready state. Never overwrite a rclone installed by a system package manager; the Docker image bundles the official binary under `/usr/local/bin/rclone`.
- rclone's bandwidth limiter is process-global: `jobs.Store` applies the smallest running task bwlimit via `core/bwlimit` and resets to `off` when none remain. `max_transfer` is per-call through `_config` with `CutoffMode=HARD`.
- An explicit `--webui` path without `index.html` is a startup error. Without the flag, the server runs API-only unless `webui.Discover()` finds a bundled UI.
- Mount is remote → local only; mount options are not passed through from the frontend without platform validation. macOS uses `rclone nfsmount` with a default `--vfs-cache-mode full` (per-mount `vfs_cache_mode` can override); Linux/Docker uses `rclone mount` with fuse3. Mounts are not auto-restored on startup; adding that needs the startup/PID/cleanup design in `docs/dev/10-设计决策与注意事项.md`.
