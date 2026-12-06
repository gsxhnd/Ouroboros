# AGENTS.md

Ourboros is a Web UI for rclone. A Go HTTP service manages a loopback rclone RC process and proxies it under `/api/rc/*`. The React app in `frontend/` talks only to the typed Ourboros API, never to RC directly. The project ships server-only (browser + Docker/NAS); there is no desktop/GUI shell.

## Commands

Go is 1.26 and Node is 24 per `mise.toml`. CI uses Node 22.18 (the first 22.x that runs `.ts` files without a flag, which `npm test` needs), so use the local toolchain from mise when they disagree.

- Go tests (the CI scope): `go test ./internal/... ./cmd/ourboros`
- Single Go test: `go test ./internal/rclone -run TestName`
- Web checks, in this order: `cd frontend && npm run typecheck && npm run lint && npm run format:check && npm test && npm run build` (or just `npm run check`)
- Web build runs `tsc -b` then `vite build`, so it also type-checks. `npm test` runs `*.test.ts` files with Node's built-in runner (Node >= 22.18, no framework). It covers pure logic only. Those modules use relative imports, so the test graph never loads the `@/` alias, React, or i18n.
- Browser dev: `task dev:server` (Go API on 8080 + Vite on 1420 in parallel).
- Server mode in Docker (dev): `docker compose -f docker-compose.dev.yml up` — binds 0.0.0.0 with `OURBOROS_TOKEN` (default `ourboros-dev-token`).
- Release on `v*` tags or manual dispatch: `release.docker.yml` runs the same Go and web checks as CI first (`docker` needs them, since `ci.yml` only listens to branches/PRs), then builds the web UI and `cmd/ourboros` with the tag injected as `-X github.com/gsxhnd/ourboros/internal/version.Version` (`internal/version` defaults to `dev` for local builds), stages rclone from downloads.rclone.org (SHA256SUMS-verified) into `dist/` and pushes `ghcr.io/gsxhnd/ourboros` through the root `Dockerfile`, which only copies `dist/` into an alpine + fuse3 runtime (uid 65532); the server ships only as the image, then publishes a GitHub Release on tag pushes (`gh release create` with API-generated notes plus the image coordinates; a `release` job that only holds `contents: write`). See `docs/dev/11-打包和发布指南.md`.
- Run the API: `go run ./cmd/ourboros server` (127.0.0.1:8080). Add `--no-auto-rclone` to skip starting rclone.
- Run the UI in dev: `cd frontend && npm run dev` (127.0.0.1:1420). Vite proxies `/api` and `/health` to 8080, so start the API first.
- Serve the built UI from Go: `cd frontend && npm run build`, then `go run ./cmd/ourboros server --webui ./frontend/dist`.
- Format Go with `gofmt -w cmd internal`. Format web with `npm run format`.

## Layout

- `cmd/ourboros`: service entrypoint.
- `internal/serve`: startup wiring. `Run` validates the bind host, resolves the web dir, starts app state and rclone, assembles `service.Services`, then starts the HTTP server.
- `internal/service`: transport-independent application use cases. `Services` is the single entry point for HTTP handlers; it owns cross-store validation/orchestration and event publication, and must not import `net/http`.
- `internal/httpapi`: transport-only HTTP handlers, SSE, and error mapping. Handlers decode requests and call `internal/service`; they do not hold `app.State` or access domain stores directly. `internal/rclone`: process supervision, RC client, download/discovery. `internal/workspace`: versioned JSON documents (sync tasks live on sync edges), sync-task CRUD in `tasks.go`, and validation. `internal/history`: bbolt-backed sync run history (default `<data-dir>/ourboros.db`; see `docs/dev/07-数据库设计.md`). `internal/logs`: stderr + file logging (default `<data-dir>/log/ourboros.log`). `internal/mounts`, `internal/scheduler`, `internal/jobs`, `internal/settings`, `internal/persist`: supporting state. `internal/notify`: fire-and-forget webhook sender for job outcomes (config lives in the settings document's `notifications` block; delivery is wired in `internal/app/job_result.go`).
- `frontend/src`: React app with react-router. Screens, UI, and state are split by role, not by a `features/` tree.
  - `app/`: route table (`app.tsx` — all pages are lazy-loaded chunks with Suspense fallbacks in the shells, and a shared ErrorBoundary for stale-chunk failures; the browser tab title syncs from the nav registry), `nav.ts` (sidebar and command palette share one registry: groups, paths, label keys, icons), `providers/theme-provider.tsx` (also syncs the `theme-color` meta).
  - `layouts/`: app chrome. `app-shell.tsx` is the layout route (wide-screen resizable sidebar vs. the mobile drawer in `mobile-sidebar.tsx`) with `app-header.tsx` + `sidebar.tsx` around an `<Outlet />`. `command-palette.tsx` and `token-gate.tsx` (server-mode token entry) live here too.
  - `pages/<area>/`: route screens. `sync/` (`/tasks`, `/tasks/:taskId`), `files/`, `mounts/`, `storages/`, `overview/`, `settings/` (layout plus `sections.tsx` and `binary-section.tsx`), and `api/`.
  - `components/<area>/`: UI for that area (`sync/`, `files/`, `mounts/`, `storages/` including `remote-form/`, `overview/`, `api/`). `components/ui/` is shadcn. `components/common/` holds widgets used by more than one area (`select-field`, `switch-field`, `notes`, `status-chip`, `page-header`, `confirm-name-dialog`, `endpoint-pair`, `stacked-list`, `local-path-field` — the shared local path input whose favorites are the Storage page's local workspace nodes, plus the server home dir from `/api/system/info`). `components/charts/` and `components/motion/` are shared too. Dialogs are reserved for forms (task dialog, remote form) and dangerous-operation confirmations (`confirm-name-dialog.tsx`).
  - `stores/`: Zustand state (`storage-store.ts` — workspace snapshot, remotes, and the home dir used by `local-path-field`; `sync-store.ts`, `runs-store.ts`, `mount-store.ts`, `rclone-store.ts`). `hooks/` holds `use-settings.ts` and `use-workspace.ts`.
  - `lib/`: `http/` (`transport.ts` raw fetch + auth header, `sse.ts` EventSource, `client.ts` `call`/`callQuiet` with toasts and error mapping), `format.ts`, `paths.ts`, `platform.ts`, `auth.ts`, `types.ts`, plus area logic that is not a component or a store (`sync/labels.ts`, `sync/task-form-model.ts`, `sync/speed-samples.ts`, `files/file-paths.ts`, `api/endpoints.ts`, `api/request-utils.ts`).
  - The i18n locale files are `frontend/src/i18n/locales/{en,zh}.json`.
- `Taskfile.yml`: browser/API dev tasks only (`install:frontend:deps`, `build:frontend`, `dev:api`, `dev:web`, `dev:server`).
- Root `Dockerfile` + `.dockerignore`: the server image. The Dockerfile never compiles anything; it copies prebuilt `dist/` (`web/`, `linux/<arch>/ourboros`, `linux/<arch>/rclone`) and `.dockerignore` lets nothing else into the context, so builds happen in the workflow, not in `docker build`. The runtime base must ship `fusermount3` (alpine + fuse3): rclone mount has no direct-mount fallback, so distroless/static cannot mount.
- `docs/dev/` holds the design docs, written in Chinese. `10-设计决策与注意事项.md` lists the rules below in full, and `11-打包和发布指南.md` covers release.

## Constraints that are easy to break

- The server binds loopback without authentication. Non-loopback binds (Docker, NAS) require `--auth-token` / `OURBOROS_TOKEN`; with a token set, every `/api` request must present it (`Authorization: Bearer`, or `?access_token=` for SSE), and foreign `Origin` headers are rejected. This is minimal auth for development exposure — do not treat it as production security; TLS is still missing (`cli.AssertBindHost`).
- RC binds only to 127.0.0.1. Never return RC URLs, RC credentials, remote tokens, or `config/dump` to the browser or the logs.
- Typed API input must validate remote names, relative paths, absolute local paths, operation kind, and sync/mount endpoints. File upload object names are plain names only (no separators, no `..`); the RC target path is constructed server-side.
- Bridge layers (`internal/httpapi`) call use cases through `internal/service`; do not bypass it to manipulate domain stores. The scheduler is a domain consumer and may continue using `Workspace`/`Jobs` directly. `internal/service` stays transport-independent (no `net/http`).
- Dangerous operations (`sync`, `move`, `bisync`, delete, purge, mount) must show source, target, and impact in the UI before running. Two-way sync (bisync) needs an explicit resync confirmation on its first run.
- Workspace and settings JSON carry a schema version and are written atomically. Sync-task writes use revision-based optimistic concurrency, and conflicts return 409.
- rclone may be missing. The service must still start, and rclone-dependent operations return a diagnosable not-ready state. Never overwrite an rclone installed by a system package manager. The Docker image sidesteps this by installing the official zip under `/usr/local/bin/rclone` instead of a distro package; bump `RCLONE_VERSION` in `.github/workflows/release.docker.yml`, never by fetching "latest" at build time.
- rclone's bandwidth limiter is process-global: `jobs.Store` applies the smallest bwlimit among running tasks via `core/bwlimit` and resets to `off` when none remain. `max_transfer` is per-call through `_config` with `CutoffMode=HARD`.
- An explicit `--webui` path without `index.html` is a startup error. Without the flag, the server runs in API-only mode.
- Mount is remote → local only. Mount options are not passed through from the frontend without platform validation.
- Auto-restore of mounts is off by default. Turning it on needs the startup, PID, and cleanup work described in `docs/dev/10-设计决策与注意事项.md`.
