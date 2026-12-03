# Architecture & Flow Diagrams

## System Architecture Overview

```
┌─────────────────────────────────────────────────────────────┐
│                    MOBILE APP (Flutter)                      │
│  ┌────────────────────────────────────────────────────────┐  │
│  │  User Interface                                         │  │
│  │  ├─ Start Button                                       │  │
│  │  ├─ Status Display (Waiting, Measuring, Complete)     │  │
│  │  ├─ Results Screen (HR, SpO2, Temp)                   │  │
│  │  └─ History/Storage                                   │  │
│  └────────────┬───────────────────────────────────────────┘  │
│               │                                               │
│               │ Bluetooth Serial (UART)                       │
│               │ ↕                                             │
│  ┌────────────┼───────────────────────────────────────────┐  │
│  │ HealthDeviceService                                    │  │
│  │ ├─ sendCommand("start\n")                            │  │
│  │ ├─ parseResponse(data)                               │  │
│  │ ├─ StreamController<String> responses                │  │
│  │ └─ StreamController<String> status                   │  │
│  └────────────┬───────────────────────────────────────────┘  │
└───────────────┼───────────────────────────────────────────────┘
                │
    ┌───────────┴──────────┐
    │                      │
    │  Wireless Protocol   │
    │  115200 Baud        │
    │  No Flow Control    │
    │                      │
    └───────────┬──────────┘
                │
┌───────────────┴────────────────────────────────────────────┐
│           ARDUINO + SENSORS (io2v3.ino)                    │
│                                                             │
│  ┌──────────────────────────────────────────────────────┐  │
│  │ Serial Communication Handler                         │  │
│  │ ├─ Receive: "start\n"                              │  │
│  │ └─ Send: "ACK", "STATUS:...", "DATA:...", "ERROR.."│  │
│  └──────────────────────────────────────────────────────┘  │
│                      ↓↑                                      │
│  ┌──────────────────────────────────────────────────────┐  │
│  │ State Machine (6 States)                             │  │
│  │ ├─ IDLE → WAIT_FINGER → MEASURING_HR_SPO2          │  │
│  │ ├─ WAIT_TEMP → MEASURING_TEMP → COMPLETE            │  │
│  │ └─ Handles all transitions                          │  │
│  └──────────────────────────────────────────────────────┘  │
│                      ↓↑                                      │
│  ┌──────────────────────────────────────────────────────┐  │
│  │ Sensor Management & Averaging                        │  │
│  │ ├─ HR Detector + 10-sample buffer                   │  │
│  │ ├─ SpO2 Calculator + 15-sample buffer               │  │
│  │ └─ Temp Sensor + Change Detection + 20-sample buffer│  │
│  └──────────────────────────────────────────────────────┘  │
│                      ↓↑                                      │
│  ┌──────────────────────────────────────────────────────┐  │
│  │ Hardware I2C Interface                               │  │
│  │ ├─ Wire_OLED (Pins 21 SDA, 22 SCL)                │  │
│  │ └─ Wire_Sensors (Pins 25 SDA, 26 SCL)             │  │
│  └──────────────────────────────────────────────────────┘  │
│                      ↓↑ ↓↑ ↓↑                                │
│  ┌──────────────┬─────────────┬──────────────┐             │
│  │              │             │              │              │
│  │   OLED       │  MAX30102   │  MLX90614    │             │
│  │  Display     │  (HR/SPO2)  │  (Temp)      │             │
│  │              │             │              │              │
│  └──────────────┴─────────────┴──────────────┘             │
└──────────────────────────────────────────────────────────────┘
```

---

## Data Flow - Complete Measurement Cycle

```
┌──────────────────────────────────────────────────────────────┐
│ TIME 0s: User taps "Start Measurement" in app               │
└──────────────────────┬───────────────────────────────────────┘
                       ↓
        App sends "start\n" over Bluetooth
                       ↓
┌──────────────────────────────────────────────────────────────┐
│ Arduino receives: "start"                                    │
│ ├─ Set currentState = STATE_WAIT_FINGER                     │
│ ├─ Reset all buffers                                        │
│ ├─ Send "ACK\n"                                             │
│ └─ Display: "Put finger on sensor"                         │
└──────────────────┬───────────────────────────────────────────┘
                   ↓
┌──────────────────────────────────────────────────────────────┐
│ TIME 0-10s: STATE_WAIT_FINGER                               │
│ ├─ Read IR value continuously                              │
│ ├─ Display: "Put finger on sensor" (waiting)              │
│ └─ When IR > 50000:                                         │
│    ├─ Set fingerDetected = true                            │
│    ├─ Set currentState = STATE_MEASURING_HR_SPO2           │
│    ├─ Reset HR/SPO2 buffers                               │
│    ├─ Send "STATUS:HR_SPO2_MEASURING\n"                   │
│    └─ Start collecting data                               │
└──────────────────┬───────────────────────────────────────────┘
                   ↓
┌──────────────────────────────────────────────────────────────┐
│ TIME 10-20s: STATE_MEASURING_HR_SPO2                         │
│ ├─ Read PPG (red + IR) values continuously                  │
│ ├─ Detect heartbeat events                                 │
│ ├─ Calculate HR from beat timing                           │
│ │  └─ Add to HR buffer (max 10 samples)                   │
│ │  └─ Calculate average HR                                │
│ ├─ Calculate SpO2 from ratio                              │
│ │  └─ Add to SpO2 buffer (max 15 samples)               │
│ │  └─ Calculate average SpO2                             │
│ ├─ Display progress:                                       │
│ │  "HR & SpO2"                                           │
│ │  "HR: 72 bpm"                                          │
│ │  "SpO2: 97%"                                           │
│ │  "Samples: 5"                                          │
│ └─ When stabilization time (5s) AND samples >= 3:        │
│    ├─ Set currentState = STATE_WAIT_TEMP                  │
│    ├─ Capture baseline temperature                        │
│    ├─ Display: "Now measure temperature"                  │
│    └─ Send "STATUS:TEMP_MEASURING\n"                     │
└──────────────────┬───────────────────────────────────────────┘
                   ↓
┌──────────────────────────────────────────────────────────────┐
│ TIME 20-25s: STATE_WAIT_TEMP                                │
│ ├─ Read temperature continuously                           │
│ ├─ Calculate change from baseline                          │
│ ├─ Display: "Put head near temp sensor"                    │
│ └─ When ΔT >= 0.5°C:                                      │
│    ├─ Set tempChangeDetected = true                       │
│    ├─ Set currentState = STATE_MEASURING_TEMP             │
│    ├─ Reset temp buffer                                   │
│    └─ Start collecting temperature samples               │
└──────────────────┬───────────────────────────────────────────┘
                   ↓
┌──────────────────────────────────────────────────────────────┐
│ TIME 25-35s: STATE_MEASURING_TEMP                            │
│ ├─ Read temperature continuously                           │
│ ├─ Add each reading to temp buffer (max 20 samples)       │
│ ├─ Calculate average temperature                          │
│ ├─ Display progress:                                       │
│ │  "Measuring Temp"                                      │
│ │  "Temp: 36.4 C"                                        │
│ │  "Samples: 15"                                         │
│ └─ When 10 seconds elapsed:                               │
│    ├─ Set currentState = STATE_COMPLETE                   │
│    └─ Store final readings in MeasurementData            │
└──────────────────┬───────────────────────────────────────────┘
                   ↓
┌──────────────────────────────────────────────────────────────┐
│ TIME 35-38s: STATE_COMPLETE                                 │
│ ├─ Display final results:                                  │
│ │  "=== FINAL RESULTS ==="                               │
│ │  "HR: 72 bpm"                                          │
│ │  "SpO2: 97%"                                           │
│ │  "Temp: 36.4 C"                                        │
│ ├─ Send to app:                                           │
│ │  "DATA:HR=72,SPO2=97,TEMP=36.4\n"                     │
│ │  "SUCCESS:Readings complete\n"                         │
│ ├─ Wait 3 seconds                                         │
│ ├─ Reset all variables                                    │
│ ├─ Set currentState = STATE_IDLE                          │
│ └─ Display: "Waiting for app..."                          │
└──────────────────┬───────────────────────────────────────────┘
                   ↓
        App receives data and displays results
                   ↓
        User can measure again or save result
```

---

## Serial Message Sequence Diagram

```
App                          Arduino
 │                              │
 │──────"start\n"───────────────>│
 │                         [Parse]
 │<─────────────"ACK\n"──────────│
 │                    [STATE_IDLE→WAIT_FINGER]
 │                    [Wait for finger on sensor]
 │                              │
 │     [5+ seconds]             │
 │                         [Finger detected]
 │<────────"STATUS:HR_SPO2_MEASURING\n"───
 │                   [STATE_MEASURING_HR_SPO2]
 │                   [Collecting HR/SPO2 data]
 │                              │
 │     [10+ seconds]            │
 │                      [HR/SPO2 stabilized]
 │<────────"STATUS:TEMP_MEASURING\n"──────
 │                      [STATE_WAIT_TEMP]
 │              [Waiting for temperature change]
 │                              │
 │     [5+ seconds]             │
 │                    [Temp change detected]
 │                 [STATE_MEASURING_TEMP]
 │                [Collecting temperature samples]
 │                              │
 │     [10+ seconds]            │
 │                      [All samples collected]
 │<───"DATA:HR=72,SPO2=97,TEMP=36.4\n"────
 │<────────"SUCCESS:Readings complete\n"──
 │                  [STATE_COMPLETE→IDLE]
 │                              │
 │ [Display results to user]    │
 │                         [Ready for next]
 │                              │
```

---

## Buffer & Averaging Flow

```
HEART RATE BUFFER (10 samples, circular)
┌─────────────────────────────────────┐
│ Heartbeat detected → Add to buffer  │
│  72 bpm                             │
│ [72, __, __, __, __, __, __, __, __] Avg=72
│  75 bpm                             │
│ [72, 75, __, __, __, __, __, __, __] Avg=73.5
│  73 bpm                             │
│ [72, 75, 73, __, __, __, __, __, __] Avg=73.3
│  74 bpm                             │
│ [72, 75, 73, 74, __, __, __, __, __] Avg=73.5
│  ...continues...                    │
│ [72, 75, 73, 74, 72, 73, 74, 75, 72] Avg=73.3
│ Buffer full - slide oldest out      │
│ [75, 73, 74, 72, 73, 74, 75, 72, 74] Avg=73.6
└─────────────────────────────────────┘
       Display to user: 74 bpm


SPO2 BUFFER (15 samples)
┌──────────────────────────────┐
│ Every sample cycle:          │
│ [97, 96, 98, 98, 97, 95...] │
│ Average: 96.8 → Display 97%  │
└──────────────────────────────┘


TEMPERATURE BUFFER (20 samples, only after change detected)
┌────────────────────────────────────────┐
│ Only starts after ΔT > 0.5°C           │
│ Baseline: 25.0°C (room temp)           │
│ User brings head near: 25.6°C (+0.6°C) │
│ Threshold triggered!                   │
│ Start collecting:                      │
│ [25.6, 26.1, 26.5, 27.2, 28.1, 31.0...│
│ ...34.2, 35.8, 36.2, 36.4, 36.3, 36.5]│
│ Average: 36.4°C → Send to app          │
└────────────────────────────────────────┘
```

---

## Temperature Change Detection Algorithm

```
Baseline Capture (First reading)
     ↓
baselineTemp = 25.0°C
     ↓
Continuous Monitoring
     ↓
Current: 25.1°C → Δ = 0.1°C (< 0.5 threshold)
Current: 25.2°C → Δ = 0.2°C (< 0.5 threshold)
Current: 25.3°C → Δ = 0.3°C (< 0.5 threshold)
Current: 25.4°C → Δ = 0.4°C (< 0.5 threshold)
Current: 25.5°C → Δ = 0.5°C (= threshold) ✓ TRIGGER!
     ↓
Start Averaging Algorithm
     ↓
Collect 20 samples over 10 seconds
     ↓
Calculate average: 36.4°C
     ↓
Send to app
```

---

## State Machine Detailed View

```
                 ┌─────────────┐
          ┌──────│   STATE_    │──────┐
          │      │    IDLE     │      │
          │      │             │      │
          │      └──────┬──────┘      │
          │             │             │
          │        "start"            │
          │        command            │
          │             ↓             │
          │      ┌─────────────┐      │
          │      │STATE_WAIT_  │      │
          │      │ FINGER      │      │
          │      │             │      │
          │      │ Waiting for │      │
          │      │ finger on   │      │
          │      │ sensor      │      │
          │      │ (IR>50000)  │      │
          │      └──────┬──────┘      │
          │             │             │
          │   Finger Detected         │
          │             ↓             │
          │      ┌─────────────────────┐
          │      │STATE_MEASURING_HR_  │
          │      │SPO2                 │
          │      │                     │
          │      │ Collecting samples  │
          │      │ 5+ sec stabilization│
          │      │ 3+ samples req'd    │
          │      └──────┬──────────────┘
          │             │
          │  Stabilized & samples OK
          │             ↓
          │      ┌─────────────────────┐
          │      │STATE_WAIT_TEMP      │
          │      │                     │
          │      │ Capturing baseline  │
          │      │ Waiting for temp    │
          │      │ change (ΔT > 0.5°C) │
          │      └──────┬──────────────┘
          │             │
          │   Change Detected
          │             ↓
          │      ┌─────────────────────┐
          │      │STATE_MEASURING_TEMP │
          │      │                     │
          │      │ Collecting samples  │
          │      │ 10 second duration  │
          │      │ 20 samples total    │
          │      └──────┬──────────────┘
          │             │
          │   Time Complete
          │             ↓
          │      ┌─────────────────────┐
          │      │STATE_COMPLETE       │
          │      │                     │
          │      │ Display results     │
          │      │ Send DATA message   │
          │      │ Reset variables     │
          │      └──────┬──────────────┘
          │             │
          └─────────────┘
         Return to IDLE


TIMEOUT (anywhere): → ERROR → STATE_IDLE (60 second max)
FINGER LOST (during HR/SPO2): → STATE_WAIT_FINGER
```

---

## OLED Display Evolution

```
┌─────────────────┐   ┌─────────────────┐   ┌─────────────────┐
│ BAYMAX          │   │ Put finger      │   │ HR & SpO2       │
│                 │   │ on sensor       │   │                 │
│                 │   │ Waiting...      │   │ HR: 72 bpm      │
│                 │   │                 │   │ SpO2: 97%       │
│                 │   │                 │   │ Samples: 5      │
│                 │   │                 │   │                 │
│                 │   │                 │   │                 │
└─────────────────┘   └─────────────────┘   └─────────────────┘
   (0 sec)              (1 sec)              (8 sec)

        ↓                    ↓                    ↓

┌─────────────────┐   ┌─────────────────┐   ┌─────────────────┐
│ Now measure     │   │ Measuring Temp  │   │=== FINAL      ===│
│ temperature     │   │                 │   │                 │
│                 │   │ Temp: 36.2 C    │   │ HR: 72 bpm      │
│                 │   │ Samples: 15     │   │ SpO2: 97%       │
│                 │   │                 │   │ Temp: 36.4 C    │
│                 │   │                 │   │                 │
│                 │   │                 │   │                 │
└─────────────────┘   └─────────────────┘   └─────────────────┘
   (15 sec)            (25 sec)             (35 sec)

        ↓                    ↓                    ↓

            Resets and returns to:
            "Waiting for app..."
```

---

## Communication Timing Diagram

```
Timeline (seconds)
0       5       10      15      20      25      30
│───────│───────│───────│───────│───────│───────│

[Wait Finger]
0────10s: User places finger

[Measuring HR/SPO2]
10──────────20s: Collect samples

[Wait Temp]
20───────────25s: Detect change

[Measuring Temp]
25──────────────35s: Collect samples

[Complete]
35──────38s: Send data & reset

Total: 20-30 seconds (includes user delays)
```

---

This comprehensive visual reference should help you understand the complete system architecture and flow!
