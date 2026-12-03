# Baymax — going live: Firebase, API keys, phone build, hardware test

Everything in the app is ready; these steps connect the real services. Do them in order.
Commands are PowerShell, run from `D:\PROJECT\Baymax\app` unless noted.

Before you start, make the tools callable in the current PowerShell window:

```powershell
$env:Path = "C:\flutter\src\flutter\bin;$env:LOCALAPPDATA\Pub\Cache\bin;$env:APPDATA\npm;" + $env:Path
```

---

## Part 1 — Firebase project (console.firebase.google.com)

A Firebase project *is* a Google Cloud project, so you don't need to create anything in the Google
Cloud console first. Everything here fits in the free Spark plan; no billing account needed.

1. **Create the project.** Open https://console.firebase.google.com → **Create a project**.
   - Name: `Baymax`. Note the **project ID** it shows under the name (e.g. `baymax-1a2b3`); you'll
     need it below.
   - Gemini in Firebase: optional (not used by the app).
   - Google Analytics: **turn off** (the app doesn't use it) → **Create project** → **Continue**.
2. **Turn on email sign-in.** Left menu → **Build → Authentication → Get started** →
   **Sign-in method** tab → **Email/Password** → enable the first switch only → **Save**.
   - Optional: **Templates** tab → **Password reset** → set the sender name to `Baymax`.
3. **Create the database.** **Build → Firestore Database → Create database**.
   - Edition: **Standard**.
   - Location: **asia-south1 (Mumbai)** if your users are in India. This can never be changed.
   - Start in **production mode** → **Create**. (Our own rules go in at step 6.)
4. **Sign the CLI in.** In PowerShell:

   ```powershell
   firebase login
   ```

   A browser opens; sign in with the same Google account and allow access.
5. **Connect the app** (registers the Android app and writes its config):

   ```powershell
   dart pub global activate flutterfire_cli
   ```

   ```powershell
   flutterfire configure --project=YOUR-PROJECT-ID --platforms=android
   ```

   It finds the package name (`com.example.baymaxv1`) in the Android project, registers the
   app in Firebase, rewrites `lib/firebase_options.dart`, adds `android/app/google-services.json` and updates
   the Gradle files. Nothing else needs editing: the app detects the real project by itself.
   > The package name `com.example.baymaxv1` is fine for testing. If you'll publish to the Play
   > Store, choose the final ID (e.g. `com.yourname.baymax`) **before** this step and ask me to
   > switch it: Firebase registers apps per package name.
6. **Publish the security rules** (each user can only read and write their own data):

   ```powershell
   firebase deploy --only firestore:rules --project YOUR-PROJECT-ID
   ```

   Check it in the console: **Firestore Database → Rules** should show `match /users/{uid}/{document=**}`.
   No indexes are needed; the app only uses single-field queries.

### Optional — lock down the Firebase API key (Google Cloud console)

The key in `google-services.json` is meant to be public, but you can limit what it can do:
https://console.cloud.google.com → pick the project → **APIs & Services → Credentials** →
**Android key (auto created by Firebase)** → *Application restrictions*: **Android apps** → add the
package name and your signing certificate's SHA-1 (`cd android; .\gradlew signingReport`). Do this
after testing works, and re-check sign-in afterwards: a wrong SHA-1 blocks the app.

---

## Part 2 — NVIDIA API key (symptom reader)

The AI only turns the typed description into symptom codes; all medical decisions are made by the
app's rule engine.

1. Go to https://build.nvidia.com and sign in (a free NVIDIA account / Developer Program).
2. Open a chat model — the app's default is **nvidia/nemotron-3.5-bolt-e4b** — and click
   **Get API Key** (or profile menu → **API Keys** → **Generate**). Copy the key; it starts with
   `nvapi-`.
3. Put it in `app\.env` (gitignored — never paste keys into chat or commit them):

   ```
   BAYMAX_API_KEY=nvapi-…
   ```

   To use another model, add `BAYMAX_LLM_MODEL=` with the model ID shown on its build.nvidia.com page.
4. If test calls fail with **401** or **404 "Function not found for account"**, the key's NVIDIA
   organization needs the *Public API Endpoints* permission: generate the key while signed into your
   personal organization, or ask NVIDIA support on the developer forum.

## Part 3 — Geoapify key (clinic finder)

Geoapify serves OpenStreetMap places from its own servers, so the clinic search no longer depends on
the overloaded public Overpass servers (they stay as an automatic fallback).

1. Sign up at https://myprojects.geoapify.com (free plan: 3,000 credits/day, no card).
2. **Create project** → name it `Baymax` → copy the **API key**.
3. Add it to `app\.env`:

   ```
   GEOAPIFY_API_KEY=…
   ```

The Visits screen then shows "Powered by Geoapify", as the free plan's terms ask.

**Want even richer results?** Google Places API (New) has ratings, live "open now" and better phone
coverage (5,000 free Nearby Searches a month), but it needs a billing account on the Google Cloud
project. Ask if you want it added.

---

## Part 4 — Build on your phone

1. Phone: **Settings → About phone** → tap **Build number** 7 times → back to **Settings → System →
   Developer options** → turn on **USB debugging**. Plug it in and tap **Allow** on the phone.
2. Check it's visible:

   ```powershell
   flutter devices
   ```

3. Run the real build (fast release mode, real Firebase and keys):

   ```powershell
   flutter run --release --dart-define-from-file=.env
   ```

   Or build an APK to install or share:

   ```powershell
   flutter build apk --release --dart-define-from-file=.env
   ```

   The APK is `build\app\outputs\flutter-apk\app-release.apk`. (It's signed with the debug key —
   fine for testing; the Play Store needs a release key.)
4. In the app: create your account, finish onboarding, and allow notifications when asked.

## Part 5 — Hardware test (ESP32 + phone)

1. Flash `firmware/iotV302/iotV302.ino` from the Arduino IDE (ESP32 Dev Module, 115200 baud, a
   partition scheme with room for Bluetooth; libraries in `firmware/libraries.txt`). The Serial
   Monitor should end with `System Ready!` (`docs/firmware/TESTING_GUIDE.md` has the serial checks).
2. Phone **Settings → Bluetooth** → pair **BAYMAX**.
3. App → Home → Bluetooth button → **Connect**. Allow **Nearby devices** when asked (and turn
   Bluetooth on if prompted). The red badge on the button disappears when connected.
4. **Check-up** → **Take reading**: finger on the MAX30102 until the OLED says so, then the sensor
   near the forehead. Readings appear in the app; continue to symptoms and results.
5. **Dispensing**: a check-up that recommends paracetamol adds it to Medicines → **Dispense a dose**
   should turn compartment 1. Add your own medicine in compartment 5 or 6 and use **Take** at its
   reminder time to test those servos.
6. **Reminders**: add a medicine with a reminder a few minutes ahead and lock the phone.

### If something fails

| Symptom | Likely cause |
|---|---|
| App shows “Firebase isn’t connected” | `flutterfire configure` didn't run, or the build used old files — rebuild |
| Sign-up fails with "network" or "operation not allowed" | Email/Password not enabled (Part 1, step 2) |
| "Missing or insufficient permissions" | Rules not deployed (Part 1, step 6) |
| "We couldn't read your symptoms" | NVIDIA key missing/blocked (Part 2); run with `flutter run` to see the HTTP status in the log |
| Clinic search says the map service is busy | Geoapify key missing or quota used up (Part 3) |
| Device won't connect | Not paired in Bluetooth settings, or another phone is connected to it |
