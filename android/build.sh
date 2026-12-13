#!/bin/sh
set -eu
cd "$(dirname "$0")/../../../.."
app=apps/waozi/practice
cache=${XDG_CACHE_HOME:-$HOME/.cache}/ziran/waozi/practice
mkdir -p "$cache" "$app/build"
cache=$(cd "$cache" && pwd -P)
case "$cache" in
    "$(pwd -P)"|"$(pwd -P)"/*)
        echo 'Practice needs an Android build cache outside the source checkout' >&2
        exit 1 ;;
esac
work=$(mktemp -d "$cache/android.XXXXXXXX")
trap 'rm -rf "$work"' EXIT
mkdir -p "$work/files/assets/figure"
cp "$app/assets/figure/woman.vrm" "$app/assets/figure/man.vrm" "$work/files/assets/figure/"

ZIRAN_ANDROID_ASSETS="$work/files" \
ZIRAN_ANDROID_BUILD="$work" \
ZIRAN_ANDROID_MANIFEST="$app/android/manifest.xml" \
ZIRAN_ANDROID_VERSION_CODE=${ZIRAN_ANDROID_VERSION_CODE:-10} \
ZIRAN_ANDROID_PACKAGE=xyz.waozi.practice \
ZIRAN_ANDROID_APK="$work/practice.apk" \
    android/build.sh "${1:-build}" "$app/app.tsx"

mv -f "$work/practice.apk" "$app/build/practice.apk"
printf 'built %s\n' "$app/build/practice.apk"
