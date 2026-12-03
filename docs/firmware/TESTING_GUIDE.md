# Testing Guide - Before Building the App

Use this guide to verify your Arduino code works correctly before integrating with Flutter.

## Method 1: Arduino Serial Monitor (Easiest)

### Setup
1. Upload `io2v3.ino` to your board
2. Open Tools → Serial Monitor
3. Set Baud Rate to **115200**
4. Set line ending to **"Newline"**

### Test Procedure

**Step 1:** Verify startup
```
Expected Output (should appear automatically):
BAYMAX Starting...
OLED: OK
MLX90614: OK
MAX30102: OK
System Ready!
```

**Step 2:** Send start command
```
Type in the text field: start
Press Enter

Expected Response: ACK
```

**Step 3:** Follow instructions on OLED display
```
Display shows: "Put finger on sensor"
Action: Place your finger on the MAX30102 sensor
Display shows: "Finger detected" then "Measuring..."
```

**Step 4:** Watch serial monitor
```
You should see:
STATUS:HR_SPO2_MEASURING
[Wait 5-10 seconds for data collection]
STATUS:TEMP_MEASURING
```

**Step 5:** Follow temperature instruction
```
Display shows: "Put head near sensor"
Action: Move your head near the MLX90614 temperature sensor
Wait for ~10 seconds while temperature is collected
```

**Step 6:** View results
```
Display shows: All three values
Serial Monitor shows:
DATA:HR=72,SPO2=97,TEMP=36.2
SUCCESS:Readings complete
```

---

## Method 2: Python Serial Test (More Control)

Create a file `test_device.py`:

```python
import serial
import time

# Configure serial port
ser = serial.Serial('COM3', 115200, timeout=1)  # Change COM3 to your port
time.sleep(2)  # Wait for connection

def read_response(timeout=30):
    """Read response from device with timeout"""
    start_time = time.time()
    response = ""
    while time.time() - start_time < timeout:
        if ser.in_waiting:
            byte = ser.read().decode('utf-8', errors='ignore')
            response += byte
            if '\n' in response:
                print(f"← {response.strip()}")
                response = ""
        time.sleep(0.01)

def send_command(cmd):
    """Send command to device"""
    print(f"→ {cmd}")
    ser.write((cmd + "\n").encode())
    time.sleep(0.1)

try:
    print("Waiting for device startup messages...")
    read_response(timeout=5)
    
    print("\n[TEST] Starting measurement...")
    send_command("start")
    
    print("\n[TEST] Reading measurement phase messages...")
    read_response(timeout=45)  # Wait for complete measurement
    
    print("\n✓ Test completed!")

except KeyboardInterrupt:
    print("\nTest interrupted by user")
finally:
    ser.close()
```

Run with:
```bash
python test_device.py
```

---

## Method 3: Expected Serial Output Reference

### Complete Measurement Sequence

```
[Device Startup - automatic]
BAYMAX Starting...
OLED: OK
MLX90614: OK
MAX30102: OK
System Ready!

[Send: start]
ACK

[Waiting for finger]
[No output - OLED shows instruction]

[Finger detected]
STATUS:HR_SPO2_MEASURING

[Collecting samples - 5+ seconds]
[OLED shows: "HR & SpO2", "HR: 72 bpm", "SpO2: 97%", "Samples: 5"]

[Transition to temperature]
STATUS:TEMP_MEASURING

[Collecting temperature - 10 seconds]
[OLED shows: "Measuring Temp", "Temp: 36 C", "Samples: 15"]

[Measurement complete]
DATA:HR=72,SPO2=97,TEMP=36.2
SUCCESS:Readings complete

[Back to IDLE]
[OLED shows: "Waiting for app..."]
```

---

## What Each Message Means

| Message | What It Means | What You Should Do |
|---------|---------------|------------------|
| `ACK` | Device accepted start command | Continue - follow OLED instructions |
| `STATUS:HR_SPO2_MEASURING` | Device is collecting heart rate data | Keep finger on sensor, still |
| `STATUS:TEMP_MEASURING` | Device switched to temperature | Move head near temperature sensor |
| `DATA:HR=X,SPO2=Y,TEMP=Z` | Final readings ready | Parse and display to user |
| `SUCCESS:Readings complete` | Measurement successful | Show results to user |
| `ERROR:*` | Something went wrong | Check error message, retry |

---

## Common Issues & Fixes

### Issue: No output after startup
**Cause:** Serial connection not working  
**Fix:**
- Check USB cable
- Verify COM port in Device Manager (Windows) or System Report (Mac)
- Ensure baud rate is exactly **115200**
- Restart Serial Monitor

### Issue: "Place finger on sensor" never disappears
**Cause:** Sensor not detecting finger  
**Fix:**
- Check MAX30102 sensor I2C address (should be 0x57)
- Verify sensor is getting power (should have red/green LEDs)
- Make sure finger covers the sensor area
- Check I2C wire connections (pins 25 SDA, 26 SCL)

### Issue: Heart rate not increasing
**Cause:** Sensor not detecting pulse  
**Fix:**
- Wait longer - takes 2+ heartbeats to register
- Apply more finger pressure
- Check finger is clean and dry
- Ensure sensor is not near bright light

### Issue: Temperature shows "N/A"
**Cause:** MLX90614 sensor not connected  
**Fix:**
- Check sensor I2C address (should be 0x5A)
- Verify wire connections (pins 21 SDA, 22 SCL)
- Check sensor power
- If not available, code will skip and continue (OK)

### Issue: Values seem wrong
**Cause:** Sensor needs calibration or user error  
**Fix:**
- Wait full 10 seconds for temperature measurement
- Keep finger still for HR/SPO2 phase
- Ensure clean sensor
- Compare with known working device

---

## Verification Checklist

After uploading code, verify all these work:

### Hardware Checks
- [ ] OLED displays "BAYMAX" startup message
- [ ] LED lights on MAX30102 (red/green)
- [ ] MLX90614 sensor responds (if using temperature)
- [ ] Serial monitor shows startup messages

### Functionality Checks
- [ ] "start" command is recognized (ACK received)
- [ ] "Put finger on sensor" instruction displays
- [ ] HR increases as you keep finger on sensor
- [ ] SpO2 shows valid values (95-100% is normal)
- [ ] Temperature phase begins after stabilization
- [ ] Temperature increases when head near sensor
- [ ] Final data has all three values

### Data Format Checks
- [ ] Heart Rate: 40-200 range (normal: 60-100)
- [ ] SpO2: 70-100 range (normal: 95-100)
- [ ] Temperature: 35-39 range (normal: 36-37)
- [ ] Data format correct: `DATA:HR=X,SPO2=Y,TEMP=Z`

---

## Adjusting for Your Needs

If measurements are too fast/slow, edit these in `io2v3.ino`:

```cpp
// Make stabilization shorter (less than 5000) for faster HR detection
const unsigned long STABILIZATION_TIME = 3000;

// Make temperature collection longer for more stable readings
const unsigned long TEMP_MEASURE_DURATION = 15000;

// Increase buffer sizes for more averaging (more stable but slower)
const int HR_BUFFER_SIZE = 15;  // was 10
const int TEMP_BUFFER_SIZE = 30; // was 20
```

---

## Ready for App?

Once all checks pass ✓, you're ready to build the Flutter app:

1. Create new Flutter project
2. Copy `HealthDeviceService` from `FLUTTER_INTEGRATION_GUIDE.md`
3. Implement measurement screen UI
4. Test wireless connection with Bluetooth
5. Verify data transmission works

---

## Sample Test Results

**Test 1: Fresh Start**
```
→ start
← ACK
← STATUS:HR_SPO2_MEASURING
← STATUS:TEMP_MEASURING
← DATA:HR=72,SPO2=97,TEMP=36.2
← SUCCESS:Readings complete
✓ PASS
```

**Test 2: Multiple Measurements**
```
→ start
← ACK
← STATUS:HR_SPO2_MEASURING
← STATUS:TEMP_MEASURING
← DATA:HR=75,SPO2=98,TEMP=36.5
← SUCCESS:Readings complete

→ start
← ACK
← STATUS:HR_SPO2_MEASURING
← STATUS:TEMP_MEASURING
← DATA:HR=73,SPO2=97,TEMP=36.3
← SUCCESS:Readings complete
✓ PASS
```

---

## Serial Port Finder

**Windows:**
- Device Manager → Ports (COM & LPT) → Look for "USB Serial Port"

**Mac:**
- Terminal: `ls /dev/tty.*` → Look for `/dev/tty.usbserial*`

**Linux:**
- Terminal: `ls /dev/ttyUSB*` or `ls /dev/ttyACM*`

---

**You're all set! Once testing succeeds, your Arduino is ready for the Flutter app.** 🎉
