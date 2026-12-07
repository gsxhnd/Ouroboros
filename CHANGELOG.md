# 更新日志

本项目不单独维护二进制发布包；所有版本以 Docker 镜像 `ghcr.io/gsxhnd/ourboros` 发布。

## v0.0.1 - 2026-12-07

首个公开版本。

### 服务

- Go HTTP 服务托管（或连接）`rclone rcd`，按调用代理 `/api/rc/*`；浏览器只访问 Ourboros 类型化 API，不直接接触 RC。
- rclone 可缺失启动：服务照常运行，rclone 相关操作返回可诊断的未就绪状态；支持系统 PATH / 自定义路径 / 托管版本（官方下载 + SHA256 校验）。
- 工作区与设置为带 schema 版本的 JSON，原子写入；同步任务写入采用 revision 乐观并发，冲突返回 409。
- 非回环绑定要求访问令牌（`--auth-token` / `OURBOROS_TOKEN`），外部 Origin 被拒绝。

### 同步任务

- 单向 `copy` / `move` / `sync` 与双向 `bisync`（首次运行需显式 resync 确认）。
- 限速通过进程全局 `core/bwlimit`（并发任务取最小值），单次大小上限通过 `_config` MaxTransfer + HARD 并由轮询器兜底。
- 过滤器（包含/排除/大小）、运行参数（并行度、删除保护、比较策略）任务级覆盖。
- 计划执行：每小时 / 每天 / 每周 / 每月 / 单次（指定时刻，触发一次后自动停用）/ 自定义 cron，时间可精确到秒，支持 IANA 时区。
- 运行历史（bbolt）、进度 SSE 推送、webhook 通知、取消与超时保护。

### 文件与挂载

- 文件浏览：目录浏览、新建目录、复制 / 移动 / 重命名 / 删除 / purge、多文件流式上传、单文件流式下载。
- 挂载：remote → local 单向挂载，状态与退出码诊断；默认不在启动时自动恢复挂载。

### 发布产物

- Docker 镜像 `ghcr.io/gsxhnd/ourboros`（linux/amd64 + linux/arm64），alpine + fuse3 运行时，非 root（uid 65532）。
- 镜像内置从 downloads.rclone.org 下载并经 `SHA256SUMS` 校验的官方 rclone；`RCLONE_VERSION` 在 workflow 中固定。

### 已知限制

- token 鉴权是面向开发与可信内网的最小实现：**无 TLS**，不支持多用户，不建议直接暴露公网。
- 挂载不会在服务重启后自动恢复。
- 主 chunk 体积偏大（约 736 kB / gzip 241 kB），首屏加载可再优化。
