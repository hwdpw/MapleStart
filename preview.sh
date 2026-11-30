#!/usr/bin/env bash
set -euo pipefail

# MapleStart 本地预览一键脚本。
# 优先用 Docker 里的 nginx（和服务器同款、环境隔离）；
# 如果 Docker 镜像拉不下来（例如 daemon 没配代理），自动回退到 Python 内置服务器，零下载。

cd "$(dirname "${BASH_SOURCE[0]}")"
PORT="${PORT:-8080}"

if docker compose version >/dev/null 2>&1 &&
   docker info >/dev/null 2>&1 &&
   docker image inspect nginx:alpine >/dev/null 2>&1; then
  if err="$(docker compose up -d 2>&1)"; then
    echo "OK: nginx 预览已启动 -> http://localhost:$PORT"
    echo "关闭：docker compose down"
    exit 0
  fi
  docker compose down >/dev/null 2>&1 || true
  echo "Docker nginx 启动失败，回退到 Python 内置服务器。"
  echo "原因：${err##*$'\n'}"
fi

# 只把静态文件复制到临时目录，避免把 .git 暴露给 HTTP 服务。
STAGE=/tmp/opencode/maplestart-preview
mkdir -p "$STAGE"
cp -f index.html "$STAGE/index.html"
for d in css js img; do
  rm -rf "$STAGE/$d"
  cp -r "$d" "$STAGE/$d"
done

echo "OK: Python 预览已启动 -> http://localhost:$PORT"
echo "停止：按 Ctrl-C"
exec python3 -m http.server "$PORT" --bind 127.0.0.1 --directory "$STAGE"
