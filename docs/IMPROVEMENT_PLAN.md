# Baymax — Improvement Plan

Every finding from the full project audit (2026-11-23), with status. Numbers match the audit.

**Legend:** ✅ done · ⏸ on hold · 📋 later

---

## 0. Make it runnable — ✅ done 2026-11-24

- ✅ Flutter **3.38.5** (the version in `.metadata`, Dart 3.10.4) installed at `C:\flutter\src\flutter`
  (the path in `android/local.properties`). Not on PATH — call it by full path, or add
  `C:\flutter\src\flutter\bin` to PATH yourself.
- ✅ Flutter told to build with **JDK 21** (`flutter config --jdk-dir "C:\Program Files\Java\jdk-21.0.11"`):
  Android Studio's bundled JDK is now 25, which Gradle 8.14 can't run on.
- ✅ `flutter analyze` → **No issues found**. `flutter test` → **24/24 pass**.
- ✅ Debug APK builds and launches on the `Pixel_8` emulator (opens on the login screen).
- Run it: in `app/`, `C:\flutter\src\flutter\bin\flutter.bat run --dart-define-from-file=.env`
- The emulator has no Bluetooth — use Test Mode (bug icon on the check-up screen) for vitals.
- Not yet exercised end to end: sign-up, profile, check-up, saving, reminders (needs a test account
  on the live Firebase project `baymax-2591a`).
- Known noise: a Kotlin incremental-cache stack trace during builds (project on D:, pub cache on C:);
  harmless, Gradle falls back to a full compile. First build ≈ 26 min, later builds much faster.
- Decision: stay on Flutter (a native rewrite would redo everything and fix nothing extra).

## 1. Security — do immediately

1. ✅ Hardcoded GitHub token removed from `ai_service.dart` (file deleted, it was unused) and
   `checkup_screen.dart`. Key now comes from `--dart-define-from-file=.env` via
   `lib/config/app_config.dart`.
   **You still must:** revoke the token on GitHub (it is in commit `c6d6489` and pushed), and
   decide whether to rewrite git history to purge it.
   📋 Long term: move the LLM call behind a Firebase Cloud Function so no key ships in the APK.
2. ✅ Firestore security rules in `app/firestore.rules` (each user reads/writes only `users/{uid}/**`).
   Deploy them when the real Firebase project is reconnected.
3. 📋 Device accepts dispense commands from any nearby phone (Bluetooth Classic, no PIN). Add
   pairing PIN / move to BLE with bonding.
4. ✅ Privacy notice (Settings → Privacy) says exactly what goes to the AI service and the map
   service; sign-up requires agreeing to the terms and the not-a-medical-device statement.

## 2. Medical logic

5. ✅ One temperature table (`lib/baymax/core/vital_thresholds.dart`), matching
   `docs/IMPLEMENTATION.md` §7. Raw forehead readings converted to body temperature once, as they
   arrive (`TemperatureCalibration`, +3.0 °C — **validate against a clinical thermometer**).
   📋 Older saved check-ups still hold raw (~33 °C) values.
6. ✅ `low_spo2` no longer an automatic emergency; 90–94 % is a warning, < 90 % an emergency.
7. ✅ Age, conditions and allergies passed into the engine; collected in profile setup + Profile edit.
   Antihistamine and famotidine allergies now block cetirizine / famotidine too.
8. ✅ Second medicine (cetirizine) checked against the blocked list.
9. ✅ "Liver disease or heavy alcohol use" answer refers to a doctor instead of giving paracetamol.
10. ✅ Unclear / out-of-range answers refer to a pharmacist or doctor instead of recommending.
11. ✅ Hints sent to the AI match the code.
12. ✅ Under-12s referred (adult doses only); ibuprofen max 3 × 400 mg = 1,200 mg/day.
    ✅ (redesign) Missing spec rules added: severe kidney impairment blocks cetirizine + ibuprofen;
    over-65 ibuprofen caution; antihistamine allergy stored as a condition blocks cetirizine.
    ✅ (2026-11-25, owner's decision) Chest tightness and persistent vomiting are red flags.
    📋 Pregnancy question; fever + rash pattern; doctor re-review of all medical changes.
13. ✅ Dose lock uses each medicine's real interval (paracetamol 6 h, ibuprofen 6 h, cetirizine 24 h,
    famotidine 12 h) and daily maximum.
14. ✅ (via #5) Test-mode preset (38.6 °C) is a fever, not an emergency.
15. ✅ "Already taking X" only counts active courses, and checks both medicines.
    ✅ (redesign) Matched by ingredient, including the person's own courses and brand names
    (Dolo, Crocin, Combiflam…), so paracetamol is never doubled up.
— ✅ (new) If symptom analysis fails (no network / no key), the check-up stops with a retry instead
  of recommending from vitals alone.

## 3. Functional bugs

16. ✅ Logout returns to login: `AuthGate` (`lib/features/auth/auth_gate.dart`) drives all navigation.
    ✅ (redesign) Signed-out first launch no longer hangs on the loading screen.
17. ✅ Signed in without a profile → profile setup (also rescues abandoned sign-ups).
18. ✅ INTERNET permission in the main manifest; COARSE location added; cleartext traffic disabled.
19. ✅ Bluetooth input split into complete lines; remote disconnect updates the UI.
20. ✅ Device instructions shown during measurement; Take Readings disabled when disconnected;
    75 s app-side timeout; implausible readings rejected.
21. ✅ Missing temperature sensor → `ERROR:` from firmware (no more `TEMP=0`).
22. ✅ No made-up vitals when saving; test-mode check-ups flagged `TestMode` and excluded from stats.
23. ✅ Check-ups save symptoms, alerts, second medicine, case, raw sensor temp; PDF and details screen
    read them (old check-ups still display).
24. ✅ Reminders rebuilt from Firestore on app start, add, edit, stop and Settings toggle; fire at the
    set time (not 30 min early); end with the course; the toggle works; cleared on logout.
    ✅ `flutter_timezone` + the full tz database (Android reports "Asia/Calcutta"), with a
    fixed-offset fallback instead of UTC. Visits get a reminder 2 hours before.
25. ✅ Compartment check only counts active medicines; new "Not in device" option so a 3rd+ medicine
    can always be added.
26. ✅ Schedule refreshes after "Take"; reminders/doses loaded in parallel once per change; medicines
    without times shown; blank custom duration rejected.
27. ✅ "Connect & Dispense" completes the dispense; nothing sent for medicines not in the device;
    nothing recorded if the device can't be reached.
28. ✅ Firmware (`iotV302.ino`): compartments 3 and 5 return to rest; 4 and 6 return from the right
    angle; dispense replies `DISPENSING:n` / `DISPENSED:n`; rejected while measuring.
    ✅ (new) Timeouts no longer leave the device stuck repeating `ERROR` and refusing `start`;
    waiting for a finger now times out.
    📋 Check on hardware: compartments 1 and 2 both tilt servo 0 the same way (160° / 150°).
29. ✅ Listeners cancelled, HTTP client closed, `mounted` checks added after awaits.
    ✅ Clinic search: radius chips, kind filters, error + retry, location-denied handling,
    Geoapify Places first (free key) with a 25 s capped Overpass fallback and "Open Maps".
    ✅ Bluetooth asks only for "Nearby devices" (location refusal no longer blocks the device)
    and offers to turn Bluetooth on.

> **Verification:** §1–3 compile cleanly (`flutter analyze`: no issues), the engine tests pass, and the
> app launches. The flows themselves (check-up, reminders, Bluetooth) still need a hands-on run.

## 4. Incomplete features — 📋 later

30. ✅ Old `lib/screens/` removed (including the mock booking screen).
31. ✅ Visit planning: Call button (OSM phone tags), opening hours, reminders, past visits, no
    double-booking, honest "call to confirm" copy. 📋 Doctor names/ratings (not in OSM).
32. ✅ Terms, Privacy, Medical disclaimer, licences, real version number. 📋 Help & Support.
33. ✅ Forgot password, password reset from Settings, account deletion, more sex options.
    📋 Email verification.
34. ✅ (with #7) Medical history in Profile + Edit profile. 📋 Pregnancy, emergency contact.
35. ✅ `ThemeService`, `AppointmentModel`, `ClinicModel` removed. 📋 `AlgorithmState` and
    `VerificationAnswer` remain in `baymax_models.dart` (algorithm files left untouched).
36. ✅ Engine unit tests in `app/test/baymax_engine_test.dart`; broken counter test removed.
37. ✅ App icon (legacy, adaptive, themed), launch screen, app label, pubspec description.
    📋 Real application ID, release signing, drop `USE_EXACT_ALARM`. (✅ cleartext disabled.)
38. Windows/Web: either support properly or drop from README (Bluetooth is Android-only).
    (✅ Firebase now initialised with platform options.)
39. Trademark risk of the name "Baymax" if publishing.

## 5. Repo cleanup — 📋 later

40. One git repo (monorepo) instead of `app/` only; commit the current work (token already removed).
41. Pick the canonical firmware sketch; move `app/code.ino` out; rename `firmware/iotV302/servo motor`.
42. ✅ SparkFun MAX3010x library added to README and `firmware/libraries.txt`.
43. Consolidate the 14 overlapping `docs/firmware` files; keep `IMPLEMENTATION.md` in sync; tidy `assets/`.
44. ✅ Deprecated APIs replaced (analyzer clean on Flutter 3.38.5); ✅ typed models + repositories
    (`lib/data/`). 📋 Upgrade packages (80+ have newer major versions).

## 6. UI overhaul — ✅ done (2026-11-24/25, see `docs/REDESIGN.md`)

Every screen rebuilt with a custom liquid-glass shader, spring "jelly" interactions, Figtree,
light/dark themes and accessible semantics. The original plan, for reference:

- **Foundation:** one theme with semantic colours, spacing and radii; one accent; Inter/Manrope;
  follow-system dark mode; shared widgets (`AppCard`, `VitalTile`, `StatusPill`, `PrimaryButton`,
  `EmptyState`, skeletons).
- **Home:** greeting + device chip, Start check-up hero, status-coloured vitals with 7-day trends,
  today's meds ring, next appointment.
- **Check-up:** stepper — Connect → Measure (live device guidance) → Symptoms (chips + text) →
  Questions (chat) → Result (green/amber/red card, Call 112, Nearest hospital, Book, disclaimer).
- **Medications:** morning/afternoon/night timeline, adherence ring, swipe to take, countdowns,
  compartment picture, dose units.
- **Appointments:** consistent naming, list/map with filters, working Call, detail page + reminder.
- **Profile:** avatar, medical card, BMI, separate edit screen, logout confirmation.
- **Login & onboarding:** matching style, password strength, forgot password, step-by-step
  onboarding with permission explainers and device pairing.
- **Polish:** M3 nav bar with centre action, skeleton loaders, illustrated empty states,
  transitions, haptics, custom icon/splash, readable symptom names, °C/°F everywhere,
  accessible text sizes and contrast.

## 7. Bigger upgrades — 📋 optional

- LLM proxy via Cloud Function (key, rate limits, audit log).
- BLE instead of Bluetooth Classic (iOS support, pairing security).
- ✅ Repository layer + Provider; typed models.
- Firmware: non-blocking servos, pill-drop sensor, calibrated temperature, SpO₂ signal quality, OTA.
- Caregiver alerts on emergencies; trend alerts.
- CI: `flutter analyze`, tests, `arduino-cli compile`.
