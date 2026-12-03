# Baymax — Personal Health Companion

A health-monitoring system in two halves: a **wearable/desktop ESP32 device** that measures heart
rate, SpO₂ and body temperature, and a **Flutter app** that drives the device over Bluetooth, runs
guided check-ups, keeps medicines (with reminders and dispensing) and clinic visits, and gives
cautious over-the-counter guidance. An LLM only reads the symptom description; the decision is
made by a rule-based, doctor-reviewed recommendation and safety engine (`app/lib/baymax/`).

The device is not a passive sensor. The app sends a `start` command; the firmware walks the user
through the measurement (*"place finger on sensor"* → *"bring sensor near forehead"*), averages
across samples, shows progress on an OLED, and returns a single clean reading to the app.

---

## Repository layout

| Path | What's in it |
|---|---|
| `app/` | Flutter application (Android · Windows · Web). |
| `website/` | Product website (Vite + three.js): a 3D model of the device, the check-up and dispensing flow, and the app. Deploys on Vercel with Root Directory `website`. |
| `brag-output/` | A 20-second phone-screen loop of the app in use (MP4/WebM) and the HTML it is rendered from. |
| `firmware/` | ESP32 Arduino sketches — sensor drivers, the app-integrated state machine, and iterative revisions `iotV1` → `iotV302`. |
| `firmware/_drafts/` | Loose single-file sketch revisions kept for reference (`iotv3.ino` here differs from `firmware/iotv3/`). |
| `hardware/` | CAD component models for the enclosure (kept locally, not in this repo: third-party downloads). |
| `docs/` | Implementation notes, the clinical review write-up, and presentation material. |
| `docs/firmware/` | Firmware guides: Bluetooth setup, Flutter integration protocol, wiring diagrams, testing checklist. |
| `assets/` | Renders, posters and photographs of the build. |

---

## Hardware

| Component | Role |
|---|---|
| **ESP32** (WROOM, 30-pin) | MCU, Bluetooth Classic + BLE |
| **MAX30102** | Heart rate + SpO₂ (pulse oximetry) |
| **MLX90614** | Non-contact infrared body temperature |
| **SSD1306 OLED** (0.96", 128×64, I²C) | On-device instructions and live readings |
| **PCA9685** + **SG90** servos | 16-channel PWM driver for the animatronic head |

---

## Firmware dependencies

Arduino IDE **≥ 2.0** with the **esp32 board package** (Espressif Systems) installed via the Boards
Manager. Then install these from Library Manager — the exact set the sketches `#include`:

```
SparkFun MAX3010x Pulse and Proximity Sensor Library
Adafruit GFX Library
Adafruit SSD1306
Adafruit MLX90614 Library
Adafruit PWM Servo Driver Library
```

The SparkFun library provides `MAX30105.h` and `heartRate.h`, which drive the MAX30102.

`Wire`, `BluetoothSerial`, `BLEDevice`, `BLEServer`, `BLEUtils` and `BLE2902` ship with the ESP32
board package — nothing to install for those.

A machine-readable copy of this list lives in [`firmware/libraries.txt`](firmware/libraries.txt).

**Board settings:** ESP32 Dev Module · 115200 baud · partition scheme with enough space for BLE
(the default "Huge APP" works).

---

## App dependencies

Flutter SDK **^3.10.4**. All packages are declared in [`app/pubspec.yaml`](app/pubspec.yaml):

```bash
cd app
flutter pub get
```

Notable packages: `firebase_core` / `firebase_auth` / `cloud_firestore` (accounts + sync),
`flutter_bluetooth_serial_plus` (device link), `flutter_local_notifications` + `timezone` +
`flutter_timezone` (medicine and visit reminders), `pdf` + `share_plus` (exportable health
reports), `geolocator` + `url_launcher` (nearby care, directions, calls), `package_info_plus`,
`provider` (state).

The interface is the "Calm Liquid" design (2026-11 rebuild, `docs/REDESIGN.md`): a custom
liquid-glass fragment shader (`app/shaders/liquid_glass.frag`) for bars, buttons and sheets,
spring-driven interactions, the bundled Figtree font, and light/dark themes.

### Configuration

> **Current state:** Firebase and the AI key are disconnected while they're being set up again
> (`lib/firebase_options.dart` holds placeholder `demo-baymax` options and `.env` is blank).
> Everything can be tested locally with the Firebase emulators and an offline symptom matcher —
> see [`app/TESTING.md`](app/TESTING.md), which also lists the steps to reconnect.

The symptom reader needs an **NVIDIA API key** (build.nvidia.com) and the clinic finder works best
with a free **Geoapify** key. Copy the template and fill them in — step by step, including Firebase,
in [`docs/SETUP_GUIDE.md`](docs/SETUP_GUIDE.md):

```bash
cd app
cp .env.example .env
```

`.env` is gitignored — **do not commit it**. The key is compiled in at build time, so every
`flutter run` / `flutter build` needs `--dart-define-from-file=.env` (the Android Studio run
configuration already passes it). Without it the app still runs, but symptom analysis reports a
missing-key error. Anything compiled into an APK can be extracted, so for a public release move the
LLM call behind a server-side proxy (e.g. a Firebase Cloud Function). The Firebase config in `lib/firebase_options.dart`
and `android/app/google-services.json` contains client identifiers that are public by design;
protect that project with Firebase Security Rules rather than by hiding those files.

---

## Running it

```bash
cd app
flutter run --dart-define-from-file=.env
```

To test without Firebase or a key, run against the local emulators instead (`app/TESTING.md`):

```bash
cd app
firebase emulators:start --project demo-baymax
flutter run --dart-define=USE_FIREBASE_EMULATOR=true --dart-define=BAYMAX_OFFLINE_AI=true
```

Flash any sketch under `firmware/` from the Arduino IDE, pair the ESP32 over Bluetooth, then use
the app's device screen to connect. `docs/firmware/FLUTTER_INTEGRATION_GUIDE.md` documents the full
command/response protocol if you want to talk to the device without the app.

---

## Status

Working prototype with a production-grade app UI (2026-11 rebuild): analyzer clean, 36 engine
tests passing, every screen walked through on the Android emulator in light and dark mode. Before a
release: reconnect Firebase and the AI key (ideally behind a server-side proxy), set a real
application ID and release signing. `app/` has uncommitted changes on top of its last commit, so
check `git status` there before building on it.

> **Not a medical device.** Consumer-grade sensors, no clinical validation, no regulatory clearance.
> Nothing it reports should be used to make a medical decision.
