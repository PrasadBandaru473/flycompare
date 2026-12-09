#!/usr/bin/env bash
# prep-ios.sh — one command to get FlyCompare ready for the iPhone.
#  1. detect the Mac's LAN IP and point the app at the backend (VITE_API_BASE_URL)
#  2. install deps + build the web bundle (Vite inlines env at build time!)
#  3. add the iOS platform if missing, then sync
#  4. patch Info.plist with the App Transport Security exception (cleartext to LAN)
#
# Run from anywhere:  bash flycompare/mobile/scripts/prep-ios.sh
# Requires: macOS, Node, Xcode + CocoaPods (`sudo gem install cocoapods` if missing).
set -euo pipefail
cd "$(dirname "$0")/.."   # → mobile/

# 1) LAN IP
IP="$(ipconfig getifaddr en0 2>/dev/null || ipconfig getifaddr en1 2>/dev/null || true)"
if [ -z "${IP}" ]; then
  IP="$(ifconfig 2>/dev/null | awk '/inet /&&!/127.0.0.1/{print $2; exit}')"
fi
if [ -z "${IP}" ]; then echo "Could not detect LAN IP — set VITE_API_BASE_URL in mobile/.env manually."; exit 1; fi
echo "VITE_API_BASE_URL=http://${IP}:3001" > .env
echo "✓ LAN IP: ${IP}  →  mobile/.env points to http://${IP}:3001"

# 2) build
npm install
npm run build

# 3) iOS platform + sync
if [ ! -d ios ]; then
  echo "Adding iOS platform (runs pod install)…"
  npx cap add ios
fi
npx cap sync ios

# 4) App Transport Security: allow cleartext HTTP to the LAN backend.
PLIST="ios/App/App/Info.plist"
PB="/usr/libexec/PlistBuddy"
if [ -f "$PLIST" ]; then
  "$PB" -c "Add :NSAppTransportSecurity dict" "$PLIST" 2>/dev/null || true
  "$PB" -c "Add :NSAppTransportSecurity:NSAllowsArbitraryLoads bool true" "$PLIST" 2>/dev/null \
    || "$PB" -c "Set :NSAppTransportSecurity:NSAllowsArbitraryLoads true" "$PLIST"
  echo "✓ Info.plist: NSAllowsArbitraryLoads = true"
else
  echo "⚠ $PLIST not found — open Xcode once (npx cap open ios), then re-run this script."
fi

echo ""
echo "Next:"
echo "  1) Make sure the backend is running on this Mac:  (cd ../backend && npm run dev)"
echo "  2) npx cap open ios"
echo "  3) In Xcode: select the 'App' target → Signing & Capabilities → pick your Team"
echo "  4) Plug in your iPhone (same Wi-Fi), select it as the run target, press ▶"
echo "  5) On the iPhone, trust the developer profile if prompted"
echo "     (Settings → General → VPN & Device Management)"
