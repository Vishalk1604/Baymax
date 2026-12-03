//best output of heart rate and temp
#include <Wire.h>
#include "MAX30105.h"
#include "heartRate.h"

#include <Adafruit_GFX.h>
#include <Adafruit_SSD1306.h>
#include <Adafruit_MLX90614.h>

/* ================= I2C PIN DEFINITIONS ================= */
#define OLED_SDA 21
#define OLED_SCL 22
#define SENSOR_SDA 25
#define SENSOR_SCL 26

/* ================= OLED ================= */
#define SCREEN_WIDTH 128
#define SCREEN_HEIGHT 64
#define OLED_RESET -1

// Create separate Wire instance for OLED
TwoWire Wire_OLED = TwoWire(0);
Adafruit_SSD1306 display(SCREEN_WIDTH, SCREEN_HEIGHT, &Wire_OLED, OLED_RESET);

// Create separate Wire instance for sensors
TwoWire Wire_Sensors = TwoWire(1);

/* ================= SENSORS ================= */
MAX30105 particleSensor;
Adafruit_MLX90614 mlx = Adafruit_MLX90614();

/* ================= MAX30102 CONFIG ================= */
const byte LED_BRIGHTNESS = 0x24;
const byte SAMPLE_AVG = 4;
const byte LED_MODE = 2;
const int SAMPLE_RATE = 400;
const int PULSE_WIDTH = 411;
const int ADC_RANGE = 4096;

/* ================= HEART RATE ================= */
const byte RATE_SIZE = 4;
byte rates[RATE_SIZE];
byte rateSpot = 0;
long lastBeat = 0;
float beatsPerMinute = 0;
int beatAvg = 0;

/* ================= SPO2 ================= */
long irValue, redValue;
float irDCValue = 0, redDCValue = 0;
float irACValueSqSum = 0, redACValueSqSum = 0;
int samplesCount = 0;
const int SAMPLES_RECORDED = 25;
int spo2 = 0;

/* ================= STATE ================= */
bool fingerDetected = false;
unsigned long startTime = 0;
const unsigned long STABILIZATION_TIME = 5000;
bool mlxAvailable = false;

/* ================= SESSION STORAGE & CONFIG ================ */
#define HR_SESSION_DURATION 10000
#define TEMP_SESSION_DURATION 5000
#define SESSION_AVG_SIZE 12

bool hrSessionActive = false;
unsigned long hrSessionStart = 0;
int hrSessionBuf[SESSION_AVG_SIZE];
int spo2SessionBuf[SESSION_AVG_SIZE];
int hrSessionIdx = 0;
int spo2SessionIdx = 0;
unsigned long lastHRSessionPush = 0;

bool hrSessionDone = false;
int storedHR = 0;
int storedSpO2 = 0;

bool tempSessionActive = false;
unsigned long tempSessionStart = 0;
float tempSessionBuf[SESSION_AVG_SIZE];
int tempSessionIdx = 0;
unsigned long lastTempSessionPush = 0;

bool tempSessionDone = false;
float storedTemp = 0.0;

float defaultTemp = NAN;
const float TEMP_DELTA_THRESHOLD = 0.5; // degrees C change to trigger temp session

bool resultsShown = false;

void setup() {
  Serial.begin(115200);
  Serial.println("BAYMAX Starting...");
  
  // Initialize I2C buses
  Wire_OLED.begin(OLED_SDA, OLED_SCL, 100000);
  Wire_Sensors.begin(SENSOR_SDA, SENSOR_SCL, 100000);
  delay(100);

  /* OLED INIT - Address 0x3C confirmed */
  if (!display.begin(SSD1306_SWITCHCAPVCC, 0x3C)) {
    Serial.println("OLED Init Failed!");
    while (1) delay(1000);
  }
  
  display.clearDisplay();
  display.setTextColor(SSD1306_WHITE);
  display.setTextSize(2);
  display.setCursor(10, 20);
  display.println("BAYMAX");
  display.display();
  
  Serial.println("OLED: OK");

  /* MLX90614 INIT - Address 0x5A confirmed */
  mlxAvailable = mlx.begin(0x5A, &Wire_Sensors);
  
  if (mlxAvailable) {
    Serial.println("MLX90614: OK");
  } else {
    Serial.println("MLX90614: Not Available");
  }

  // record default ambient/object temp for delta detection (if available)
  if (mlxAvailable) {
    float t0 = mlx.readObjectTempC();
    if (!isnan(t0)) defaultTemp = t0;
  }

  /* MAX30102 INIT - Address 0x57 confirmed */
  if (!particleSensor.begin(Wire_Sensors, I2C_SPEED_STANDARD)) {
    Serial.println("MAX30102 Init Failed!");
    display.clearDisplay();
    display.setTextSize(1);
    display.setCursor(0, 20);
    display.println("Sensor Error!");
    display.display();
    while (1) delay(1000);
  }

  // Configure MAX30102
  particleSensor.setup(
    LED_BRIGHTNESS,
    SAMPLE_AVG,
    LED_MODE,
    SAMPLE_RATE,
    PULSE_WIDTH,
    ADC_RANGE
  );

  particleSensor.setPulseAmplitudeRed(LED_BRIGHTNESS);
  particleSensor.setPulseAmplitudeIR(LED_BRIGHTNESS);
  
  Serial.println("MAX30102: OK");
  Serial.println("System Ready!");
  
  delay(2000);
  display.clearDisplay();
  display.display();
}

void loop() {
  irValue = particleSensor.getIR();
  redValue = particleSensor.getRed();

  // Check for finger placement
  if (irValue < 50000) {
    fingerDetected = false;
    resetMeasurements();
    showMessage("Place finger");
    delay(200);
    return;
  }

  // Finger just detected
  if (!fingerDetected) {
    fingerDetected = true;
    startTime = millis();
    resetMeasurements();
    Serial.println("Finger detected!");
  }

  // Detect heartbeat
  if (checkForBeat(irValue)) {
    long delta = millis() - lastBeat;
    lastBeat = millis();
    beatsPerMinute = 60 / (delta / 1000.0);

    if (beatsPerMinute > 40 && beatsPerMinute < 200) {
      rates[rateSpot++] = (byte)beatsPerMinute;
      rateSpot %= RATE_SIZE;
      beatAvg = 0;
      for (byte i = 0; i < RATE_SIZE; i++) beatAvg += rates[i];
      beatAvg /= RATE_SIZE;
    }
  }

  // Calculate SpO2
  calculateSpO2();

  // Update display every second
  static unsigned long lastUpdate = 0;
  if (millis() - lastUpdate > 1000) {
    updateDisplay();
    lastUpdate = millis();
  }

  // --- HR session trigger/handler: start a 10s collection once HR > 40 seen
  if (!hrSessionActive && !hrSessionDone && beatAvg > 40) {
    // start HR session
    hrSessionActive = true;
    hrSessionStart = millis();
    hrSessionIdx = 0;
    spo2SessionIdx = 0;
    lastHRSessionPush = 0;
    showMessage("HR session started");
  }

  if (hrSessionActive) {
    // push samples every 500ms while session active
    if (millis() - lastHRSessionPush >= 500) {
      if (beatAvg > 0) hrSessionBuf[hrSessionIdx++ % SESSION_AVG_SIZE] = beatAvg;
      if (spo2 > 0) spo2SessionBuf[spo2SessionIdx++ % SESSION_AVG_SIZE] = spo2;
      lastHRSessionPush = millis();
    }

    if (millis() - hrSessionStart >= HR_SESSION_DURATION) {
      // finalize averages
      storedHR = averageInt(hrSessionBuf, SESSION_AVG_SIZE);
      storedSpO2 = averageInt(spo2SessionBuf, SESSION_AVG_SIZE);
      hrSessionActive = false;
      hrSessionDone = true;
      showMessage("HR done");
    }
  }

  // --- Temp session: detect delta from defaultTemp
  if (mlxAvailable) {
    float tnow = mlx.readObjectTempC();
    if (!isnan(tnow)) {
      // if defaultTemp not initialized, set it
      if (isnan(defaultTemp)) defaultTemp = tnow;

      if (!tempSessionActive && !tempSessionDone && fabs(tnow - defaultTemp) >= TEMP_DELTA_THRESHOLD) {
        // start temp session
        tempSessionActive = true;
        tempSessionStart = millis();
        tempSessionIdx = 0;
        lastTempSessionPush = 0;
        showMessage("Temp session started");
      }

      if (tempSessionActive) {
        if (millis() - lastTempSessionPush >= 400) {
          tempSessionBuf[tempSessionIdx++ % SESSION_AVG_SIZE] = tnow;
          lastTempSessionPush = millis();
        }

        if (millis() - tempSessionStart >= TEMP_SESSION_DURATION) {
          storedTemp = averageFloat(tempSessionBuf, SESSION_AVG_SIZE);
          tempSessionActive = false;
          tempSessionDone = true;
          showMessage("Temp done");
        }
      }
    }
  }

  // When both done, show results once
  if (hrSessionDone && tempSessionDone && !resultsShown) {
    // display final stored results
    display.clearDisplay();
    display.setTextSize(2);
    display.setCursor(0,0);
    display.print("Results:\n");
    display.setTextSize(1);
    display.setCursor(0,18);
    display.print("HR: "); display.print(storedHR); display.print(" bpm\n");
    display.print("SpO2: "); display.print(storedSpO2); display.print(" %\n");
    display.print("Temp: "); display.print(storedTemp,1); display.print(" C");
    display.display();
    resultsShown = true;
  }

  delay(25);
}

/* ================= DISPLAY ================= */
void updateDisplay() {
  display.clearDisplay();

  // Show stabilization countdown
  if (millis() - startTime < STABILIZATION_TIME) {
    display.setTextSize(1);
    display.setCursor(0, 20);
    display.print("Stabilizing...");
    display.setCursor(0, 35);
    int remaining = (STABILIZATION_TIME - (millis() - startTime)) / 1000;
    display.print(remaining);
    display.print(" sec");
    display.display();
    return;
  }

  // Heart Rate
  display.setTextSize(1);
  display.setCursor(0, 0);
  display.print("HR:");
  display.setTextSize(2);
  display.setCursor(30, 0);
  display.print(beatAvg);
  display.print(" bpm");

  // SpO2
  display.setTextSize(1);
  display.setCursor(0, 24);
  display.print("SpO2:");
  display.setTextSize(2);
  display.setCursor(40, 24);
  display.print(spo2);
  display.print("%");

  // Temperature
  display.setTextSize(1);
  display.setCursor(0, 50);
  display.print("Temp:");
  
  if (mlxAvailable) {
    float temp = mlx.readObjectTempC();
    if (!isnan(temp) && temp > -40 && temp < 125) {
      display.print(temp, 1);
      display.print(" C");
    } else {
      display.print("--");
    }
  } else {
    display.print("N/A");
  }

  display.display();
}

void showMessage(const char *msg) {
  display.clearDisplay();
  display.setTextSize(2);
  display.setCursor(10, 20);
  display.print(msg);
  display.display();
}

/* ================= SPO2 ================= */
void calculateSpO2() {
  samplesCount++;
  irDCValue = irDCValue * 0.95 + irValue * 0.05;
  redDCValue = redDCValue * 0.95 + redValue * 0.05;

  float irAC = irValue - irDCValue;
  float redAC = redValue - redDCValue;

  irACValueSqSum += irAC * irAC;
  redACValueSqSum += redAC * redAC;

  if (samplesCount >= SAMPLES_RECORDED) {
    float irRMS = sqrt(irACValueSqSum / SAMPLES_RECORDED);
    float redRMS = sqrt(redACValueSqSum / SAMPLES_RECORDED);

    if (irDCValue > 0 && redDCValue > 0) {
      float R = (redRMS / redDCValue) / (irRMS / irDCValue);
      spo2 = constrain(110 - 25 * R, 70, 100);
    }

    samplesCount = 0;
    irACValueSqSum = 0;
    redACValueSqSum = 0;
  }
}

void resetMeasurements() {
  beatAvg = 0;
  spo2 = 0;
  rateSpot = 0;
  irDCValue = redDCValue = 0;
  irACValueSqSum = redACValueSqSum = 0;
  samplesCount = 0;
}

// Averaging helpers used by sessions
int averageInt(int *arr, int len) {
  long sum = 0;
  int cnt = 0;
  for (int i = 0; i < len; i++) {
    if (arr[i] != 0) { sum += arr[i]; cnt++; }
  }
  if (cnt == 0) return 0;
  return sum / cnt;
}

float averageFloat(float *arr, int len) {
  float sum = 0;
  int cnt = 0;
  for (int i = 0; i < len; i++) {
    if (arr[i] != 0.0f) { sum += arr[i]; cnt++; }
  }
  if (cnt == 0) return 0.0;
  return sum / cnt;
}