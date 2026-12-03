# Baymax app — ground-up redesign (2026-11)

Goal: a production-quality rebuild of every screen with **real liquid glass** (refraction shader,
not frosted blur) and fluid, spring-driven interactions. The medicine recommendation and safety
algorithm (`lib/baymax/`) keeps its behaviour; only bugs get fixed.

Screens from the emulator walkthrough (light and dark): [`redesign-screens.png`](redesign-screens.png).

## Design system ("Calm Liquid")

- **Palette** (AA contrast checked): primary teal `#0E7490` (dark mode `#22D3EE`), health green
  `#047857`, danger `#DC2626`, warning `#B45309`, info `#2563EB`; ink text `#0B2530`, secondary
  `#4A6470`. Dark: ink `#04141A`, surfaces `#0B232B`/`#12313B`, text `#E6F6F9`/`#9FBCC6`.
- **Type**: Figtree (bundled variable font, OFL), tabular figures for vitals.
- **Shape**: radii 14 / 20 / 28, pills fully rounded. Rounded Material icons only.
- **Motion**: springs for press/selection (jelly), 150–300 ms for micro-interactions, staggered
  entrances (40 ms), respects `MediaQuery.disableAnimations`.
- **Layers**: animated aurora background → solid "surface" content cards → liquid-glass chrome
  (tab bar, headers, floating action bars, primary buttons, sheets, dialogs, segmented controls).

## Liquid glass

- `shaders/liquid_glass.frag`: single-pass backdrop shader (`ImageFilter.shader` in a
  `BackdropFilter`): analytic rounded-rect SDFs merged with a smooth minimum (up to 3 shapes),
  lens-profile refraction at the rim, dispersion, two-light specular rim, sheen, tint.
  Works on Impeller **Vulkan and OpenGLES** (the `liquid_glass_renderer` package crashes on
  OpenGLES — e.g. the Android emulator — because of its offscreen geometry pass).
- `lib/core/glass/`: `GlassRuntime` (capability check, user toggle, crash guard),
  `GlassStyle`/`GlassTheme` presets, `LiquidGlass` widget/render object (repaints on scroll and
  route animations because the shader works in global coordinates), frosted fallback.
- Fluid components: `LiquidButton` (jelly squash + touch droplet that bulges the glass),
  `GlassNavBar` (droplet indicator that stretches with velocity and merges with the bar).

## Architecture

```
lib/
  main.dart, app.dart          bootstrap, MaterialApp, themes
  baymax/                      recommendation + safety algorithm (unchanged behaviour)
  config/                      build-time config
  core/  glass/ theme/ motion/ widgets/ utils/
  data/  models/ repositories/ typed Firestore access (field names unchanged)
  services/                    device (Bluetooth), notifications, PDF, settings, clinics
  features/ auth/ shell/ home/ checkup/ medications/ visits/ profile/ settings/
```

## Checklist

- [x] Liquid glass spike on emulator (OpenGLES) — custom shader renders
- [x] Design system: tokens, theme, font, aurora, motion, components
- [x] Data layer + app shell (lazy tabs, permission prompts only in context)
- [x] Auth: welcome/login, sign-up, forgot password, onboarding (profile + medical history + permissions)
- [x] Home dashboard (vitals trends, today's doses, check-up medicines, next visit, recent check-ups)
- [x] Check-up flow (vitals → symptoms → question → result) + history (trends, filters) + details (delete)
- [x] Medications (today timeline, adherence ring, dose locks, courses, add/edit with compartment picker)
- [x] Visits (upcoming/past, clinic finder with Overpass fallbacks, planning with reminders)
- [x] Profile, edit profile, settings (theme, liquid glass toggle + preview, units, reminders, delete account), legal
- [x] Algorithm review, analyzer clean, 36 tests, emulator walkthrough of every page (light + dark)
- [x] App icon (legacy, adaptive, themed) and launch screen matching the app

## Glass rendering notes (learned on the emulator)

- **Frost is blurred inside the shader** (17-tap disc). Composing `ImageFilter.blur` with the
  shader filter hands the shader a cropped, offset texture, which drew glass in the wrong place.
- **Glass inside glass is drawn directly** (tint, sheen, lit rim — no second backdrop read).
  A backdrop filter nested in another one gets a different coordinate space on Impeller; a button
  in a glass card, dialog or sheet showed the wrong pixels. `LiquidGlass` detects an ancestor
  through an inherited scope.
- Bars carry more tint and a light frost so labels stay readable over any content; dispersion is
  0.12 (higher read as a glitch on text). Light-mode primary glass uses the deeper teal for AA
  contrast on white labels.
- Pages fade scrolled content under the status bar and behind the floating bottom action.

## Walkthrough fixes (2026-11-24/25)

Startup hang on a signed-out first launch (session never left "starting"); reminders fell back to
UTC because Android reports the legacy zone "Asia/Calcutta" (now the full tz database + a fixed
offset fallback); a medicine added in the evening showed its morning dose as missed; buttons,
chips and tabs exposed no tap action to screen readers; check-up steps kept the previous step's
scroll position; tab pages could show a stale back arrow; long opening hours overflowed; the
clinic search could hang ~75 s when Overpass is down (now ≤ 25 s with an "Open Maps" fallback);
check-up medicines were missing from Home; test-mode readings skewed History trends.

## Algorithm changes (behaviour per docs/IMPLEMENTATION.md, doctor-reviewed)

- Implemented spec rules that were missing: severe kidney impairment blocks cetirizine (and
  ibuprofen); over 65 → ibuprofen caution (info only); an antihistamine allergy stored as a
  condition blocks cetirizine.
- "Already taking" now matches by ingredient (generic and common brand names, combination
  products), so the person's own "Dolo 650" counts as paracetamol.
- Added at the owner's request (2026-11-25, **pending doctor re-review**): `chest_tightness` and
  `persistent_vomiting` are global red flags (emergency, every medicine blocked). Both are in the
  symptom picker's "Urgent" group and in the disclaimer.

## Services (2026-11-25)

- Symptom reader: NVIDIA's OpenAI-compatible API by default (`BAYMAX_API_KEY`, model
  `nvidia/nemotron-3.5-bolt-e4b`, both overridable in `.env`); replies are parsed leniently because
  not every model supports OpenAI's JSON mode.
- Clinic finder: Geoapify Places (OpenStreetMap data, `GEOAPIFY_API_KEY`) with the public Overpass
  servers as fallback.
- Firebase: `flutterfire configure` is all it takes; emulator builds always use the separate demo
  options (`lib/config/demo_firebase_options.dart`).
- Bluetooth asks only for "Nearby devices" (no location) and offers to switch Bluetooth on.
- Step-by-step setup and the hardware test: `docs/SETUP_GUIDE.md`.
