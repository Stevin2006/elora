#!/usr/bin/env bash
# Builds an installable Elora app. Needs the Android SDK and a JDK (17 or newer).
# scripts/build-android.sh           for phones (arm64-v8a)
# scripts/build-android.sh x86_64    for the emulator
# scripts/build-android.sh arm64-v8a,armeabi-v7a   for every phone, in one bigger file
# The app talks to EXPO_PUBLIC_API_URL, or else the address in .env (see scripts/set-address.sh). It's signed with a test
# key; .github/workflows/android.yml signs the one people download.
set -euo pipefail
cd "$(dirname "$0")/.."
export ANDROID_HOME=${ANDROID_HOME:-$HOME/Android/Sdk} NODE_ENV=production
[ -d "$ANDROID_HOME/platforms" ] || { echo "No Android SDK in $ANDROID_HOME. See docs/DEPLOYMENT.md."; exit 1; }
abi=${1:-arm64-v8a}
for k in EXPO_PUBLIC_API_URL EXPO_PUBLIC_WEB_URL; do [ -z "${!k:-}" ] || continue; v=$(sed -n "s/^$k=//p" .env 2>/dev/null | tail -1); [ -z "$v" ] || export "$k=$v"; done
echo "Building for $abi, server ${EXPO_PUBLIC_API_URL:-http://10.0.2.2:8000}"
cd apps/mobile
CI=1 npx expo prebuild --platform android --no-install
# Gradle doesn't notice when only the address changes, so the app's code is always bundled again.
(cd android && sh ./gradlew :app:createBundleReleaseJsAndAssets --rerun :app:assembleRelease "-PreactNativeArchitectures=$abi" --max-workers="${WORKERS:-6}" --console=plain)
mkdir -p apk && cp android/app/build/outputs/apk/release/app-release.apk "apk/elora-${abi//,/_}.apk"
echo "Ready: apps/mobile/apk/elora-${abi//,/_}.apk"
