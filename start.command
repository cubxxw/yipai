#!/bin/zsh
set -eu
cd "$(dirname "$0")"
export PATH="$HOME/.local/bin:/opt/homebrew/bin:/usr/local/bin:$PATH"
export PORT=54808
url="http://127.0.0.1:$PORT/"
if curl -fsS "$url" 2>/dev/null | grep -q '一拍 ·'; then
  open "$url"
  exit
fi
if [[ ! -f dist/wechat/web/mini.html ]]; then
  if [[ ! -d node_modules/miniprogram-compiler || ! -d node_modules/esbuild || ! -d node_modules/qrcode ]]; then
    npm ci --include=dev
  fi
  npm run build
elif [[ ! -d node_modules/qrcode ]]; then
  npm ci --omit=dev
fi
node server.mjs &
pid=$!
trap 'kill -TERM "$pid" 2>/dev/null || true' EXIT
until curl -fsS "$url" 2>/dev/null | grep -q '一拍 ·'; do
  kill -0 "$pid" || exit 1
  sleep 0.2
done
open "$url"
echo '一拍已启动。关闭窗口或按 Ctrl+C 停止服务。'
wait "$pid"

