# Qatary (قطاري)

A free passenger app for Egyptian trains. Open it inside the train and it shows the railway line with its stations, your live position from the phone GPS, the next station, and the distance and time left.

No paid hosting, no paid APIs.

## What is inside

- `www/` the web app (HTML, JS, fonts, railway network data)
- `android/` a small Android wrapper (WebView app plus a trip service) and its build script
- `net.json`, `build_net.py` the station and line data and the script that builds it
- `core2.js`, `test.js` the core logic and its tests
- `RELEASE_NOTES.md` version and signing notes

## Build the Android APK

Needs the Android SDK build tools 34, platform android-34 and JDK 17.

1. Adjust the paths at the top of `android/build.sh` to your machine.
2. Set your own keystore password: `export KS_PASS=your-password`
3. Run `bash android/build.sh`

The script creates a keystore on first run if `qatary.jks` is missing. The keystore and password are not part of this repo. Keep your own safe: updates must be signed with the same key.

## Download

v0.6 APK: https://drive.google.com/file/d/1tjAdwelIrEtXqs2i8fI-nIoqXVJzSJru/view

## Version

0.6 (versionCode 4), package `com.mohamed.qatary`
