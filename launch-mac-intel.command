#!/bin/bash
# 双击运行：在 Intel Mac 上清除系统隔离属性并直接启动「苍穹之契：双界秘境」
cd "$(dirname "$0")"

APP_PATH="./release/mac/Aetherbound Twin Realms.app"
ZIP_PATH="./release/Aetherbound Twin Realms-2.0.0-mac.zip"

if [ ! -d "$APP_PATH" ] && [ -f "$ZIP_PATH" ]; then
  echo "正在解压 macOS Intel 应用包..."
  mkdir -p ./release/mac
  ditto -xk "$ZIP_PATH" ./release/mac
fi

if [ -d "$APP_PATH" ]; then
  echo "正在解除 macOS 未签名应用隔离属性 (xattr -cr)..."
  xattr -cr "$APP_PATH"
  echo "正在启动 苍穹之契：双界秘境 (Intel x86_64)..."
  open "$APP_PATH"
else
  echo "未找到预打包的 .app，正在通过本地 Web 模式启动..."
  npm run build && npm run preview
fi
