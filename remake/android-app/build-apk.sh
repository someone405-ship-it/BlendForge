#!/usr/bin/env bash
# BlendForge Android APK builder — original script.
# Mirrors the GitHub Actions pipeline in ../../.github/workflows/build-apk.yml
# for building locally: web build -> Capacitor sync -> Gradle debug APK (arm64-capable).
set -euo pipefail
cd "$(dirname "$0")/../.."
echo "==> Install locked dependencies"; npm ci
echo "==> Build web app (dist/)"; npm run build
echo "==> Sync web assets into the Android project"; npx cap sync android
echo "==> Build debug APK with Gradle"; (cd android && ./gradlew assembleDebug --no-daemon)
APK="android/app/build/outputs/apk/debug/app-debug.apk"
echo "==> APK ready:"; ls -lh "$APK"
echo "Install it on a phone with: adb install $APK   (or copy the file and open it)"
