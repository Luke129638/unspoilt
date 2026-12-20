#!/bin/bash
# Turns the Unspoilt extension into a Safari project for Mac and iPhone.
# Needs a Mac with Xcode installed (free from the Mac App Store).
#
# Usage:  bash make-safari.command            (uses com.example.unspoilt as the app ID)
#         bash make-safari.command com.yourname.unspoilt
set -e
cd "$(dirname "$0")"  # run from the tools folder

# Apple renamed the tool from "converter" to "packager"; use whichever this Xcode has.
if xcrun --find safari-web-extension-packager >/dev/null 2>&1; then
  TOOL=safari-web-extension-packager
elif xcrun --find safari-web-extension-converter >/dev/null 2>&1; then
  TOOL=safari-web-extension-converter
else
  echo "Xcode isn't installed or hasn't been opened yet."
  echo "Install Xcode from the Mac App Store, open it once to finish setup, then run this again."
  exit 1
fi

BUNDLE_ID="${1:-com.example.unspoilt}"

xcrun "$TOOL" ../extension \
  --project-location . \
  --app-name "Unspoilt" \
  --bundle-identifier "$BUNDLE_ID" \
  --swift \
  --copy-resources \
  --force \
  --no-prompt \
  --no-open

PROJECT=$(find ./Unspoilt -maxdepth 1 -name "*.xcodeproj" | head -1)
echo ""
echo "Safari project created in: $(pwd)/Unspoilt"
echo "Opening it in Xcode. Follow SAFARI-SETUP.md from step 3."
open "$PROJECT"
