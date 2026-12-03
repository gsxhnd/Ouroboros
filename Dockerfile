# syntax=docker/dockerfile:1

# Ourboros server 镜像：只负责把构建好的产物装进运行时镜像，本身不做任何编译。
#
# 构建上下文只认 dist/，由 .github/workflows/release.docker.yml 准备：
#   dist/web/                   frontend 的 npm run build 输出
#   dist/linux/<arch>/ourboros  go build ./cmd/ourboros（CGO_ENABLED=0）
#   dist/linux/<arch>/rclone    官网 downloads.rclone.org 发布包里的二进制，
#                               已按同目录 SHA256SUMS 校验
# <arch> 为 amd64 / arm64，与 BuildKit 的 TARGETARCH 一致。
#
# 本地复现：按上面的布局准备好 dist/，然后
#   docker build -t ourboros .
#   docker buildx build --platform linux/amd64,linux/arm64 -t ourboros .
#
# 运行时基础镜像用 alpine 而不是 distroless/static：rclone mount 依赖
# fusermount3（bazil.org/fuse 没有不经它直接 mount 的回退路径），/mounts 页面
# 要在容器里可用就必须带上它。

ARG ALPINE_IMAGE=alpine:3.22

FROM ${ALPINE_IMAGE}
ARG TARGETARCH
LABEL org.opencontainers.image.title="ourboros" \
      org.opencontainers.image.description="A Web UI for rclone (server mode, rclone bundled)" \
      org.opencontainers.image.source="https://github.com/gsxhnd/Ourboros" \
      org.opencontainers.image.licenses="MIT"
# fuse3 提供 fusermount3；user_allow_other 让非 root 的 FUSE 挂载可以用 --allow-other。
# tzdata 让 TZ=Asia/Shanghai 这类设置对调度器的 cron 表达式生效。
RUN apk add --no-cache ca-certificates fuse3 tzdata \
    && echo "user_allow_other" >> /etc/fuse.conf \
    && addgroup -g 65532 -S ourboros \
    && adduser -u 65532 -S -D -H -h /app -G ourboros -s /sbin/nologin ourboros \
    && mkdir -p /app/data /app/logs \
    && touch /app/rclone.conf \
    && chown -R ourboros:ourboros /app
# 程序放在 /app 之外：/app 整个目录是挂载点（命名卷或绑定挂载），放在里面的
# 二进制会被宿主机目录遮住。二进制和 UI 保持 root 所有，运行用户只读可执行。
COPY dist/linux/${TARGETARCH}/ourboros /usr/local/bin/ourboros
COPY dist/linux/${TARGETARCH}/rclone /usr/local/bin/rclone
# /usr/local/bin/ourboros 旁边的 ../share/ourboros/web 也是 webui.Discover() 的
# 内置候选位置；这里仍用 ENV 显式指定，缺失时拒绝启动而不是退化成 API-only。
COPY dist/web/ /usr/local/share/ourboros/web/
# 运行时布局，一个 /app 卷搞定持久化：
#   /app/data         工作区 / 设置 / 运行历史 / 托管的 rclone 版本
#   /app/logs         进程日志 ourboros.log
#   /app/rclone.conf  rclone 配置。RCLONE_CONFIG 是 Ourboros 自己的环境变量，
#                     会以 --config 传给 rclone rcd / mount，并在设置页锁定该路径
ENV OURBOROS_DATA_DIR=/app/data \
    OURBOROS_LOG_DIR=/app/logs \
    OURBOROS_WEB_DIR=/usr/local/share/ourboros/web \
    RCLONE_CONFIG=/app/rclone.conf \
    HOME=/app
WORKDIR /app
EXPOSE 8080
USER ourboros
# 容器内必须绑定 0.0.0.0 才能被端口映射访问；非回环绑定要求 OURBOROS_TOKEN，
# 未设置时服务会拒绝启动（可诊断的启动错误）。监听参数放在 CMD 里，可直接覆盖：
#   docker run ourboros --host 0.0.0.0 --port 9090
ENTRYPOINT ["/usr/local/bin/ourboros", "server"]
CMD ["--host", "0.0.0.0", "--port", "8080"]
