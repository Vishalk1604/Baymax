# BAYMAX Bluetooth Setup Guide

## Quick Start

### 1. Device Pairing (One-time Setup)

**On Android Phone:**
1. Go to **Settings → Bluetooth**
2. Enable Bluetooth
3. Wait for **"BAYMAX"** to appear in "Available devices"
4. Tap **"BAYMAX"**
5. When asked for PIN, enter **1234** (default for HC-05) or **0000**
6. Once paired, "BAYMAX" will appear under "Paired devices"

**On iPhone:**
1. Go to **Settings → Bluetooth**
2. Enable Bluetooth
3. Wait for **"BAYMAX"** to appear
4. Tap **"BAYMAX"**
5. Device should pair automatically (iOS doesn't require PIN for most devices)

### 2. Running the Flutter App

After pairing:
1. Launch the Flutter app
2. Tap **"Connect to BAYMAX"**
3. App should show **"Connected"**
4. Tap **"Start Measurement"**
5. Follow on-screen instructions (place finger on sensor, then head near temp sensor)
6. Results display automatically

---

## Hardware Connection

If using **HC-05 Bluetooth Module** (external):

```
HC-05     →  ESP32
VCC       →  5V (or 3.3V)
GND       →  GND
TX        →  GPIO 16 (RX)
RX        →  GPIO 17 (TX)
```

**ESP32 Built-in Bluetooth:** No additional wiring needed - software configured only.

---

## Bluetooth Communication Protocol

### Command Sequence

```
APP                          DEVICE (ESP32)
|                               |
| ---- "start\n" ----------->  |
|                         (Receives command)
| <---- "ACK" ------------|
|                         (Starts state machine)
|                         (Waits for finger)
| <--- "STATUS:HR_SPO2_..." --|
|                         (Measuring HR/SpO2 for 5 sec)
| <--- "STATUS:TEMP_..." ----|
|                         (Measuring Temp for 10 sec)
| <--- "DATA:HR=X,SPO2=Y,..." |
|                         (Readings complete)
| <--- "SUCCESS:..." ---------|
|                         (Back to IDLE)
```

### Message Formats

**From App:**
```
start\n
```

**From Device:**
```
ACK
STATUS:HR_SPO2_MEASURING
STATUS:TEMP_MEASURING
DATA:HR=72,SPO2=98,TEMP=36.45
SUCCESS:Readings complete
ERROR:Measurement timeout
```

---

## Bluetooth Settings on Device

The device broadcasts with these settings:

- **Device Name:** BAYMAX
- **Baudrate:** Not applicable (Bluetooth uses default pairing)
- **PIN:** 1234 (if using HC-05 external module)
- **Service:** SerialPortServiceClass_UUID
- **Protocol:** RFCOMM (standard serial Bluetooth)

---

## Troubleshooting

### BAYMAX Not Visible in Bluetooth Settings

**Cause:** Device not powered on or not broadcasting

**Solutions:**
1. Check ESP32 power supply (5V or USB)
2. Check serial monitor - should show "Bluetooth: Waiting for connection..."
3. Reset ESP32 with power button
4. Verify `SerialBT.begin("BAYMAX");` is in your code
5. Check if another app is already connected

**Enable Pairing Mode (if using HC-05):**
- Press button on HC-05 module until LED blinks slowly
- Device should appear in 30 seconds

---

### Connection Fails After Pairing

**Cause:** Device already connected to another app/phone

**Solutions:**
1. Force close Flutter app completely
2. Go to Bluetooth Settings and tap "Forget" BAYMAX
3. Restart ESP32
4. Re-pair the device
5. Launch Flutter app and connect

**Try different PIN if pairing asks:**
- `1234` (HC-05 default)
- `0000` (HC-06 default)
- `9999` (Alternative)

---

### Connected But No Data Received

**Cause:** Message format or parsing issue

**Solutions:**
1. Open Serial Monitor in Arduino IDE at 115200 baud
2. Check debug messages showing Bluetooth status
3. Verify app is reading incoming messages correctly
4. Check if messages end with `\n` (newline character)
5. Ensure message parsing in Flutter matches format exactly

**Debug Commands:**
```
Open Arduino IDE Serial Monitor
Check that device shows:
"BAYMAX Starting..."
"Bluetooth: Waiting for connection..."
```

---

### Bluetooth Connection Drops

**Cause:** Interference or distance too far

**Solutions:**
1. Keep phone and device within 10 meters
2. Avoid metal objects between phone and device
3. Move away from Wi-Fi routers and microwaves
4. Reconnect app
5. Restart Bluetooth on phone

---

### Partial Readings

**Cause:** Finger removed during measurement or temp sensor not ready

**Solutions:**
1. Keep finger on sensor throughout entire HR/SpO2 measurement
2. Wait for baseline temp reading before approaching sensor
3. Keep head 2-3 cm from temp sensor
4. Don't move abruptly during measurement

---

### Flutter App Crashes on Connect

**Cause:** Missing permissions or initialization issue

**Solutions:**
1. Check Android permissions in manifest
2. Grant app permission to access Bluetooth (Settings → Apps → Your App)
3. Verify `pubspec.yaml` has `flutter_bluetooth_serial` dependency
4. Run `flutter clean && flutter pub get`
5. Rebuild app: `flutter run`

---

## Advanced Configuration

### Change Device Name

In `iotv3.ino`, modify line:
```cpp
SerialBT.begin("BAYMAX");  // Change to your desired name
```

Then re-upload code.

### Change Pairing PIN (HC-05 Only)

Connect AT commands:
```
AT+PSWD=9999
```

### Increase Bluetooth Range

Add to setup():
```cpp
SerialBT.begin("BAYMAX", true);  // true enables SPP (higher power)
```

---

## Testing the Connection

### Method 1: Android Bluetooth Terminal App

1. Install "Bluetooth Terminal" from Play Store
2. Open app and connect to BAYMAX
3. Type: `start` and press Send
4. Should receive: `ACK`
5. Device will ask for measurements

### Method 2: Arduino Serial Monitor + Bluetooth

1. Open Arduino IDE Serial Monitor at 115200 baud
2. Watch debug messages
3. Manually send `start\n` from app
4. Monitor shows what device receives/sends

### Method 3: Flutter Debug Output

```dart
// Add to Flutter app
print('Received: $message');  // Shows in VS Code debug console
```

---

## Performance Notes

- **Connection Time:** 2-3 seconds
- **Message Delay:** <100ms per message
- **Measurement Time:** 15-20 seconds total (5s HR/SpO2 + 10s Temp)
- **Data Accuracy:** Same as USB serial (no loss)
- **Range:** Typical 10-50 meters depending on obstacles

---

## Security Considerations

- Default PIN (1234) is visible in documentation
- Change to custom PIN in production: `AT+PSWD=XXXX`
- No encryption on standard Bluetooth serial
- For sensitive health data, consider adding encryption in app

---

## Common AT Commands (HC-05/HC-06)

If you need to configure module with AT mode:

```
AT+NAMEBAYMAX    // Set name
AT+PSWD1234      // Set PIN
AT+BAUDx         // Set baud rate
AT+ROLE0         // Slave mode (default)
AT+INQ           // Inquiry devices
```

---

## Support Checklist

Before troubleshooting, verify:
- [ ] BAYMAX device is powered on
- [ ] Phone Bluetooth is enabled
- [ ] BAYMAX is paired with phone
- [ ] Flutter app has Bluetooth permissions granted
- [ ] No other app is connected to BAYMAX
- [ ] Both devices are within 10 meters
- [ ] Serial Monitor shows "Bluetooth: Waiting for connection..."
- [ ] Measurement timeout is > 60 seconds

---

## Related Files

- **Arduino Code:** `iotv3.ino`
- **Flutter Integration:** `FLUTTER_BLUETOOTH_GUIDE.md`
- **Device Protocol:** `COMMUNICATION_PROTOCOL.md` (see below)

---

## Communication Protocol Reference

### State Machine (Device Side)

```
STATE_IDLE
    ↓ (app sends "start")
STATE_WAIT_FINGER
    ↓ (finger detected: IR > 50000)
STATE_MEASURING_HR_SPO2
    ↓ (5 seconds elapsed + 10 samples)
STATE_WAIT_TEMP
    ↓ (baseline temp detected, 2°C change)
STATE_MEASURING_TEMP
    ↓ (10 seconds elapsed)
STATE_COMPLETE
    ↓ (send results)
STATE_IDLE
```

### Message Sequence with Timing

```
T=0ms    : App sends "start\n"
T=1ms    : Device responds "ACK"
T=10ms   : Device sends "STATUS:HR_SPO2_MEASURING"
T=100ms  : Device waits for finger placement
T=5000ms : Finger detected, HR/SpO2 measured
T=5100ms : Device sends "STATUS:TEMP_MEASURING"
T=6000ms : Device waits for baseline temp (2°C change)
T=15000ms: Temp measured, data collected
T=15100ms: Device sends "DATA:HR=XX,SPO2=YY,TEMP=ZZ.Z"
T=15200ms: Device sends "SUCCESS:Readings complete"
T=15300ms: Device returns to STATE_IDLE
```

---

End of Bluetooth Setup Guide

