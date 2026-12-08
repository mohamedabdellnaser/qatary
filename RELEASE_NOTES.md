# Release notes

## 2.0 (versionCode 12)
- Tracking engine rebuilt after the Luxor→Sohag trip test (2026-12-08): progress is now anchored to one route and measured from confirmed GPS fixes only, with a decayed, capped estimate between fixes that can never run far ahead of reality or into a station zone while the train is braking — the app no longer "passes" a station the train has not reached.
- Station zones instead of points: entering a station's zone shows "أنت في محطة كذا", leaving it shows "اتحركت من كذا", with approaching / en-route / arrived states like a professional navigation app. Starting a trip inside a station now correctly reports being at that station.
- Full trip timeline: every station of the trip stays visible — passed stations with a ✓ and their passing time, the current station highlighted, upcoming stations with distance and ETA clock. Progress bar gained station ticks.
- Station listing along the route is now projection-based, so stations assigned to parallel siding edges (e.g. Qena) are never missing from the trip list.
- Route anchoring self-heals at junctions: candidate snaps are tried for the shortest route and the route re-validates during the trip.
- Native fallback arrival/alarm radius aligned to the 500 m station zone.
- New simulation tests (test2.js) replay the reported Qena overshoot, start-at-station, pass-through and full Luxor→Sohag scenarios.
- Signed with the official Qatary key (SHA-256 187f0a58…1581); installs over 1.2.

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
