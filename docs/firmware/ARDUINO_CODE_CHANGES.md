# Arduino Code Update Summary

## Overview
Updated `io2v3.ino` to support mobile app integration with a state machine-based measurement flow.

---

## Key Features Implemented

### 1. **State Machine Architecture**
The device now operates in distinct states:
- `STATE_IDLE` - Waiting for app command
- `STATE_WAIT_FINGER` - Waiting for finger placement
- `STATE_MEASURING_HR_SPO2` - Collecting heart rate and SpO2 data
- `STATE_WAIT_TEMP` - Waiting for temperature change detection
- `STATE_MEASURING_TEMP` - Collecting temperature data
- `STATE_COMPLETE` - Displaying and sending results

### 2. **App Communication via Serial**
- Listens for "start" command from app
- Sends status updates during measurement
- Sends final data in structured format
- Sends error messages on failure

### 3. **Intelligent Averaging Algorithms**

#### Heart Rate Averaging
- Maintains circular buffer of 10 samples
- Only accepts HR between 40-200 bpm
- Continuous average calculation
- Requires minimum 3 samples before display

#### SpO2 Averaging  
- Maintains circular buffer of 15 samples
- Weighted calculation across buffer
- Only valid readings included

#### Temperature Averaging
- **Change Detection:** Waits for 0.5°C change from baseline before starting
- **Buffer:** Collects 20 samples over 10 seconds
- **Why?** Avoids capturing idle room temperature
- **Accuracy:** Moving average ensures stable reading

### 4. **User Instructions on Display**
- "Put finger on sensor" - For HR/SpO2 phase
- "Put your head near sensor" - For temperature phase
- Real-time measurement progress shown
- Final results displayed with 3 vital signs

### 5. **Data Structure for Transmission**
```
Format: DATA:HR=<value>,SPO2=<value>,TEMP=<value>
Example: DATA:HR=75,SPO2=98,TEMP=36.5
```

---

## Code Structure

### New Variables Added

**Measurement State:**
```cpp
MeasurementState currentState = STATE_IDLE;
```

**Buffers for Averaging:**
```cpp
// HR Buffer (10 samples)
int hrBuffer[10];
float avgHeartRate = 0;

// SpO2 Buffer (15 samples)
int spo2Buffer[15];
float avgSpo2 = 0;

// Temperature Buffer (20 samples)
float tempBuffer[20];
float avgTemp = 0;
```

**Temperature Change Detection:**
```cpp
float baselineTemp = 0;
bool tempChangeDetected = false;
const float TEMP_CHANGE_THRESHOLD = 0.5; // °C
```

### New Functions

#### Communication
- `handleSerialCommand()` - Reads incoming serial data
- `processCommand()` - Parses commands from app
- `sendToApp()` - Sends formatted responses
- `sendFinalDataToApp()` - Sends final reading data

#### State Handlers
- `handleIdleState()` - Waiting for command
- `handleWaitFingerState()` - Detection logic
- `handleMeasuringHRSpO2State()` - Collection phase
- `handleWaitTempState()` - Change detection
- `handleMeasuringTempState()` - Temperature collection
- `handleCompleteState()` - Result handling

#### Buffer Management
- `addToHRBuffer()` - Circular buffer addition
- `calculateAverageHR()` - HR averaging
- `addToSpo2Buffer()` - SpO2 buffer
- `calculateAverageSpo2()` - SpO2 averaging
- `addToTempBuffer()` - Temperature buffer
- `calculateAverageTemp()` - Temperature averaging

#### Display
- `showInstructions()` - Large text instructions
- `displayMeasurementProgress()` - Live progress display
- `displayTempProgress()` - Temperature measurement progress
- `displayFinalResults()` - Final results screen

---

## Measurement Flow Timing

```
Time    Event
----    -----
0s      App sends "start" → Device responds "ACK"
0-1s    Device waits for finger → "Put finger on sensor"
1s      Finger detected → Begin HR/SpO2 measurement
1-6s    Collect HR & SpO2 data (5 second stabilization + samples)
6s      Display: "Now measure temperature"
6-7s    Device reads baseline temperature
7s      User brings head near sensor
7-8s    Temperature increases by 0.5°C → Algorithm starts
8-18s   Collect 20 temperature samples over 10 seconds
18s     Measurement complete
18-21s  Display results on OLED
21s     Send data to app: "DATA:HR=75,SPO2=98,TEMP=36.5"
```

---

## Data Accuracy Features

### Heart Rate
- ✓ Filters invalid readings (40-200 bpm range)
- ✓ 10-sample rolling average
- ✓ Requires stabilization time
- ✓ Continues recording as sensor updates

### SpO2
- ✓ Calculated every sampling cycle
- ✓ 15-sample buffer for stability
- ✓ Moving average prevents noise

### Temperature
- ✓ Baseline established at room temperature
- ✓ Only starts averaging after 0.5°C rise
- ✓ 10-second collection window (20 samples)
- ✓ Prevents including idle environmental data

---

## Serial Communication Protocol

### From App to Device
```
Command: start\n
Purpose: Initiate measurement sequence
Response: ACK\n
```

### From Device to App
```
ACK                                     (Measurement started)
STATUS:HR_SPO2_MEASURING               (HR/SpO2 collection phase)
STATUS:TEMP_MEASURING                  (Temperature collection phase)
DATA:HR=75,SPO2=98,TEMP=36.5          (Final readings)
SUCCESS:Readings complete               (Confirmation)
```

### Error Messages
```
ERROR:HR/SPO2 measurement timeout
ERROR:Temperature measurement timeout
ERROR:Measurement already in progress
```

---

## Display Output Examples

### Waiting for Finger
```
Put finger
on sensor
```

### During Measurement
```
HR & SpO2
HR: 72 bpm
SpO2: 97%
Samples: 5
```

### Temperature Phase
```
Measuring Temp
Temp: 36 C
Samples: 15
```

### Final Results
```
=== FINAL RESULTS ===
HR: 75 bpm
SpO2: 98%
Temp: 36.5 C
```

---

## Important Configuration Values

You can adjust these constants:

```cpp
// Timing
const unsigned long STABILIZATION_TIME = 5000;      // 5 seconds
const unsigned long TEMP_MEASURE_DURATION = 10000;  // 10 seconds
const unsigned long MAX_READING_TIME = 60000;       // 60 seconds timeout

// Buffers
const int HR_BUFFER_SIZE = 10;        // Heart rate samples
const int SPO2_BUFFER_SIZE = 15;      // SpO2 samples
const int TEMP_BUFFER_SIZE = 20;      // Temperature samples

// Temperature Detection
const float TEMP_CHANGE_THRESHOLD = 0.5;  // 0.5°C required change
```

---

## Arduino Output (Serial Monitor)

When device starts:
```
BAYMAX Starting...
OLED: OK
MLX90614: OK
MAX30102: OK
System Ready!
```

When app sends command:
```
ACK
STATUS:HR_SPO2_MEASURING
STATUS:TEMP_MEASURING
DATA:HR=72,SPO2=97,TEMP=36.2
SUCCESS:Readings complete
```

---

## Testing Checklist

- [ ] Device responds with "ACK" when app sends "start"
- [ ] "Put finger on sensor" displays before measurement
- [ ] HR and SpO2 values increase as more samples are collected
- [ ] "Put head near sensor" displays after stabilization
- [ ] Temperature averaging only starts after detecting change
- [ ] Final results display on OLED for 3 seconds
- [ ] Data sent in correct format: `DATA:HR=X,SPO2=Y,TEMP=Z`
- [ ] All 3 values are reasonable (HR: 40-200, SpO2: 70-100, Temp: 35-39)
- [ ] Device returns to IDLE state after measurement

---

## Notes

- Baud rate: **115200**
- Each measurement takes approximately **20-30 seconds**
- Temperature baseline must be captured before user positions head
- Heart rate requires multiple beats (minimum 3 samples) for accuracy
- All display text is user-friendly and guides the measurement process
