#!/usr/bin/env bash
set -e

DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$DIR"

echo "🚀 [Deploy] 1. 执行静态构建 (npm run build)..."
npm run build

echo "🔄 [Deploy] 2. 通过 PM2 重载生产服务..."
fuser -k 3000/tcp || true
sleep 0.5
npx pm2 startOrRestart scripts/ecosystem.config.cjs

echo "🌐 [Deploy] 3. 验证本地服务健康度 (http://127.0.0.1:3000)..."
sleep 1
curl -s -f http://127.0.0.1:3000/ > /dev/null
echo "✔ 本地服务响应正常 (HTTP 200)"

echo "🔍 [Deploy] 4. 执行 SOP 自动化实机视觉全矩阵断言与截屏..."
NODE_PATH=/home/peter/.npm/_npx/e41f203b7505f1fb/node_modules node tests/verify-agent-sop.js

echo "🎉 [Deploy] 部署与 SOP 校验全部完成！"
echo "👉 公网访问已就绪: https://dev.sunxie.me"
