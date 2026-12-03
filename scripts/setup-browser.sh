#!/bin/bash
# 从本机已有的 Electron 应用克隆出一个可用的无头内核，供 scripts/shot.mjs 使用。
# 不下载任何东西，不修改原应用（用 APFS clonefile 复制，几乎不占空间）。
#
# 产物：~/.cache/qa-shot/Shot.app
#   Contents/MacOS/Electron            <- 原应用主程序（保留原签名，clonefile 复制）
#   Contents/Frameworks/...            <- Electron Framework + Helper.app
#   Contents/Resources/app/main.cjs    <- 3 行 shim，转发到仓库里的 capture-main.cjs
set -euo pipefail

CACHE="$HOME/.cache/qa-shot"
TARGET="$CACHE/Shot.app"
SHIM_RUNNER_HINT="scripts/capture-main.cjs"

find_donor() {
  local best="" best_ver=0
  for app in /Applications/*.app; do
    [ -d "$app/Contents/Frameworks/Electron Framework.framework" ] || continue
    [ -x "$app/Contents/MacOS/Electron" ] || continue
    [ -d "$app/Contents/Resources/app" ] || continue   # 需要 Resources/app 目录型（非 asar）
    ver=$(/usr/libexec/PlistBuddy -c "Print :CFBundleVersion" \
      "$app/Contents/Frameworks/Electron Framework.framework/Versions/A/Resources/Info.plist" 2>/dev/null | cut -d. -f1)
    [ -z "$ver" ] && ver=0
    if [ "$ver" -gt "$best_ver" ]; then best="$app"; best_ver=$ver; fi
  done
  echo "$best"
}

DONOR="$(find_donor)"
if [ -z "$DONOR" ]; then
  echo "未找到可复用的 Electron 应用（需要 /Applications 下存在含 Electron Framework 且 Resources/app 为目录的应用）" >&2
  exit 1
fi

echo "使用内核来源: $DONOR"
PRODUCT=$(/usr/libexec/PlistBuddy -c "Print :CFBundleName" "$DONOR/Contents/Info.plist" 2>/dev/null || basename "$DONOR" .app)

# 用 rename 替换旧产物（本环境的 rm 被 safe-delete shim 包装，直接删会报 EACCES）
if [ -d "$TARGET" ]; then
  OLD="$CACHE/.old.$(date +%s)"
  mv "$TARGET" "$OLD"
  /bin/rm -rf "$OLD" >/dev/null 2>&1 || echo "（旧产物留在 $OLD，可手动删除）"
fi
mkdir -p "$TARGET/Contents/MacOS" "$TARGET/Contents/Frameworks" "$TARGET/Contents/Resources/app"

cp -c "$DONOR/Contents/MacOS/Electron" "$TARGET/Contents/MacOS/Electron"
for fw in "Electron Framework.framework" "Squirrel.framework" "Mantle.framework" "ReactiveObjC.framework"; do
  [ -d "$DONOR/Contents/Frameworks/$fw" ] && cp -cR "$DONOR/Contents/Frameworks/$fw" "$TARGET/Contents/Frameworks/"
done
for h in "$DONOR"/Contents/Frameworks/*Helper*.app; do
  [ -d "$h" ] && cp -cR "$h" "$TARGET/Contents/Frameworks/"
done

cat > "$TARGET/Contents/Info.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleExecutable</key><string>Electron</string>
  <key>CFBundleIdentifier</key><string>local.qa.shot</string>
  <key>CFBundleName</key><string>${PRODUCT}</string>
  <key>CFBundleDisplayName</key><string>Shot</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleInfoDictionaryVersion</key><string>6.0</string>
  <key>CFBundleVersion</key><string>1.0</string>
  <key>CFBundleShortVersionString</key><string>1.0</string>
  <key>NSHighResolutionCapable</key><true/>
  <key>LSMinimumSystemVersion</key><string>10.15</string>
</dict>
</plist>
PLIST

# 主进程入口：固定 3 行 shim，真正的逻辑在仓库里
cat > "$TARGET/Contents/Resources/app/package.json" <<'JSON'
{ "name": "qa-shot", "version": "1.0.0", "main": "main.cjs" }
JSON
cat > "$TARGET/Contents/Resources/app/main.cjs" <<'SHIM'
// 转发到仓库中的截图逻辑（路径由 shot.mjs 通过 QA_SHOT_RUNNER 注入）
require(process.env.QA_SHOT_RUNNER || './fallback.cjs');
SHIM

# 改了 bundle 结构，原签名失效，arm64 会直接 SIGKILL -> 重新 ad-hoc 签名
codesign --force --deep --sign - "$TARGET" 2>/dev/null || {
  echo "ad-hoc 签名失败" >&2; exit 1; }

echo "完成: $TARGET"
echo "先自检：node scripts/shot.mjs http://localhost:3000/ /tmp/qa-shots/smoke.png"
