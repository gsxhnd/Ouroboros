# Ourboros

Ourboros 是 rclone 的 Web UI：托管或连接 rclone RC，在浏览器里浏览 remote、管理传输。服务是一个 Go 进程，纯 HTTP 服务，适合浏览器访问与 Docker / NAS 部署；发布物是 Docker 镜像（linux/amd64 + linux/arm64，内置经 SHA256 校验的官方 rclone），不提供二进制包。

## 开发

工具链：Go 1.26、Node 24（见 `mise.toml`）。

```bash
# 浏览器开发：先装前端依赖，Go API(8080) 就绪后起 Vite(1420)，并行运行
dekit up      # 后台启动；dekit 开 TUI，dekit ls 看状态，dekit down 停止
```

浏览器开发打开 `http://127.0.0.1:1420`（Vite 会把 `/api` 和 `/health` 代理到 8080）。开发进程编排见 `dekit.yaml`。

只跑 API：

```bash
go run ./cmd/ourboros server --data-dir ./.dev-data
```

生产环境同时托管 UI（开发阶段可以先不构建）：

```bash
cd frontend && npm run build
go run ./cmd/ourboros server --webui ./frontend/dist --data-dir ./.dev-data
```

> 数据目录默认是 `ourboros` 可执行文件所在目录（settings.json、workspace.json、`ourboros.db`、日志和托管的 rclone 版本都在这里），不是 macOS Application Support 等桌面应用目录。Docker 镜像通过 `OURBOROS_DATA_DIR=/app/data` 显式固定到持久卷；`go run` 时请像上面一样传 `--data-dir`，避免数据写进 Go 构建缓存。

## Docker（server 模式）开发环境用 compose 直接跑源码：

```bash
OURBOROS_TOKEN=your-token docker compose -f docker-compose.dev.yml up
```

服务绑定 `0.0.0.0`（端口映射需要），因此必须配置 token：浏览器首次打开时在令牌输入门里粘贴同一个值。宿主机上配合 `cd frontend && npm run dev` 即可在浏览器里开发、后端跑在容器里；容器内没有 rclone 时服务照常启动，rclone 相关操作返回未就绪状态。

发布镜像由 GitHub Actions 构建：`.github/workflows/release.docker.yml` 在 tag 推送（`v*`）或手动触发时先跑 Go 与前端检查，再编译前端与 Go 服务（tag 里的版本号通过 `-ldflags -X` 注入，`ourboros version` 与 `/api/system/info` 都读它）、从官网 `downloads.rclone.org` 下载 rclone 并用同目录的 `SHA256SUMS` 校验，再推送 `ghcr.io/gsxhnd/ourboros`（`linux/amd64` + `linux/arm64`）；tag 推送成功后还会建一条 GitHub Release，正文自动生成并附上 `docker pull` 坐标。根目录 `Dockerfile` 不做任何编译，只把 `dist/` 下的产物装进镜像：

```text
dist/web                      frontend 的 npm run build 输出
dist/linux/<arch>/ourboros   go build ./cmd/ourboros（CGO_ENABLED=0）
dist/linux/<arch>/rclone     官网发布包里的二进制（已校验）
```

本地复现：按同样布局准备好 `dist/`（步骤与 `docker` job 一致），然后 `docker build -t ourboros .`。

运行：

```bash
docker run -d --name ourboros -p 8080:8080 \
  -e OURBOROS_TOKEN=your-token \
  -v ourboros-app:/app \
  ghcr.io/gsxhnd/ourboros:latest
```

- 浏览器打开 `http://127.0.0.1:8080`，在令牌输入门里粘贴同一个 token；没有 token 时服务拒绝启动。
- 工作目录是 `/app`，也是唯一需要持久化的目录，挂一个卷即可：

  | 路径 | 内容 |
  |------|------|
  | `/app/data` | 工作区、设置、运行历史、托管的 rclone 版本 |
  | `/app/logs` | 进程日志 `ourboros.log` |
  | `/app/rclone.conf` | rclone 配置；可以直接把自己现成的配置文件挂到这里 |

- 程序本身在 `/app` 之外（`/usr/local/bin/ourboros`、`/usr/local/bin/rclone`、`/usr/local/share/ourboros/web`），所以把 `/app` 整个绑定挂载不会遮住程序。
- 镜像以非 root 用户（uid/gid 65532）运行。命名卷会自动带上正确的属主；绑定宿主机目录时需要保证该目录对这个用户可写，或用 `--user` 指定其他 uid。
- 换端口直接覆盖 CMD：`docker run ourboros --host 0.0.0.0 --port 9090`。
- 时区用 `-e TZ=Asia/Shanghai` 设置，同步任务的 cron 调度按此时区运行。
- `/mounts` 挂载功能在 Linux/Docker 里需要 FUSE：`--privileged`，或 `--cap-add SYS_ADMIN --device /dev/fuse`；挂载点必须是容器内可见的目录（通常是绑定挂载进来的）。macOS 本机运行时不走 FUSE，而是使用 `rclone nfsmount` 和系统自带 NFS 客户端，默认 `--vfs-cache-mode full`（可在挂载对话框里覆盖）。
- 升级 rclone：改 `release.docker.yml` 里的 `RCLONE_VERSION`，不要在构建时拉 latest。

## 常用参数

| 参数 | 说明 |
|------|------|
| `--host` / `--port` | HTTP 监听地址，默认 `127.0.0.1:8080`；非回环地址必须配置 `--auth-token` |
| `--auth-token` | 非回环绑定的访问令牌（env `OURBOROS_TOKEN`）；配置后所有 `/api` 请求需携带 Bearer token |
| `--webui` / `--web-dir` | 静态 UI 目录；也可用 `OURBOROS_WEB_DIR`。显式指定但缺少 `index.html` 时拒绝启动 |
| `--data-dir` | 工作区、设置、运行历史与日志目录；默认是可执行文件所在目录（env `OURBOROS_DATA_DIR`） |
| `--rclone-bin` | rclone 可执行文件，默认 `rclone` |
| `--rclone-url` | 连接到已有 RC，而不是启动 `rclone rcd` |
| `--rclone-config` | `rclone.conf` 路径 |
| `--no-auto-rclone` | 启动时不自动拉起 / 连接 rclone |

rclone RC 只绑在 `127.0.0.1` 上，由 Ourboros 代理 `/api/rc/*`，浏览器不直接访问 RC。token 鉴权是面向开发与可信内网的最小实现，对外发布仍需 TLS。

## 测试

```bash
go test ./internal/... ./cmd/ourboros
cd frontend && npm run check   # typecheck + lint + format:check + test + build
```
