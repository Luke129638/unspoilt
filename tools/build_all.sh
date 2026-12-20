#!/bin/bash
# Builds every browser version of Unspoilt into dist/.
# Needs Python 3, Node.js and zip. The Android app is built separately (see android/README.md).
set -e
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
OUT="$ROOT/dist"
rm -rf "$OUT"
mkdir -p "$OUT"

# Chrome Web Store (also used by Edge, Opera, Brave and Android browsers with extensions)
(cd "$ROOT/extension" && zip -qr "$OUT/unspoilt-chrome-edge-opera.zip" . -x "README.md")

# Firefox Add-ons (desktop and Android)
python3 "$ROOT/tools/build_firefox.py" "$ROOT/extension" "$OUT/unspoilt-firefox.xpi"

# Safari: upload this to App Store Connect's Safari Web Extension Packager
cp "$OUT/unspoilt-chrome-edge-opera.zip" "$OUT/unspoilt-safari-app-store-connect.zip"

# Phone-browser version (no install): bookmarklet + install page
(cd "$ROOT/web-version" && npm install --no-save --silent terser && node build.js "$ROOT/extension" "$OUT/phone-browser")

echo "Built:"
ls -la "$OUT" "$OUT/phone-browser"
