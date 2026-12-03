# Flutter App Integration Guide for Health Monitor Device

## Overview
This guide explains how to integrate your Arduino health monitor device with a Flutter mobile app. The device communicates via serial/Bluetooth to receive measurement requests and send back health readings.

---

## Communication Protocol

### Device States & Messages

The Arduino device uses a state machine with the following flow:

```
USER APP                          ARDUINO DEVICE
   |                                    |
   |------ "start\n" -------->|        
   |                           |--[STATE_IDLE → STATE_WAIT_FINGER]
   |<------ "ACK" --------------|
   |                           |
   |                           | (Waiting for finger on sensor)
   |<------ "STATUS:HR_SPO2_MEASURING" --|
   |                           |
   |                           | (Collecting 10+ samples of HR & SpO2)
   |                           | (5 sec stabilization)
   |                           |
   |                           |--[STATE_MEASURING_HR_SPO2 → STATE_WAIT_TEMP]
   |                           |
   |                           | (Waiting for temperature change)
   |<------ "STATUS:TEMP_MEASURING" ---|
   |                           |
   |                           | (Collecting 20 samples over 10 seconds)
   |                           |
   |<------ "DATA:HR=75,SPO2=98,TEMP=36.5" --|
   |<------ "SUCCESS:Readings complete" -----|
   |                           |
```

### Serial Message Format

**Baud Rate:** 115200

**Commands from App → Device:**
- `start\n` - Initiate a complete health reading sequence
- `1\n` … `6\n` - Dispense from compartment 1–6 (rejected with `ERROR:` while a reading is running)

**Responses from Device → App:**
- `ACK\n` - Acknowledgment that measurement started
- `STATUS:HR_SPO2_MEASURING\n` - Device is measuring heart rate and SpO2
- `STATUS:TEMP_MEASURING\n` - Device is measuring temperature
- `DATA:HR={value},SPO2={value},TEMP={value}\n` - Final readings. `TEMP` is the raw
  forehead (skin) reading; the app converts it to body temperature
  (`TemperatureCalibration` in `lib/baymax/core/vital_thresholds.dart`)
- `SUCCESS:{message}\n` - Measurement complete (sent after `DATA:`)
- `DISPENSING:{n}\n` / `DISPENSED:{n}\n` - Dispense of compartment n started / finished
- `ERROR:{message}\n` - Error; a failed measurement also returns the device to idle
  (timeouts, no finger, temperature sensor missing, unknown command)

---

## Flutter Implementation Structure

### 1. Serial Communication Service

```dart
import 'package:flutter_bluetooth_serial/flutter_bluetooth_serial.dart';
import 'dart:async';

class HealthDeviceService {
  BluetoothConnection? _connection;
  StreamSubscription? _streamSubscription;
  
  final StreamController<String> _responseStream = StreamController.broadcast();
  final StreamController<String> _statusStream = StreamController.broadcast();
  
  Stream<String> get responses => _responseStream.stream;
  Stream<String> get status => _statusStream.stream;

  // Connect to device
  Future<bool> connectToDevice(BluetoothDevice device) async {
    try {
      _connection = await BluetoothConnection.toAddress(device.address);
      _listenToDevice();
      return true;
    } catch (exception) {
      print("Failed to connect: $exception");
      return false;
    }
  }

  // Listen for incoming messages
  void _listenToDevice() {
    _streamSubscription = _connection?.input?.listen((List<int> data) {
      String message = String.fromCharCodes(data).trim();
      _parseMessage(message);
    });
  }

  // Parse messages from device
  void _parseMessage(String message) {
    if (message.startsWith("ACK")) {
      _statusStream.add("measurement_started");
    } else if (message.startsWith("STATUS:")) {
      String status = message.replaceFirst("STATUS:", "");
      _statusStream.add(status);
    } else if (message.startsWith("DATA:")) {
      _responseStream.add(message);
    } else if (message.startsWith("SUCCESS:")) {
      _statusStream.add("measurement_complete");
    } else if (message.startsWith("ERROR:")) {
      String error = message.replaceFirst("ERROR:", "");
      _statusStream.add("error:$error");
    }
  }

  // Send command to device
  Future<void> sendCommand(String command) async {
    if (_connection?.isConnected ?? false) {
      _connection!.output.add(utf8.encode(command + "\n"));
      await _connection!.output.allSent;
    }
  }

  // Start measurement
  Future<void> startMeasurement() async {
    await sendCommand("start");
  }

  // Disconnect
  Future<void> disconnect() async {
    await _streamSubscription?.cancel();
    await _connection?.dispose();
  }
}
```

### 2. Data Model

```dart
class HealthReading {
  final int heartRate;
  final int spo2;
  final double temperature;
  final DateTime timestamp;

  HealthReading({
    required this.heartRate,
    required this.spo2,
    required this.temperature,
    required this.timestamp,
  });

  // Parse from device message: "DATA:HR=75,SPO2=98,TEMP=36.5"
  factory HealthReading.fromDeviceMessage(String message) {
    final data = message.replaceFirst("DATA:", "");
    final parts = data.split(",");
    
    int hr = 0;
    int spo2 = 0;
    double temp = 0.0;

    for (var part in parts) {
      if (part.startsWith("HR=")) {
        hr = int.parse(part.replaceFirst("HR=", ""));
      } else if (part.startsWith("SPO2=")) {
        spo2 = int.parse(part.replaceFirst("SPO2=", ""));
      } else if (part.startsWith("TEMP=")) {
        temp = double.parse(part.replaceFirst("TEMP=", ""));
      }
    }

    return HealthReading(
      heartRate: hr,
      spo2: spo2,
      temperature: temp,
      timestamp: DateTime.now(),
    );
  }

  @override
  String toString() =>
      'HR: $heartRate bpm, SpO2: $spo2%, Temp: ${temperature.toStringAsFixed(1)}°C';
}
```

### 3. Measurement Screen UI

```dart
import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

class MeasurementScreen extends StatefulWidget {
  @override
  State<MeasurementScreen> createState() => _MeasurementScreenState();
}

class _MeasurementScreenState extends State<MeasurementScreen> {
  late HealthDeviceService _deviceService;
  HealthReading? _currentReading;
  String _instructions = "Ready to measure";
  String _status = "idle";
  bool _isMeasuring = false;

  @override
  void initState() {
    super.initState();
    _deviceService = HealthDeviceService();
    _setupListeners();
  }

  void _setupListeners() {
    // Listen for status updates
    _deviceService.status.listen((status) {
      setState(() {
        if (status == "measurement_started") {
          _isMeasuring = true;
          _instructions = "Put your finger on the sensor";
          _status = "waiting_finger";
        } else if (status == "HR_SPO2_MEASURING") {
          _instructions = "Keep finger on sensor...\nMeasuring heart rate and SpO2";
          _status = "measuring_hr_spo2";
        } else if (status == "TEMP_MEASURING") {
          _instructions = "Put your head near the temperature sensor";
          _status = "measuring_temp";
        } else if (status == "measurement_complete") {
          _isMeasuring = false;
          _instructions = "Measurement complete!";
          _status = "complete";
        } else if (status.startsWith("error:")) {
          _isMeasuring = false;
          _instructions = "Error: ${status.replaceFirst('error:', '')}";
          _status = "error";
        }
      });
    });

    // Listen for data responses
    _deviceService.responses.listen((data) {
      try {
        HealthReading reading = HealthReading.fromDeviceMessage(data);
        setState(() {
          _currentReading = reading;
        });
        _showResultsDialog(reading);
      } catch (e) {
        print("Error parsing data: $e");
      }
    });
  }

  void _showResultsDialog(HealthReading reading) {
    showDialog(
      context: context,
      builder: (context) => AlertDialog(
        title: Text("Measurement Results"),
        content: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            _buildResultItem("Heart Rate", "${reading.heartRate} bpm", Icons.favorite),
            _buildResultItem("SpO2", "${reading.spo2}%", Icons.air),
            _buildResultItem("Temperature", "${reading.temperature.toStringAsFixed(1)}°C", Icons.thermostat),
          ],
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(context),
            child: Text("OK"),
          ),
          TextButton(
            onPressed: () {
              Navigator.pop(context);
              _startNewMeasurement();
            },
            child: Text("Measure Again"),
          ),
        ],
      ),
    );
  }

  Widget _buildResultItem(String label, String value, IconData icon) {
    return Padding(
      padding: EdgeInsets.symmetric(vertical: 8.0),
      child: Row(
        mainAxisAlignment: MainAxisAlignment.spaceBetween,
        children: [
          Row(
            children: [
              Icon(icon),
              SizedBox(width: 12),
              Text(label, style: TextStyle(fontSize: 16)),
            ],
          ),
          Text(value, style: TextStyle(fontSize: 18, fontWeight: FontWeight.bold)),
        ],
      ),
    );
  }

  Future<void> _startNewMeasurement() async {
    setState(() {
      _currentReading = null;
      _status = "idle";
    });
    await _deviceService.startMeasurement();
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(
        title: Text("Health Monitor"),
        centerTitle: true,
      ),
      body: Center(
        child: Column(
          mainAxisAlignment: MainAxisAlignment.center,
          children: [
            // Instructions
            Padding(
              padding: EdgeInsets.all(20),
              child: Text(
                _instructions,
                textAlign: TextAlign.center,
                style: TextStyle(fontSize: 18, fontWeight: FontWeight.w500),
              ),
            ),

            SizedBox(height: 40),

            // Status Indicator
            if (_isMeasuring)
              Column(
                children: [
                  SizedBox(
                    width: 100,
                    height: 100,
                    child: CircularProgressIndicator(
                      strokeWidth: 5,
                    ),
                  ),
                  SizedBox(height: 20),
                  Text(
                    _status.replaceAll("_", " ").toUpperCase(),
                    style: TextStyle(fontSize: 14, color: Colors.grey),
                  ),
                ],
              ),

            // Current Reading Display (if available)
            if (_currentReading != null && !_isMeasuring)
              Column(
                children: [
                  _buildLargeMetric("${_currentReading!.heartRate}", "BPM", Colors.red),
                  SizedBox(height: 20),
                  _buildLargeMetric("${_currentReading!.spo2}", "%", Colors.blue),
                  SizedBox(height: 20),
                  _buildLargeMetric("${_currentReading!.temperature.toStringAsFixed(1)}", "°C", Colors.orange),
                ],
              ),

            SizedBox(height: 40),

            // Start Button
            ElevatedButton(
              onPressed: _isMeasuring ? null : _startNewMeasurement,
              style: ElevatedButton.styleFrom(
                padding: EdgeInsets.symmetric(horizontal: 40, vertical: 15),
              ),
              child: Text(
                _isMeasuring ? "Measuring..." : "Start Measurement",
                style: TextStyle(fontSize: 16),
              ),
            ),
          ],
        ),
      ),
    );
  }

  Widget _buildLargeMetric(String value, String unit, Color color) {
    return Column(
      children: [
        Text(
          value,
          style: TextStyle(
            fontSize: 48,
            fontWeight: FontWeight.bold,
            color: color,
          ),
        ),
        Text(
          unit,
          style: TextStyle(
            fontSize: 18,
            color: Colors.grey,
          ),
        ),
      ],
    );
  }

  @override
  void dispose() {
    _deviceService.disconnect();
    super.dispose();
  }
}
```

### 4. Required Flutter Dependencies

Add to your `pubspec.yaml`:

```yaml
dependencies:
  flutter:
    sdk: flutter
  flutter_bluetooth_serial: ^0.4.0
  provider: ^6.0.0
  intl: ^0.18.0

dev_dependencies:
  flutter_test:
    sdk: flutter
```

### 5. Android Permissions

Add to `android/app/src/main/AndroidManifest.xml`:

```xml
<uses-permission android:name="android.permission.BLUETOOTH" />
<uses-permission android:name="android.permission.BLUETOOTH_ADMIN" />
<uses-permission android:name="android.permission.BLUETOOTH_CONNECT" />
<uses-permission android:name="android.permission.BLUETOOTH_SCAN" />
```

---

## Integration Steps

### 1. **Setup Device Connection**
```dart
// In your main app
final deviceService = HealthDeviceService();
await deviceService.connectToDevice(selectedBluetoothDevice);
```

### 2. **Request Permission to Measure**
When user taps "Start Measurement" button, send the command:
```dart
await deviceService.startMeasurement();
```

### 3. **Handle Status Updates**
- **"measurement_started"** → Show instruction: "Put your finger on the sensor"
- **"HR_SPO2_MEASURING"** → Show loading indicator
- **"TEMP_MEASURING"** → Update instruction: "Put your head near sensor"
- **"measurement_complete"** → Parse and display results

### 4. **Display Results**
When `DATA:HR=...` message is received:
- Parse the message using `HealthReading.fromDeviceMessage()`
- Display in a dialog or dedicated results screen
- Save to local database if needed

---

## Arduino Timing Details

- **Heart Rate & SpO2 Collection:** 5-10 seconds (until 3+ samples collected)
- **Temperature Stabilization:** Waits for 0.5°C change before collecting
- **Temperature Collection:** 10 seconds (20 samples)
- **Total Measurement Time:** ~20-30 seconds

---

## Troubleshooting

| Issue | Solution |
|-------|----------|
| Device not responding | Check Bluetooth connection, verify baud rate 115200 |
| Incomplete readings | Ensure user keeps finger on sensor for full HR/SpO2 phase |
| Wrong temperature | Keep head still for 10 seconds during temp measurement |
| Lost connection | Implement reconnection logic in your service |

---

## Sample Full App Structure

```
lib/
├── main.dart
├── models/
│   └── health_reading.dart
├── services/
│   └── health_device_service.dart
├── screens/
│   ├── device_list_screen.dart
│   ├── measurement_screen.dart
│   └── history_screen.dart
└── widgets/
    └── metric_display_widget.dart
```

---

## Notes

- The device will timeout after 60 seconds if measurement is not completed
- Always implement try-catch blocks when parsing device responses
- Store readings in local database (Hive, SQLite) for history
- Use BLoC or Provider pattern for state management in larger apps
- Test connection stability before production release
