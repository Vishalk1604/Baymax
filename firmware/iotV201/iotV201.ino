#include <Wire.h>
#include "MAX30105.h"
#include "heartRate.h"
#include <Adafruit_GFX.h>
#include <Adafruit_SSD1306.h>
#include <Adafruit_MLX90614.h>

/* ================= OLED (WORKING CONFIG) ================= */
#define SCREEN_WIDTH 128
#define SCREEN_HEIGHT 64
#define OLED_RESET -1
#define SCREEN_ADDRESS 0x3C

#define SDA_PIN 21
#define SCL_PIN 22

Adafruit_SSD1306 display(SCREEN_WIDTH, SCREEN_HEIGHT, &Wire, OLED_RESET);

/* ================= SENSOR I2C BUS ================= */
#define SENSOR_SDA 25
#define SENSOR_SCL 26
TwoWire Wire_Sensors = TwoWire(1);

/* ================= SENSORS ================= */
MAX30105 particleSensor;
Adafruit_MLX90614 mlx = Adafruit_MLX90614();

/* ================= UI ================= */
#define TOP_BAR_HEIGHT 8   // FIXED (was 16)

/* ================= MAX30102 CONFIG ================= */
const byte LED_BRIGHTNESS = 0x7F;
const byte SAMPLE_AVG = 4;
const byte LED_MODE = 2;
const int SAMPLE_RATE = 400;
const int PULSE_WIDTH = 411;
const int ADC_RANGE = 4096;

/* ================= STATES ================= */
enum State {
  WAIT_FINGER, STABILIZING, MEASURING_HR_SPO2,
  HR_SPO2_COMPLETE, WAIT_HEAD, MEASURING_TEMP,
  TEMP_COMPLETE, SHOW_RESULTS
};
State currentState = WAIT_FINGER;

/* ================= HEART RATE ================= */
const byte RATE_SIZE = 15;
byte hrReadings[RATE_SIZE];
byte hrIndex = 0, hrCount = 0;
long lastBeat = 0;
float beatsPerMinute = 0;

/* ================= SPO2 ================= */
const byte SPO2_SIZE = 15;
byte spo2Readings[SPO2_SIZE];
byte spo2Index = 0, spo2Count = 0;

long irValue, redValue;
float irDCValue = 0, redDCValue = 0;
float irACValueSqSum = 0, redACValueSqSum = 0;
int samplesCount = 0;
const int SAMPLES_RECORDED = 25;
int currentSpo2 = 0;

/* ================= TEMP ================= */
const byte TEMP_SIZE = 10;
float tempReadings[TEMP_SIZE];
byte tempIndex = 0, tempCount = 0;

/* ================= FINAL VALUES ================= */
int finalHeartRate = 0;
int finalSpO2 = 0;
float finalTemp = 0;

/* ================= TIMING ================= */
unsigned long stateStartTime = 0;
const unsigned long STABILIZATION_TIME = 3000;
const unsigned long HR_SPO2_DURATION = 15000;
const unsigned long TEMP_DURATION = 5000;

void setup() {
  Serial.begin(115200);

  // OLED (WORKING)
  

  // Sensor bus
  Wire_Sensors.begin(SENSOR_SDA, SENSOR_SCL, 100000);

  mlx.begin(0x5A, &Wire_Sensors);

  if (!particleSensor.begin(Wire_Sensors, I2C_SPEED_STANDARD)) while (1);

  particleSensor.setup(LED_BRIGHTNESS, SAMPLE_AVG, LED_MODE, SAMPLE_RATE, PULSE_WIDTH, ADC_RANGE);
  particleSensor.setPulseAmplitudeRed(LED_BRIGHTNESS);
  particleSensor.setPulseAmplitudeIR(LED_BRIGHTNESS);
}

void loop() {
  switch (currentState) {
    case WAIT_FINGER: handleWaitFinger(); break;
    case STABILIZING: handleStabilizing(); break;
    case MEASURING_HR_SPO2: handleMeasuringHrSpO2(); break;
    case HR_SPO2_COMPLETE: handleHrSpO2Complete(); break;
    case WAIT_HEAD: handleWaitHead(); break;
    case MEASURING_TEMP: handleMeasuringTemp(); break;
    case TEMP_COMPLETE: handleTempComplete(); break;
    case SHOW_RESULTS: handleShowResults(); break;
  }
  delay(60);  // less flicker
}

/* ================= DISPLAY STATES ================= */

void handleWaitFinger() {
  irValue = particleSensor.getIR();

  display.clearDisplay();
  display.setTextSize(1);
  display.setCursor(0, 20);
  display.println("Place finger on");
  display.setCursor(0, 35);
  display.println("the sensor");
  display.display();

  if (irValue > 50000) {
    currentState = STABILIZING;
    stateStartTime = millis();
    resetHrSpO2Measurements();
  }
}

void handleStabilizing() {
  irValue = particleSensor.getIR();
  if (irValue < 50000) { currentState = WAIT_FINGER; return; }

  display.clearDisplay();
  display.setCursor(0, 25);
  display.println(F("Stabilizing..."));
  display.display();

  redValue = particleSensor.getRed();
  irDCValue = irDCValue * 0.95 + irValue * 0.05;
  redDCValue = redDCValue * 0.95 + redValue * 0.05;

  if (millis() - stateStartTime >= STABILIZATION_TIME) {
    currentState = MEASURING_HR_SPO2;
    stateStartTime = millis();
  }
}

void handleMeasuringHrSpO2() {
  irValue = particleSensor.getIR();
  redValue = particleSensor.getRed();
  if (irValue < 50000) { currentState = WAIT_FINGER; return; }

  if (checkForBeat(irValue)) {
    long delta = millis() - lastBeat;
    lastBeat = millis();
    beatsPerMinute = 60 / (delta / 1000.0);
    if (beatsPerMinute > 40 && beatsPerMinute < 200) {
      hrReadings[hrIndex] = beatsPerMinute;
      hrIndex = (hrIndex + 1) % RATE_SIZE;
      if (hrCount < RATE_SIZE) hrCount++;
    }
  }

  calculateSpO2();

  int currentHR = 0;
  for (byte i = 0; i < hrCount; i++) currentHR += hrReadings[i];
  if (hrCount) currentHR /= hrCount;

  int avgSpO2 = 0;
  for (byte i = 0; i < spo2Count; i++) avgSpO2 += spo2Readings[i];
  if (spo2Count) avgSpO2 /= spo2Count;

  int progress = map(millis() - stateStartTime, 0, HR_SPO2_DURATION, 0, SCREEN_WIDTH);
  progress = constrain(progress, 0, SCREEN_WIDTH);

  display.clearDisplay();
  display.fillRect(0, 0, progress, TOP_BAR_HEIGHT, SSD1306_WHITE);
  display.drawRect(0, 0, SCREEN_WIDTH, TOP_BAR_HEIGHT, SSD1306_WHITE);

  display.setTextSize(1);
  display.setCursor(0, 14);
  display.print("HR: ");
  display.setTextSize(2);
  display.setCursor(30, 14);
  display.print(currentHR ? currentHR : 0);
  display.print(" bpm");

  display.setTextSize(1);
  display.setCursor(0, 38);
  display.print("SpO2: ");
  display.setTextSize(2);
  display.setCursor(50, 38);
  display.print(avgSpO2 ? avgSpO2 : 0);
  display.print("%");

  display.display();

  if (millis() - stateStartTime >= HR_SPO2_DURATION) {
    finalHeartRate = currentHR;
    finalSpO2 = avgSpO2;
    currentState = HR_SPO2_COMPLETE;
    stateStartTime = millis();
  }
}

/* Other states unchanged visually — same layout logic */

void handleHrSpO2Complete(){ currentState = WAIT_HEAD; }
void handleWaitHead(){ currentState = MEASURING_TEMP; stateStartTime = millis(); resetTempMeasurements(); }
void handleTempComplete(){ currentState = SHOW_RESULTS; }

void handleMeasuringTemp() {
  float temp = mlx.readObjectTempC();
  if (!isnan(temp) && temp > 20 && temp < 45) {
    tempReadings[tempIndex] = temp;
    tempIndex = (tempIndex + 1) % TEMP_SIZE;
    if (tempCount < TEMP_SIZE) tempCount++;
  }

  float avgTemp = 0;
  for (byte i = 0; i < tempCount; i++) avgTemp += tempReadings[i];
  if (tempCount) avgTemp /= tempCount;

  display.clearDisplay();
  display.setCursor(0, 25);
  display.print("Temp: ");
  display.setTextSize(2);
  display.print(avgTemp, 1);
  display.print(" C");
  display.display();

  if (millis() - stateStartTime >= TEMP_DURATION) {
    finalTemp = avgTemp;
    currentState = TEMP_COMPLETE;
  }
}

void handleShowResults() {
  display.clearDisplay();
  display.setCursor(0, 0);
  display.println("=== RESULTS ===");
  display.setCursor(0, 18);
  display.print("HR: "); display.println(finalHeartRate);
  display.setCursor(0, 34);
  display.print("SpO2: "); display.println(finalSpO2);
  display.setCursor(0, 50);
  display.print("Temp: "); display.print(finalTemp, 1); display.println(" C");
  display.display();
}

/* Helpers */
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
      currentSpo2 = constrain(110 - 25 * R, 70, 100);
      spo2Readings[spo2Index] = currentSpo2;
      spo2Index = (spo2Index + 1) % SPO2_SIZE;
      if (spo2Count < SPO2_SIZE) spo2Count++;
    }

    samplesCount = 0;
    irACValueSqSum = 0;
    redACValueSqSum = 0;
  }
}

void resetHrSpO2Measurements() {
  hrIndex = hrCount = spo2Index = spo2Count = 0;
  irDCValue = redDCValue = irACValueSqSum = redACValueSqSum = 0;
  samplesCount = 0;
  lastBeat = 0;
}

void resetTempMeasurements() { tempIndex = tempCount = 0; }
