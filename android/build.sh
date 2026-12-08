#!/usr/bin/env bash
# Builds the Qatary APK. Fails closed: it never creates a signing key by itself.
#
# Needs: Android SDK (build-tools + platforms/android-34+, PLATFORM_VER env), JDK 17, zip.
#   ANDROID_SDK   path to the SDK            (default: $ANDROID_HOME)
#   BUILD_TOOLS   build-tools version        (default: 34.0.0)
#   JAVA_HOME     optional, else `java` on PATH
#
# MODE 1, official release (default). Only for the owner of the signing key:
#   KS_FILE   keystore path (default android/qatary.jks, never committed)
#   KS_PASS   keystore password (env var only)
#   Stops if the keystore is missing, the password is unset, or the key's
#   certificate is not the official one (EXPECTED_CERT_SHA256 below).
#
# MODE 2, local test build: DEMO=1 bash android/build.sh
#   Uses a throwaway key, package com.mohamed.qatary.demo, version name "<ver>-demo",
#   file name qatary-DEMO-unofficial.apk. It cannot update or replace the official app.
set -euo pipefail

VERSION_CODE=13
VERSION_NAME=2.0.1
PACKAGE=com.mohamed.qatary
EXPECTED_CERT_SHA256=187f0a583a536fce75fb7bda2e57421006649dbfc2a504732afd6be1dabe1581

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SDK="${ANDROID_SDK:-${ANDROID_HOME:-}}"
BT_VER="${BUILD_TOOLS:-34.0.0}"
die() { echo "ERROR: $*" >&2; exit 1; }
[ -n "$SDK" ] || die "set ANDROID_SDK (or ANDROID_HOME) to your Android SDK folder"
PLATFORM_VER="${PLATFORM_VER:-34}"
BT="$SDK/build-tools/$BT_VER"; AJ="$SDK/platforms/android-$PLATFORM_VER/android.jar"
[ -d "$BT" ] || die "missing $BT (install build-tools $BT_VER)"
[ -f "$AJ" ] || die "missing $AJ (install platform android-$PLATFORM_VER)"
if [ -n "${JAVA_HOME:-}" ]; then export PATH="$JAVA_HOME/bin:$PATH"; fi
command -v javac >/dev/null || die "JDK 17 not found (javac)"
command -v keytool >/dev/null || die "keytool not found"

DEMO="${DEMO:-0}"
OUT="$HERE/out"; WORK="$HERE/.build"
if [ "$DEMO" = 1 ]; then
  KS="$WORK/demo.jks"; KSPASS="demo-throwaway"; ALIAS=demo
  APK_NAME=qatary-DEMO-unofficial.apk; PKG="$PACKAGE.demo"; VN="$VERSION_NAME-demo"
  mkdir -p "$WORK"
  [ -f "$KS" ] || keytool -genkeypair -keystore "$KS" -storepass "$KSPASS" -keypass "$KSPASS" -alias demo -keyalg RSA -keysize 2048 -validity 365 -dname "CN=Qatary demo" >/dev/null 2>&1
else
  KS="${KS_FILE:-$HERE/qatary.jks}"; ALIAS="${KS_ALIAS:-qatary}"
  [ -f "$KS" ] || die "keystore not found at $KS. An official build needs the original qatary.jks (not in this repo). For a local test build run: DEMO=1 bash android/build.sh"
  [ -n "${KS_PASS:-}" ] || die "KS_PASS is not set"
  KSPASS="$KS_PASS"
  GOT="$(keytool -list -v -keystore "$KS" -storepass "$KSPASS" -alias "$ALIAS" 2>/dev/null | tr -d ' \t' | grep -i '^SHA256:' | head -1 | cut -d: -f2- | tr -d ':' | tr 'A-F' 'a-f' || true)"
  [ -n "$GOT" ] || die "could not read the certificate (wrong password or alias?)"
  [ "$GOT" = "$EXPECTED_CERT_SHA256" ] || die "keystore certificate is not the official Qatary key (got $GOT). Refusing to build a release."
  APK_NAME="qatary-v$VERSION_NAME.apk"; PKG="$PACKAGE"; VN="$VERSION_NAME"
fi

rm -rf "$OUT" "$WORK/gen" "$WORK/assets" "$WORK/classes"; mkdir -p "$OUT" "$WORK/gen" "$WORK/classes"
cp -r "$HERE/../www" "$WORK/assets-www" 2>/dev/null && mkdir -p "$WORK/assets" && rm -rf "$WORK/assets/www" && mv "$WORK/assets-www" "$WORK/assets/www"
"$BT/aapt2" compile --dir "$HERE/res" -o "$OUT/res.zip"
"$BT/aapt2" link -o "$OUT/base.apk" -I "$AJ" --manifest "$HERE/AndroidManifest.xml" -A "$WORK/assets" --java "$WORK/gen" \
  --min-sdk-version 24 --target-sdk-version "$PLATFORM_VER" --version-code "$VERSION_CODE" --version-name "$VN" \
  $( [ "$DEMO" = 1 ] && echo "--rename-manifest-package $PKG --custom-package $PACKAGE" ) "$OUT/res.zip"
javac -encoding UTF-8 --release 8 -classpath "$AJ" -d "$WORK/classes" $(find "$WORK/gen" -name R.java) "$HERE"/src/com/mohamed/qatary/*.java
"$BT/d8" --lib "$AJ" --min-api 24 --output "$OUT" $(find "$WORK/classes" -name '*.class')
cp "$OUT/base.apk" "$OUT/unsigned.apk"
(cd "$OUT" && zip -q -u unsigned.apk classes.dex 2>/dev/null || zip -q unsigned.apk classes.dex)
"$BT/zipalign" -f -p 4 "$OUT/unsigned.apk" "$OUT/aligned.apk"
"$BT/apksigner" sign --ks "$KS" --ks-pass "pass:$KSPASS" --key-pass "pass:$KSPASS" --ks-key-alias "$ALIAS" --out "$OUT/$APK_NAME" "$OUT/aligned.apk"
"$BT/apksigner" verify --print-certs "$OUT/$APK_NAME" | head -3
sha256sum "$OUT/$APK_NAME"
echo "Built $OUT/$APK_NAME"
