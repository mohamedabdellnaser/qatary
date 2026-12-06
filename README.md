# قطاري (Qatary)

An offline Arabic app for Egyptian train passengers. You pick where you are going, and it wakes you up before you get there. Free, no account, no ads, no internet needed during the trip.

Made by محمد عبدالناصر. Current version: **0.9** (versionCode 8).

**Download the v0.9 APK:** https://drive.google.com/file/d/1PYwfJWOcjb8E-qFn8sJe5N0WrNYdba7z/view

## What the app does (0.9)

- **Station picker.** Choose your destination first. Search by name, or browse by governorate. Stations are grouped under governorate icons.
- **Live position.** Uses the phone's GPS. It snaps your position onto the rail network and measures the distance left along the track, not in a straight line.
- **Arrival alarm.** Rings at the distance you set before your station. It runs as a foreground service, so it keeps working with the screen off.
- **Arrival screen.** When you arrive (within 300 m on two GPS fixes, or you passed the stop after getting within 2.5 km) the app shows the station name, the time, the trip duration and a closing message, with buttons for a new trip or done. A notification is posted too. If the app page stops updating in the background, the native service sends it itself.
- **Offline.** The rail network and stations are bundled in the APK.

Tested in headless Chrome (route logic, alarm and arrival simulation with GPS noise). Real-device testing has been limited, so treat the alarm as a helper and not your only way to wake up.

## Layout

```
www/            the app UI (index.html, core2.js, net.js, fonts)
android/        native wrapper: manifest, resources, Java (MainActivity, TripService), build.sh
core2.js        routing, tracker and alarm logic (also used by www/)
net.json        rail network and stations
build_net.py    rebuilds net.json from OpenStreetMap data
tools/fetch_osm.py  downloads that OpenStreetMap data
test.js         Node tests for routing and alarm logic
```

## Build

You need: JDK 17, the Android SDK with `build-tools;34.0.0` and `platforms;android-34`, `zip`, bash.

```
export ANDROID_SDK=/path/to/android-sdk     # or ANDROID_HOME
export JAVA_HOME=/path/to/jdk-17            # optional if java is on PATH
```

**Test build (anyone).** Signed with a throwaway key, package `com.mohamed.qatary.demo`, named `qatary-DEMO-unofficial.apk`. It installs next to the real app and can never replace it.

```
DEMO=1 bash android/build.sh
```

**Official release (owner only).** The signing key is not in this repository and never will be. The script stops if the keystore is missing, `KS_PASS` is unset, or the key is not the official one.

```
KS_FILE=/path/to/qatary.jks KS_PASS=... bash android/build.sh
```

Run the logic tests: `node test.js`

Rebuild the rail data (optional): `python3 tools/fetch_osm.py && python3 build_net.py`

## Data

Rail and station data come from OpenStreetMap contributors (ODbL).
