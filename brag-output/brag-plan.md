# Baymax — phone UI loop (brag-slim)

**What it is:** a check-up device + app that measures vitals, reads how you feel, and releases a common medicine only when six safety walls agree.
**For:** households, check-up booths and outreach, where people self-medicate without anyone asking if it's safe.
**Sets it apart:** the medicine comes out of a locked compartment only after a full check-up and a doctor-reviewed rule engine — and then it's dose-locked.
**Visual hook:** live vitals counting up on a real Baymax reading, then one tablet dispensed and the button turning into "Next dose in 6 h 0 min".
**Real UI shown:** the app's own screens, rebuilt from its theme (Calm Liquid dark: #04141A, primary #22D3EE, success #34D399, Figtree) and its own copy.
**Tone:** `polished` / `app-store` — calm, smooth, no captions (the website around it explains).
**Format:** vertical phone screen, 390×872 CSS px rendered at 2×, 30 fps, 20 s, **muted seamless loop** (it autoplays muted on the website, so there is no soundtrack).
**Share line:** Check up first. Medicine only when it's safe — Baymax, from vitals to one dispensed tablet in 20 seconds.

Fictional data: the user is "Asha" (as in the app's own screenshots); readings are the firmware demo values (HR 72, SpO₂ 98, 36.6 °C).

## Storyboard (seconds)

| # | Time | Screen | What happens |
|---|---|---|---|
| 1 | 0.0–2.5 | Home | "Good evening, Asha". Finger taps **Start a check-up** at 2.2. |
| 2 | 2.5–7.2 | Your vitals | "Baymax connected". Tap **Take reading** (3.5). Ring fills; "Put your finger on the sensor" → HR 58→72, SpO₂ 94→98; "Now hold your forehead near the sensor" → 36.6 °C; "Reading complete", Normal chips. Tap **Continue** (7.0). |
| 3 | 7.2–11.0 | How do you feel? | Tap **Fever** (8.1) and **Sneezing** (8.7); type "Started last night"; tap **Analyse** (10.4) → "Analysing…". |
| 4 | 11.0–13.6 | One quick question | "What Baymax understood": Fever, Sneezing. Baymax asks the C01 allergy question; tap **None of the above** (13.2). |
| 5 | 13.6–16.9 | Your results | Self-care. Paracetamol 650 mg + Cetirizine; dose table, "Compartment 1 in your Baymax"; slow scroll; tap **Save to history** (16.3) → toast. |
| 6 | 16.9–19.5 | Medicines | Paracetamol (650mg), 0 of 3 in the last 24 h. Tap **Dispense a dose** (17.9) → "Dispensing…" → toast "marked as taken", 1 of 3, button locks to **Next dose in 6 h 0 min**. |
| 7 | 19.5–20.0 | → Home | Dip back to Home; frame 600 = frame 0, so it loops seamlessly. |

Transitions: iOS-style push (old slides left and fades, new slides in from the right) inside the check-up; tab switch to Medicines is a soft rise; the loop closes with a dip. Every tap shows a finger dot, a press and a ripple.

Poster: frame 0 (Home, settled) — the loop starts on it, so baking a different frame 0 would flash every loop.
