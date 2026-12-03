# Baymax OTC Recommendation Algorithm
## Implementation Guide for Flutter

---

## Table of Contents
1. [Architecture Overview](#1-architecture-overview)
2. [File Structure](#2-file-structure)
3. [Dependencies](#3-dependencies)
4. [Quick Start — Integration in 6 Steps](#4-quick-start)
5. [Function Reference](#5-function-reference)
6. [Alert Message Catalog](#6-alert-message-catalog)
7. [Vitals Thresholds Reference](#7-vitals-thresholds-reference)
8. [Out-of-Boundary Cases](#8-out-of-boundary-cases)
9. [LLM Prompt Design](#9-llm-prompt-design)
10. [UI Wiring Guide](#10-ui-wiring-guide)
11. [Error Handling](#11-error-handling)
12. [Security Notes](#12-security-notes)
13. [Limitations & Disclaimers](#13-limitations--disclaimers)

---

## 1. Architecture Overview

```
┌──────────────────────────────────────────────────────────┐
│                    Flutter UI Layer                       │
│  (Vitals input, symptom text field, Q&A chips, result)   │
└───────────────────────┬──────────────────────────────────┘
                        │ calls
┌───────────────────────▼──────────────────────────────────┐
│               BaymaxController (orchestrator)             │
│  Step 1 → analyzeVitals()                                │
│  Step 2 → standardizeSymptoms()  ←→ LLM Call #1          │
│  Step 3 → runSafetyChecks()                              │
│  Step 4 → matchCase()                                    │
│  Step 5 → getVerificationQuestion()                      │
│  Step 6 → submitVerificationAnswer()  ←→ LLM Call #2     │
└──┬────────────────────┬───────────────────┬──────────────┘
   │                    │                   │
┌──▼──────┐    ┌────────▼──────┐   ┌───────▼────────┐
│  Vitals │    │  Safety       │   │  Case/Decision │
│  Safety │    │  Engine       │   │  Engine        │
│  Check  │    │  (4 layers)   │   │  (14 cases)    │
└─────────┘    └───────────────┘   └────────────────┘
```

### The 4 Safety Layers (run in sequence, all must pass):

| Layer | Class | What It Checks |
|-------|-------|----------------|
| 1 | `VitalsSafetyCheck` | Temp, SpO2, HR thresholds |
| 2 | `RedFlagSymptomCheck` | 12 globally dangerous symptoms |
| 3 | `ContraindicationCheck` | Drug ↔ condition/allergy conflicts |
| 4 | `ComplexityCheck` | Multi-system presentations (≥4 systems) |

### The 2 LLM Calls:

| Call | Function | Input | Output |
|------|----------|-------|--------|
| #1 | `symptomStandardizer()` | Free-text description | `List<StandardSymptom>` |
| #2 | `evaluateVerificationAnswer()` | Question + user answer | Option index (int) |

---

## 2. File Structure

```
lib/baymax/
├── models/
│   └── baymax_models.dart          # All data types, enums, constants
├── core/
│   ├── baymax_safety.dart          # 4-layer safety engine
│   └── baymax_medication_engine.dart  # Case matching + decision logic
├── services/
│   └── baymax_llm_service.dart     # LLM API calls (symptom + verification)
└── baymax_controller.dart          # Main orchestrator (UI entry point)
```

---

## 3. Dependencies

Add to `pubspec.yaml`:

```yaml
dependencies:
  flutter:
    sdk: flutter
  http: ^1.2.0          # For LLM API calls
```

---

## 4. Quick Start

### Setup (once, in your DI/provider):

```dart
import 'package:your_app/baymax/services/baymax_llm_service.dart';
import 'package:your_app/baymax/baymax_controller.dart';

final llmService = BaymaxLlmService(
  config: BaymaxLlmConfig(
    apiKey: const String.fromEnvironment('ANTHROPIC_API_KEY'),
    // Or load from flutter_secure_storage
  ),
);

final baymaxController = BaymaxController(llmService: llmService);
```

---

### Step 1: Analyze Vitals

```dart
// Called immediately when vitals are received from sensor
final vitals = VitalsReading(
  temperatureCelsius: 38.7,
  spo2Percent: 96.0,
  heartRateBpm: 88,
  timestamp: DateTime.now(),
);

final vitalsResult = baymaxController.analyzeVitals(vitals);

if (vitalsResult.requiresEmergency) {
  // Show emergency alert immediately — STOP the flow
  showEmergencyDialog(vitalsResult.emergencyAlert!.message);
  return;
}
// Otherwise, continue to Step 2
```

---

### Step 2: Standardize Symptoms

```dart
// Called after user submits symptom description
final symptomResult = await baymaxController.standardizeSymptoms(
  rawDescription: 'I have a bad headache and my body is aching all over',
  vitals: vitals,
  vitalsSymptoms: vitalsResult.vitalsSymptoms,
  knownConditions: [KnownCondition.gastric_ulcer],  // from user profile
  knownAllergies: [],
  patientAge: 32,
);

if (!symptomResult.llmSuccess) {
  // Show non-blocking warning — algorithm continues with vitals symptoms only
  showSnackBar('Using basic symptom detection (network issue)');
}
```

---

### Step 3: Run Safety Checks

```dart
final safetyResult = baymaxController.runSafetyChecks();

// Show all safety alerts in UI (non-blocking warnings)
for (final alert in safetyResult.safetyResult.alerts) {
  displayAlert(alert);  // your UI method
}

if (!safetyResult.canProceed) {
  // Build escalation result and show it
  final result = baymaxController.buildEscalationResult();
  showRecommendationCard(result);
  return;
}
```

---

### Step 4: Match Case

```dart
final caseResult = baymaxController.matchCase();

if (!caseResult.hasMatch) {
  // No OTC case matched
  final result = baymaxController.buildNoMatchResult();
  showRecommendationCard(result);
  return;
}
```

---

### Step 5: Show Verification Question

```dart
final question = baymaxController.getVerificationQuestion()!;

// Display question in UI with option chips
showVerificationCard(
  question: question.question,
  options: question.options,
  onOptionSelected: (index, optionText) {
    // Go to Step 6 with the selected option
    handleVerificationAnswer(optionText: optionText, optionIndex: index);
  },
);
```

---

### Step 6: Submit Answer → Get Recommendation

```dart
Future<void> handleVerificationAnswer({
  required String optionText,
  required int optionIndex,   // pass -1 for free-text
}) async {
  // Show loading indicator
  setState(() => isLoading = true);

  final result = await baymaxController.submitVerificationAnswer(
    userAnswer: optionText,
    optionIndex: optionIndex,  // skips LLM if provided
  );

  setState(() => isLoading = false);

  // Show final recommendation card
  showRecommendationCard(result);
  
  // Reset for next session
  baymaxController.reset();
}
```

---

## 5. Function Reference

### `BaymaxController`

---

#### `analyzeVitals(VitalsReading vitals) → VitalsAnalysisResult`

Validates raw vitals against emergency thresholds.

| Field | Type | Description |
|-------|------|-------------|
| `vitals.temperatureCelsius` | `double` | Body temp in °C |
| `vitals.spo2Percent` | `double` | SpO2 0–100 |
| `vitals.heartRateBpm` | `int` | Heart rate BPM |
| `vitals.timestamp` | `DateTime` | Reading timestamp |

**Returns:** `VitalsAnalysisResult`

| Field | Type | Description |
|-------|------|-------------|
| `requiresEmergency` | `bool` | If true → stop, show emergency alert |
| `emergencyAlert` | `VitalsAlert?` | Alert with level + message |
| `vitalsSymptoms` | `List<StandardSymptom>` | Auto-derived (e.g. fever from temp) |

---

#### `standardizeSymptoms({...}) → Future<SymptomStandardizationResult>`

Calls LLM to parse free-text into `StandardSymptom` list.

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `rawDescription` | `String` | ✅ | User's symptom text |
| `vitals` | `VitalsReading` | ✅ | For LLM context hint |
| `vitalsSymptoms` | `List<StandardSymptom>` | ✅ | From Step 1 |
| `knownConditions` | `List<KnownCondition>` | ❌ | User medical history |
| `knownAllergies` | `List<DrugAllergy>` | ❌ | Known drug allergies |
| `patientAge` | `int?` | ❌ | For age-based warnings |

**Returns:** `SymptomStandardizationResult`

| Field | Description |
|-------|-------------|
| `symptoms` | Merged symptom list (LLM + vitals) |
| `llmSuccess` | Whether LLM call succeeded |
| `llmError` | Error message if failed |

---

#### `runSafetyChecks() → SafetyCheckStepResult`

Runs all 4 safety layers. Call after `standardizeSymptoms()`.

**Returns:** `SafetyCheckStepResult`

| Field | Description |
|-------|-------------|
| `safetyResult.alerts` | All safety alerts (iterate and display) |
| `safetyResult.blockedMedications` | Set of blocked drugs |
| `canProceed` | If `false` → call `buildEscalationResult()` |

---

#### `matchCase() → CaseMatchResult`

Maps merged symptoms to one of 14 clinical cases.

**Returns:** `CaseMatchResult`

| Field | Description |
|-------|-------------|
| `matchedCase` | Matched case with verification Q |
| `hasMatch` | If `false` → call `buildNoMatchResult()` |

---

#### `getVerificationQuestion() → VerificationQuestion?`

Returns the question to show to user. Pure getter — no network call.

| Field | Description |
|-------|-------------|
| `question` | Question text |
| `options` | List of option strings for chip display |
| `allowFreeText` | Whether to also show a text input |

---

#### `submitVerificationAnswer({userAnswer, optionIndex}) → Future<RecommendationResult>`

Final step. Evaluates user's answer → produces recommendation.

| Parameter | Description |
|-----------|-------------|
| `userAnswer` | Option text or free-text |
| `optionIndex` | 0-based index if tapped chip (skips LLM); -1 for free-text |

**Returns:** `RecommendationResult`

| Field | Description |
|-------|-------------|
| `primaryMedication` | Main recommended drug |
| `secondaryMedication` | Co-medication if any (e.g. ORS + Paracetamol) |
| `dosing` | Dose, frequency, max daily, interval |
| `safetyAlerts` | All accumulated alerts |
| `escalateToDoctor` | Whether to show doctor referral |
| `summary` | Full human-readable recommendation |
| `isWithinOtcBoundary` | Whether algorithm could make a recommendation |

---

### `BaymaxLlmService`

---

#### `symptomStandardizer({rawDescription, vitalsHint}) → Future<LlmSymptomResult>`

Maps natural language to `StandardSymptom` list via LLM.

---

#### `evaluateVerificationAnswer({question, userAnswer, patientContext}) → Future<LlmVerificationResult>`

Returns 0-based option index or -1 (declined/unclear).

---

#### `generatePatientSummary({result, language}) → Future<String>`

Generates a multilingual patient-friendly summary string.

| Parameter | Description |
|-----------|-------------|
| `result` | The `RecommendationResult` to summarize |
| `language` | ISO code: 'en', 'hi', 'mr', 'ta', etc. |

---

## 6. Alert Message Catalog

### Vitals Alerts

| Condition | Level | Message |
|-----------|-------|---------|
| Temp > 40.0°C | `emergency` | HYPERPYREXIA — seek emergency care |
| Temp < 35.0°C | `emergency` | HYPOTHERMIA — seek emergency care |
| Temp 39.5–40.0°C | `warning` | Very high fever — medical eval advised |
| SpO2 < 90% | `emergency` | CRITICAL SpO₂ — call emergency NOW |
| SpO2 90–94% | `warning` | Low SpO₂ — seek medical evaluation |
| HR > 130 bpm | `emergency` | Severe tachycardia — emergency care |
| HR 100–130 bpm | `warning` | Tachycardia — monitor |
| HR < 50 bpm | `warning` | Bradycardia — seek evaluation |

### Red Flag Symptoms (all level `emergency`, all escalate)

| Symptom | Alert |
|---------|-------|
| `blood_in_vomit` | Possible GI bleeding — emergency referral |
| `black_stool` | Possible melena (GI bleed) — emergency |
| `blood_in_stool` | Possible GI bleed/infection — emergency |
| `confusion` | Altered mental state — emergency |
| `seizures` | Emergency referral immediately |
| `fainting` | Possible cardiac/neuro cause — emergency |
| `low_spo2` | Do not self-medicate — emergency |
| `severe_weakness` | Possible serious illness — emergency |
| `no_urine` | AKI or severe dehydration — emergency |
| `chest_tightness` | Possible heart or lung cause — emergency (added 2026-11-25, pending doctor re-review) |
| `persistent_vomiting` | Can't keep fluids or medicine down — emergency (added 2026-11-25, pending doctor re-review) |
| Facial/lip/tongue swelling + breathing difficulty | ANAPHYLAXIS — call 112/911 |
| `breathing_difficulty` (standalone) | Cannot be managed OTC — emergency |
| `severe_abdominal_pain` | Possible serious internal cause — emergency |

### Contraindication Alerts

| Trigger | Drug Blocked | Level |
|---------|-------------|-------|
| Chronic liver disease | Paracetamol | `danger` |
| Heavy alcohol use | Paracetamol | `danger` |
| Gastric ulcer | Ibuprofen | `danger` |
| Kidney disease | Ibuprofen | `danger` |
| NSAID asthma | Ibuprofen | `danger` |
| Heart disease | Ibuprofen | `danger` |
| NSAID allergy | Ibuprofen | `danger` |
| Reduced urination | Ibuprofen | `danger` |
| Severe kidney impairment | Cetirizine | `danger` |
| Antihistamine allergy | Cetirizine | `danger` |
| No urine output | ORS (sole therapy) | `emergency` |
| Age < 12 years | (all) — caution | `warning` |
| Age > 65 years | NSAIDs — caution | `info` |

### Out-of-Boundary Alerts

| Condition | Message |
|-----------|---------|
| No case matched | No OTC case matches — consult doctor if worsens |
| ≥ 4 symptom systems | Multi-system complexity exceeds OTC scope |
| Fever + confusion | Possible meningitis/sepsis — emergency |
| All meds blocked | No viable OTC option — medical consultation required |

---

## 7. Vitals Thresholds Reference

### Temperature (°C)

| Range | Classification | Auto-Symptom | Action |
|-------|---------------|--------------|--------|
| < 35.0 | Hypothermia | — | EMERGENCY |
| 35.0 – 36.0 | Subnormal | — | Monitor |
| 36.1 – 37.2 | Normal | — | None |
| 37.3 – 38.0 | Mild fever | `mild_fever` | OTC possible |
| 38.1 – 39.0 | Fever | `fever` | OTC possible |
| 39.1 – 39.5 | High fever | `high_fever` | OTC + warning |
| 39.5 – 40.0 | Very high fever | `high_fever` | OTC + strong warning |
| > 40.0 | Hyperpyrexia | — | EMERGENCY — escalate |

### SpO2 (%)

| Range | Classification | Action |
|-------|---------------|--------|
| ≥ 95 | Normal | None |
| 90 – 94 | Low | Warning + `low_spo2` symptom |
| < 90 | Critical | EMERGENCY — all OTC blocked |

### Heart Rate (bpm)

| Range | Classification | Action |
|-------|---------------|--------|
| 50 – 60 | Mild bradycardia | Warning |
| < 50 | Bradycardia | Warning — seek evaluation |
| 60 – 100 | Normal | None |
| 100 – 130 | Tachycardia | Warning |
| > 130 | Severe tachycardia | EMERGENCY — escalate |

---

## 8. Out-of-Boundary Cases

The algorithm returns `isWithinOtcBoundary = false` and sets `escalateToDoctor = true` in these scenarios:

| Scenario | Root Cause | Recommended Action |
|----------|-----------|-------------------|
| Temp > 40°C | Hyperpyrexia | Emergency |
| SpO2 < 90% | Hypoxemia | Emergency |
| HR > 130 | Severe tachycardia | Emergency |
| Any red flag symptom | GI bleed, confusion, seizures, etc. | Emergency |
| Anaphylaxis pattern | Swelling + breathing difficulty | Call 112/911 |
| Fever + confusion together | Sepsis/meningitis pattern | Emergency |
| ≥ 4 symptom systems | Multi-system complexity | Doctor visit |
| All candidate medications blocked | Contraindications | Doctor visit |
| User reports throat swelling + breathing issue | Airway obstruction | Emergency |
| Severe abdominal pain | Possible surgical cause | Emergency |
| Blood in any body fluid | GI bleed | Emergency |
| No urine output | AKI/severe dehydration | Emergency |
| No case match | Symptom pattern unrecognized | Doctor if worsens |

---

## 9. LLM Prompt Design

### Symptom Standardizer System Prompt (key rules)

```
- Only output symptoms from the provided taxonomy list
- Output a JSON array of strings only — no markdown, no explanations
- Map conservatively — only include symptoms clearly described or strongly implied
- Never hallucinate symptoms
- Fever mapping:
    37.3–38.0°C → "mild_fever"
    38.1–39.0°C → "fever"
    > 39.0°C    → "high_fever"
```

### Verification Answer Evaluator (key rules)

```
- Output only: {"index": <number>, "reasoning": "<brief>"}
- Map to the SAFER/more conservative option if ambiguous
- Return -1 if answer is declined or unrelated
- Index range is 0 to (N-1) where N = number of options
```

### Fallback on LLM failure

If the LLM call fails (network error, timeout, API error):
- `symptomStandardizer` → returns vitals-derived symptoms only
- `evaluateVerificationAnswer` → returns `optionIndex = -1` (algorithm uses safe default)

Both fallbacks are **handled automatically** — the flow never crashes.

---

## 10. UI Wiring Guide

### Recommended Screen Flow

```
Screen 1: Vitals Input
  └── Fields: Temperature, SpO2, Heart Rate
  └── CTA: "Analyze Vitals"
  └── On submit → analyzeVitals() → if emergency, show alert dialog
  
Screen 2: Symptom Description
  └── Text area: "Describe your symptoms..."
  └── Optional: Medical history toggles (KnownCondition chips)
  └── Optional: Age input
  └── CTA: "Continue"
  └── On submit → standardizeSymptoms() → show parsed chips (optional)
  
Screen 3: Safety Check (auto, no user input)
  └── Run: runSafetyChecks() + matchCase()
  └── Display: Warning alerts as dismissable banners
  └── If escalate → jump to Result Screen with doctor referral
  
Screen 4: Verification Question
  └── Show: question.question as header
  └── Show: question.options as selectable chips/cards
  └── Optional: Free text if question.allowFreeText
  └── CTA: "Submit Answer"
  └── On submit → submitVerificationAnswer()
  
Screen 5: Result Card
  └── Show: primaryMedication.displayName
  └── Show: dosing.dose + dosing.frequency
  └── Show: dosing.notes as italic
  └── If secondaryMedication → show second card
  └── If escalateToDoctor → show red banner with escalationReason
  └── Show: All safetyAlerts as dismissable chips
  └── Disclaimer footer (required — see Section 13)
```

### Alert Level → Color Mapping

| Level | Color | Icon |
|-------|-------|------|
| `info` | Blue (#2196F3) | ℹ️ |
| `warning` | Orange (#FF9800) | ⚠️ |
| `danger` | Red (#F44336) | ⛔ |
| `emergency` | Deep Red (#B71C1C) | 🚨 |

---

## 11. Error Handling

### LLM API Error Recovery

```dart
final symptomResult = await baymaxController.standardizeSymptoms(...);

if (!symptomResult.llmSuccess) {
  // Non-critical: algorithm continues with vitals symptoms
  // Log error for telemetry
  debugPrint('LLM error: ${symptomResult.llmError}');
  showSnackBar('Using offline mode — enter symptoms manually if needed');
}
```

### Network Timeout

LLM service has a 15-second timeout by default. Override:

```dart
final llmService = BaymaxLlmService(
  config: BaymaxLlmConfig(
    apiKey: '...',
    timeout: const Duration(seconds: 10),
  ),
);
```

### Rate Limiting

Implement a `RateLimiter` wrapper if deploying at scale:

```dart
// Debounce multiple rapid calls from same session
// Cache symptom results within a 5-minute window per session
```

---

## 12. Security Notes

### API Key Management

```dart
// ❌ NEVER hardcode:
const apiKey = 'sk-ant-...';

// ✅ Use environment variable at build time:
const apiKey = String.fromEnvironment('ANTHROPIC_API_KEY');

// ✅ Or use flutter_secure_storage for runtime loading:
final storage = FlutterSecureStorage();
final apiKey = await storage.read(key: 'anthropic_api_key');
```

### Proxy Architecture (Recommended for Production)

```
Flutter App → Your Backend (proxy) → Anthropic API
```

Never expose your API key in the mobile app binary. Route LLM calls through a backend proxy that:
- Adds the API key server-side
- Rate limits per user
- Logs requests for safety auditing
- Masks PII before sending to LLM

### Data Privacy

- Do not log patient symptom descriptions with PII
- Anonymize vitals before sending to LLM (strip patient identifiers)
- Store recommendation results locally only (no cloud sync without consent)

---

## 13. Limitations & Disclaimers

### Mandatory Disclaimer (must be shown in app UI)

> **⚕️ Medical Disclaimer:** This tool provides general OTC medication guidance only. It is not a substitute for professional medical advice, diagnosis, or treatment. Always consult a qualified healthcare provider for medical decisions. In case of emergency, call your local emergency number immediately.

### Algorithm Limitations

| Limitation | Impact |
|------------|--------|
| Adult dosing only (18–65) | Pediatric/geriatric patients need separate guidance |
| 5 OTC drugs only | No antibiotics, controlled drugs, or prescriptions |
| 14 cases only | Complex or rare presentations will not match |
| English description only | LLM standardizer works best in English |
| No drug interaction checker | Does not check multiple OTC combinations |
| No chronic condition management | Acute presentations only |
| No pregnancy/lactation safety | Excluded — always consult a doctor |

### What the Algorithm Cannot Do

- Diagnose diseases
- Replace a doctor or pharmacist
- Handle pediatric dosing (< 12 years)
- Handle pregnancy or breastfeeding
- Account for all possible drug interactions
- Detect drug overdose history

---

*Baymax Algorithm v1.0 — Built for Flutter. Uses Claude Sonnet for LLM functions.*
