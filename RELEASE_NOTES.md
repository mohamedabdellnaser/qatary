# Release notes

## 2.2.0 (versionCode 15) — organized UI + online updates
- Complete UI reorganization after user feedback ("المكان زحمه اوى"): right-side menu (رحلة جديدة، المحطات، سجل الرحلات، الإعدادات، عن التطبيق), each section on its own screen. Home is now just destination card + alarm minutes + start; station search/browse is a full-screen picker; settings (alarm repeat/vibration/sound, data & app updates) live on their own screen; trip log and About are proper screens instead of overlays.
- Online features (user-requested): station-data auto-update from the project site (fetched when online, cached, applied without reinstalling; manual "update now" in Settings), in-app update check with a banner linking to the new APK (version.json), and destination weather on the home screen (Open-Meteo, fails silently offline). The "يعمل دون إنترنت" label was removed at the user's request; tracking itself still runs on-device GPS.
- No engine or native changes. Signed with the official Qatary key (SHA-256 187f0a58…1581); installs over 2.1.0.

## 2.1.0 (versionCode 14) — full review release
Built after a complete audit of the engine, UI, native service and station data (2026-12-08), fixing everything found in one release instead of drip patches.

Engine:
- Passed stations are sticky: a confirmed pass is never undone by a backward GPS correction, and re-anchoring/retargeting/resuming all preserve the trip timeline and its times.
- Forward GPS jumps now need a confirming fix (like backward moves already did), and displacement speed uses an accuracy-adaptive window — braking shows up in ~15 s instead of a minute, and the alarm no longer fires ~1 min early from position ratcheting.
- ETA includes a 40 s dwell allowance per intermediate stop, so arrival clocks are no longer systematically optimistic; the ETA alarm requires actual motion (speed >= 1 m/s) so a long stop before the destination cannot fire it early.
- Arrival requires the train to be slow/at the station: rolling through the destination at speed now correctly becomes "passed destination" (with overshoot detection past the route end), never a false "arrived".
- Station listing: edge-based inclusion plus a wider, boundary-tolerant projection — stations on parallel tracks or just outside a partial leg (أبو حمص، المحاميد، المزغونة، محرم بيك…) are no longer silently missing; two station points >350 m off the line (ديروط، سعد باشا زغلول) are snapped onto it.
- Station data completed: 9 verified missing passenger stations added (المراغة، أبو تشت، فايد، مطاي، ناصر، الروضة، منقباد، شطب، كفر عمار — existence and coordinates checked against current ENR timetable data and place listings, projected onto the rail line; positions verified against published rail distances) — 294 stations total. Non-stations (درنكة) and no-service locations (خورشيد) deliberately not added. Trip start origin detection also checks parallel/siding edges behind the start point.
- Retargeting to a new destination keeps history, base progress and trip duration; trip snapshots carry start time and alarm-fired state, so a resumed trip neither loses its duration nor re-fires a dismissed alarm. A restored trip whose destination was already passed opens in the passed-destination state.

UI:
- Trip log (سجل الرحلات): every completed trip is saved locally — route, date, duration, distance, stations with times, whether/when the alarm fired, speeds — with a list, detail view, per-trip delete, clear-all, stats header and a copyable trip summary. Demo trips are never logged or persisted.
- Favorites (star any station), one-tap "repeat last trip", search aliases (القاهرة → رمسيس) with prefix-first ranking.
- Setup during a live trip: close button, and changing only the alarm minutes no longer resets the trip. Timeline rows ask before retargeting.
- Pre-trip readiness checklist (precise location, notifications, full-screen-intent permission, battery unrestricted) with one-tap settings links — the silent-failure causes are now visible before departure.
- Settings: alarm repeat-until-dismissed, vibration, and alarm sound choice (alarm/notification/ringtone).
- Map heading now points along the route ahead (was backward after 600 m); free camera re-follows when the puck leaves the screen; timeline distances/ETAs refresh live; station event toasts are no longer overwritten by status toasts; wrong-direction state gets an explicit banner with a recovery action; GPS problems get a persistent banner; Arabic-Indic digits everywhere; arrival auto-ends the trip after 3 minutes if untouched; web version holds a screen wake-lock during trips.

Native:
- The fallback alarm now survives process death and reboots: arm state is persisted, the service restores it on restart, and a boot receiver re-arms (or notifies) after a restart mid-trip.
- Ending a trip from the notification can no longer resurrect it on next launch (ended-trip marker checked on resume); arrival stops GPS after 5 minutes even if the overlay is ignored.
- Alarm: repeats every minute (up to 5 times) until dismissed when repeat is on; silence action on the alarm notification; volume keys silence it; cold-start full-screen launches now show the alarm overlay; arrival fallback requires the train to be slow/stopped (no junction false-arrivals); the fallback arms only once the train is confirmed on the line.
- Live trip notification updates with remaining km / ETA / next station; network-provider fixes supplement GPS for faster first fixes; keep-screen-on only during live trips; wakelock renews.
- Signed with the official Qatary key (SHA-256 187f0a58…1581); installs over 2.0.1.

## 2.0.1 (versionCode 13)
- Hotfix after the Girga report (2026-12-08): route re-anchoring no longer wipes passed stations or resets travelled distance (history is frozen in a global frame), ETA uses cruise speed instead of crawl speed after a stop, and an in-progress trip is saved and auto-resumed after process death or an APK update.
- Signed with the official Qatary key (SHA-256 187f0a58…1581); installs over 2.0.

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
