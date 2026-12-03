// ESP32 Health Tracker with BLE - Sequential Sensor Reading
// Libraries required (Install via Arduino IDE Library Manager):
// - SparkFun MAX3010x Pulse and Proximity Sensor
// - Adafruit MLX90614 (NOT DFRobot - use Adafruit instead)

#include <BLEDevice.h>
#include <BLEServer.h>
#include <BLEUtils.h>
#include <BLE2902.h>
#include "MAX30105.h"
#include "spo2_algorithm.h"
#include <Wire.h>
#include <Adafruit_MLX90614.h>

// Forward declarations
void takeTemperatureReading();
void takeHeartRateAndSpO2Reading();
void sendReadingsViaBLE();
float readTemperatureSensor();
void readHeartRateAndSpO2Sensor();

// BLE UUIDs
#define SERVICE_UUID        "0000180A-0000-1000-8000-00805F9B34FB"
#define CHAR_UUID_TX        "00002A25-0000-1000-8000-00805F9B34FB"
#define CHAR_UUID_RX        "00002A24-0000-1000-8000-00805F9B34FB"

// Sensor objects
MAX30105 particleSensor;
Adafruit_MLX90614 mlx90614 = Adafruit_MLX90614();

// BLE objects
BLEServer* pServer = NULL;
BLECharacteristic* pTxCharacteristic = NULL;
BLECharacteristic* pRxCharacteristic = NULL;
bool deviceConnected = false;
bool oldDeviceConnected = false;

// Sensor state machine
enum SensorState {
  WAITING,
  READING_TEMPERATURE,
  TEMP_COMPLETE,
  READING_HR_SPO2,
  ALL_COMPLETE
};
SensorState currentState = WAITING;

// Temperature reading
float temperature = 0.0;

// Heart Rate and SpO2 variables with advanced filtering
const byte RATE_SIZE = 4;
byte rates[RATE_SIZE];
byte rateSpot = 0;
long lastBeat = 0;
float beatsPerMinute = 0;
int beatAvg = 0;
uint32_t irBuffer[100];
uint32_t redBuffer[100];
int32_t bufferLength = 100;
int32_t spo2 = 0;
int32_t heartRate = 0;

// DC removal filter variables
float dcFilterIR = 0;
float dcFilterRed = 0;
const float ALPHA_DCF = 0.95;

// Moving average filter
const int MA_SIZE = 5;
float maBufferIR[MA_SIZE];
float maBufferRed[MA_SIZE];
int maIndex = 0;

// Peak detection variables
float lastIRValue = 0;
float lastLastIRValue = 0;
long lastPeakTime = 0;
const int MIN_PEAK_DISTANCE = 300;
const int MAX_PEAK_DISTANCE = 2000;

// Adaptive threshold
float thresholdIR = 0;
const float THRESHOLD_ALPHA = 0.02;

// SpO2 calculation variables
float irACValue = 0;
float redACValue = 0;
float irDCValue = 0;
float redDCValue = 0;

// Signal quality and validity flags
int signalQuality = 0;
bool validHeartRate = false;
bool validSpO2 = false;
bool fingerDetected = false;

// Callback for BLE server events
class MyServerCallbacks : public BLEServerCallbacks {
  void onConnect(BLEServer* pServer) {
    deviceConnected = true;
    Serial.println("Client connected");
  }

  void onDisconnect(BLEServer* pServer) {
    deviceConnected = false;
    Serial.println("Client disconnected");
  }
};

// Callback for characteristic write events
class MyCharacteristicCallbacks : public BLECharacteristicCallbacks {
  void onWrite(BLECharacteristic* pCharacteristic) {
    String rxValue = pCharacteristic->getValue();

    if (rxValue.length() > 0) {
      Serial.print("Received value: ");
      for (int i = 0; i < rxValue.length(); i++) {
        Serial.print((uint8_t)rxValue[i]);
        Serial.print(" ");
      }
      Serial.println();

      if ((uint8_t)rxValue[0] == 0x01) {
        Serial.println("\n=== Reading request received ===");
        currentState = READING_TEMPERATURE;
      }
    }
  }
};

void setup() {
  Serial.begin(115200);
  delay(1000);

  Serial.println("\n\nESP32 Health Tracker Starting...");

  // Initialize I2C (SDA=21, SCL=22 for ESP32)
  Wire.begin(21, 22);
  delay(500);

  // Initialize MAX30105 (Heart Rate & SpO2)
  if (!particleSensor.begin(Wire, I2C_SPEED_FAST)) {
    Serial.println("ERROR: MAX30105 not found. Check wiring and power.");
    Serial.println("Expected I2C Address: 0x57");
    delay(2000);
  } else {
    Serial.println("✓ MAX30105 initialized successfully");
    
    // Configure MAX30105 with optimal settings
    byte ledBrightness = 0x1F;
    byte sampleAverage = 4;
    byte ledMode = 2;
    byte sampleRate = 100;
    int pulseWidth = 411;
    int adcRange = 4096;
    
    particleSensor.setup(ledBrightness, sampleAverage, ledMode, sampleRate, pulseWidth, adcRange);
    particleSensor.setPulseAmplitudeRed(0x1F);
    particleSensor.setPulseAmplitudeIR(0x1F);
  }

  // Initialize MLX90614 (Temperature Sensor)
  if (!mlx90614.begin()) {
    Serial.println("WARNING: MLX90614 not found. Check wiring and power.");
    Serial.println("Expected I2C Address: 0x5A");
  } else {
    Serial.println("✓ MLX90614 initialized successfully");
    delay(500);
    
    float testTemp = mlx90614.readObjectTempC();
    Serial.print("  Current temperature: ");
    Serial.print(testTemp);
    Serial.println(" °C");
  }

  // Initialize moving average buffers
  for (int i = 0; i < MA_SIZE; i++) {
    maBufferIR[i] = 0;
    maBufferRed[i] = 0;
  }

  delay(1000);

  // Initialize BLE
  BLEDevice::init("ESP32_HEALTH");
  BLEDevice::setPower(ESP_PWR_LVL_P9);
  
  pServer = BLEDevice::createServer();
  pServer->setCallbacks(new MyServerCallbacks());

  BLEService* pService = pServer->createService(SERVICE_UUID);

  pTxCharacteristic = pService->createCharacteristic(
    CHAR_UUID_TX,
    BLECharacteristic::PROPERTY_NOTIFY | BLECharacteristic::PROPERTY_READ
  );
  pTxCharacteristic->addDescriptor(new BLE2902());

  pRxCharacteristic = pService->createCharacteristic(
    CHAR_UUID_RX,
    BLECharacteristic::PROPERTY_WRITE
  );
  pRxCharacteristic->setCallbacks(new MyCharacteristicCallbacks());

  pService->start();
  pServer->getAdvertising()->addServiceUUID(SERVICE_UUID);
  pServer->getAdvertising()->start();
  
  Serial.println("✓ BLE initialized and advertising as 'ESP32_HEALTH'");
  Serial.println("\nESP32 ready! Waiting for app connection...\n");
}

void loop() {
  // Monitor BLE connection state changes
  if (deviceConnected && !oldDeviceConnected) {
    oldDeviceConnected = deviceConnected;
    Serial.println("\n>>> Device connected to app!");
  }

  if (!deviceConnected && oldDeviceConnected) {
    oldDeviceConnected = deviceConnected;
    Serial.println("\n>>> Device disconnected from app!");
  }

  // State machine for sequential readings
  switch (currentState) {
    case WAITING:
      delay(100);
      break;

    case READING_TEMPERATURE:
      takeTemperatureReading();
      currentState = TEMP_COMPLETE;
      break;

    case TEMP_COMPLETE:
      Serial.println("\n✓ Temperature reading complete!");
      Serial.print("  Temperature: ");
      Serial.print(temperature);
      Serial.println(" °C");
      currentState = READING_HR_SPO2;
      delay(1000);
      break;

    case READING_HR_SPO2:
      takeHeartRateAndSpO2Reading();
      currentState = ALL_COMPLETE;
      break;

    case ALL_COMPLETE:
      Serial.println("\n✓ All readings complete!");
      Serial.print("  Heart Rate: ");
      Serial.print(heartRate);
      Serial.println(" bpm");
      Serial.print("  SpO2: ");
      Serial.print(spo2);
      Serial.println("%");
      sendReadingsViaBLE();
      currentState = WAITING;
      break;
  }

  delay(10);
}

// Temperature reading function
void takeTemperatureReading() {
  Serial.println("\n--- Temperature Reading Started ---");
  Serial.println("Place finger on TEMPERATURE SENSOR");
  
  int stabilityCounter = 0;
  float lastTemp = 0;
  const int STABILITY_THRESHOLD = 10;
  const float TEMP_TOLERANCE = 0.5;
  
  unsigned long startTime = millis();
  const unsigned long TIMEOUT = 60000; // 60 second timeout
  
  while (stabilityCounter < STABILITY_THRESHOLD) {
    if (millis() - startTime > TIMEOUT) {
      Serial.println("WARNING: Temperature reading timeout!");
      temperature = mlx90614.readObjectTempC();
      break;
    }
    
    float currentTemp = mlx90614.readObjectTempC();
    
    if (abs(currentTemp - lastTemp) < TEMP_TOLERANCE) {
      stabilityCounter++;
      Serial.print(".");
    } else {
      stabilityCounter = 0;
    }
    
    lastTemp = currentTemp;
    temperature = currentTemp;
    
    delay(200);
  }
  
  Serial.println();
}

// Heart Rate and SpO2 reading function with advanced filtering
void takeHeartRateAndSpO2Reading() {
  Serial.println("\n--- Heart Rate & SpO2 Reading Started ---");
  Serial.println("Place finger on HEART RATE/SpO2 SENSOR");
  
  // Reset buffers
  memset(rates, 0, sizeof(rates));
  rateSpot = 0;
  lastBeat = 0;
  beatsPerMinute = 0;
  beatAvg = 0;
  validHeartRate = false;
  validSpO2 = false;
  dcFilterIR = 0;
  dcFilterRed = 0;
  maIndex = 0;
  
  // Warm up sensor
  Serial.println("Warming up sensor...");
  for (int i = 0; i < 100; i++) {
    particleSensor.check();
    delay(10);
  }
  
  Serial.println("Collecting data...");
  unsigned long startTime = millis();
  const unsigned long COLLECTION_TIME = 15000; // 15 seconds of data collection
  int sampleCount = 0;
  
  while (millis() - startTime < COLLECTION_TIME) {
    long irValue = particleSensor.getIR();
    long redValue = particleSensor.getRed();
    
    // Check if finger is detected
    if (irValue < 20000) {
      Serial.println("\nNo finger detected! Please place your finger on the sensor.");
      delay(500);
      continue;
    }
    
    fingerDetected = true;
    
    // Calculate signal quality
    signalQuality = map(constrain(irValue, 20000, 150000), 20000, 150000, 1, 5);
    
    // Apply DC removal filter
    float filteredIR = applyDCRemoval(irValue, dcFilterIR);
    float filteredRed = applyDCRemoval(redValue, dcFilterRed);
    
    // Apply moving average filter
    float smoothIR = applyMovingAverage(filteredIR, maBufferIR);
    float smoothRed = applyMovingAverage(filteredRed, maBufferRed);
    
    // Update AC and DC components for SpO2
    updateACDC(smoothIR, smoothRed);
    
    // Peak detection for heart rate
    if (detectPeak(smoothIR)) {
      long currentTime = millis();
      long delta = currentTime - lastPeakTime;
      
      if (delta > MIN_PEAK_DISTANCE && delta < MAX_PEAK_DISTANCE) {
        beatsPerMinute = 60000.0 / delta;
        
        if (beatsPerMinute > 40 && beatsPerMinute < 200) {
          rates[rateSpot++] = (byte)beatsPerMinute;
          rateSpot %= RATE_SIZE;
          
          beatAvg = 0;
          for (byte x = 0; x < RATE_SIZE; x++) {
            beatAvg += rates[x];
          }
          beatAvg /= RATE_SIZE;
          
          validHeartRate = true;
        }
      }
      lastPeakTime = currentTime;
    }
    
    // Update previous values
    lastLastIRValue = lastIRValue;
    lastIRValue = smoothIR;
    
    sampleCount++;
    if (sampleCount % 20 == 0) {
      Serial.print(".");
    }
    
    delay(10);
  }
  
  Serial.println();
  
  // Calculate final SpO2
  if (validHeartRate) {
    spo2 = calculateSpO2();
    if (spo2 > 80 && spo2 < 100) {
      validSpO2 = true;
    }
  }
  
  heartRate = beatAvg;
}

// DC Removal Filter
float applyDCRemoval(float value, float &dcFilter) {
  dcFilter = dcFilter * ALPHA_DCF + value * (1.0 - ALPHA_DCF);
  return value - dcFilter;
}

// Moving Average Filter
float applyMovingAverage(float value, float buffer[]) {
  buffer[maIndex] = value;
  maIndex = (maIndex + 1) % MA_SIZE;
  
  float sum = 0;
  for (int i = 0; i < MA_SIZE; i++) {
    sum += buffer[i];
  }
  return sum / MA_SIZE;
}

// Peak Detection
bool detectPeak(float value) {
  thresholdIR = thresholdIR * (1.0 - THRESHOLD_ALPHA) + abs(value) * THRESHOLD_ALPHA;
  
  if (lastIRValue > value &&
      lastIRValue > lastLastIRValue &&
      lastIRValue > thresholdIR * 0.6) {
    return true;
  }
  return false;
}

// Update AC and DC components
void updateACDC(float irValue, float redValue) {
  static float irMax = -1000000, irMin = 1000000;
  static float redMax = -1000000, redMin = 1000000;
  static long lastReset = 0;
  
  if (irValue > irMax) irMax = irValue;
  if (irValue < irMin) irMin = irValue;
  if (redValue > redMax) redMax = redValue;
  if (redValue < redMin) redMin = redValue;
  
  if (millis() - lastReset > 2000) {
    irACValue = irMax - irMin;
    redACValue = redMax - redMin;
    irDCValue = (irMax + irMin) / 2.0;
    redDCValue = (redMax + redMin) / 2.0;
    
    irMax = -1000000;
    irMin = 1000000;
    redMax = -1000000;
    redMin = 1000000;
    lastReset = millis();
  }
}

// Calculate SpO2
float calculateSpO2() {
  if (irACValue == 0 || irDCValue == 0 || redDCValue == 0) {
    return 0;
  }
  
  float R = (redACValue / redDCValue) / (irACValue / irDCValue);
  float spO2Value = 110.0 - 25.0 * R;
  
  if (spO2Value > 100) spO2Value = 100;
  if (spO2Value < 0) spO2Value = 0;
  
  return spO2Value;
}

// Function to send readings via BLE
void sendReadingsViaBLE() {
  if (deviceConnected && pTxCharacteristic != NULL) {
    Serial.println("Sending data via BLE...");
    
    uint8_t txData[6];
    
    // Heart Rate (2 bytes, big-endian)
    txData[0] = (heartRate >> 8) & 0xFF;
    txData[1] = heartRate & 0xFF;
    
    // SpO2 (1 byte)
    txData[2] = (uint8_t)spo2;
    
    // Temperature (2 bytes, stored as temp * 100, big-endian)
    int tempInt = (int)(temperature * 100);
    txData[3] = (tempInt >> 8) & 0xFF;
    txData[4] = tempInt & 0xFF;
    
    // Checksum (simple XOR of all previous bytes)
    txData[5] = txData[0] ^ txData[1] ^ txData[2] ^ txData[3] ^ txData[4];
    
    // Send via BLE
    pTxCharacteristic->setValue(txData, sizeof(txData));
    pTxCharacteristic->notify();
    
    Serial.println("✓ Data sent successfully via BLE");
    Serial.print("  Packet bytes: ");
    for (int i = 0; i < sizeof(txData); i++) {
      Serial.print("[");
      Serial.print(txData[i], HEX);
      Serial.print("]");
    }
    Serial.println();
  } else {
    Serial.println("ERROR: BLE not connected or characteristic not available");
  }
}