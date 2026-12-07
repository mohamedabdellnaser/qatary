# Release notes

## 1.2 (versionCode 11)
- End-trip flow fixed after the first real trip test: a visible "إنهاء الرحلة" button during the trip, the arrival dialog's "تمام" now fully ends the trip (GPS, alarm and notifications stop), and the trip notification gained an end-trip action.
- Passed-station case: the arrival dialog now offers "اختار محطة تانية" to retarget the alarm without restarting the trip.
- Alarm confirmation robustness: one noisy GPS/ETA reading no longer resets the two-hit confirmation (web + native fallback).
- Signed with the official Qatary key (SHA-256 187f0a58…1581); installs over 1.0/1.1.

## 1.0 (versionCode 9)
- Station data completed: 285 stations, every station now has an Arabic name. Added Armant, Abu Tig, Sidfa, El Qusiya and El Wasta; Arabic names completed for 9 stations (incl. Abu Hummus, Farshot, Baris); 5 off-line station coordinates corrected onto the rail line.
- New visual identity: Qatary logo and launcher icons, navy/teal brand header, recent-stations shortcuts, in-app About with contact email.
- Web version is now an offline PWA (service worker + manifest): works with no connection after first load.
- APK hosted on the project website instead of Google Drive.
- Same signing key as 0.6 to 0.9, so it installs over the previous version.
- Official APK certificate SHA-256: bf4c5843edacdec8cf03a178ee138ddb98a2510339b688ddc3229c71afff3392

## 0.9 (versionCode 8)
- Arrival detection: within 300 m on 2 fixes, or passed the stop after getting within 2.5 km.
- New arrival screen with station, time, trip duration and a closing message.
- Arrival notification, plus a native fallback when the page stops ticking for 25 s.
- Same signing key as 0.6 to 0.8, so it installs over the previous version.
- Official APK certificate SHA-256: bf4c5843edacdec8cf03a178ee138ddb98a2510339b688ddc3229c71afff3392
