#include <Wire.h>
#include "MAX30105.h"

#include "heartRate.h"

#include <Adafruit_GFX.h>
#include <Adafruit_SSD1306.h>
#include <Adafruit_MLX90614.h>

/* ================= I2C BUSES ================= */
TwoWire I2C_OLED = Wire;     // SDA 21, SCL 22
TwoWire I2C_SENS = Wire1;   // SDA 26, SCL 25

/* ================= OLED ================= */
#define SCREEN_WIDTH 128
#define SCREEN_HEIGHT 64
#define OLED_RESET -1
Adafruit_SSD1306 display(SCREEN_WIDTH, SCREEN_HEIGHT, &I2C_OLED, OLED_RESET);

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

void setup() {
  Serial.begin(115200);

  /* INIT I2C */
  I2C_OLED.begin(21, 22, 100000);
  I2C_SENS.begin(26, 25, 100000);

  /* OLED INIT */
  if (!display.begin(SSD1306_SWITCHCAPVCC, 0x3C)) {
    Serial.println("OLED not found");
    while (1);
  }
  display.clearDisplay();
  display.setTextColor(SSD1306_WHITE);

  /* MLX INIT */
  if (!mlx.begin(0x5A, &I2C_SENS)) {
    Serial.println("MLX90614 not found");
    while (1);
  }

  /* MAX30102 INIT */
  if (!particleSensor.begin(I2C_SENS, I2C_SPEED_FAST)) {
    Serial.println("MAX30102 not found");
    while (1);
  }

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

  displayStartup();
}

void loop() {
  irValue = particleSensor.getIR();
  redValue = particleSensor.getRed();

  if (irValue < 50000) {
    fingerDetected = false;
    resetMeasurements();
    showMessage("Place finger");
    delay(200);
    return;
  }

  if (!fingerDetected) {
    fingerDetected = true;
    startTime = millis();
    resetMeasurements();
  }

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

  calculateSpO2();

  static unsigned long lastUpdate = 0;
  if (millis() - lastUpdate > 1000) {
    updateDisplay();
    lastUpdate = millis();
  }

  delay(25);
}

/* ================= DISPLAY ================= */
void updateDisplay() {
  display.clearDisplay();

  if (millis() - startTime < STABILIZATION_TIME) {
    display.setTextSize(1);
    display.setCursor(0, 20);
    display.print("Stabilizing...");
    display.display();
    return;
  }

  float temp = mlx.readObjectTempC();

  display.setTextSize(1);
  display.setCursor(0, 0);
  display.print("HR:");
  display.setTextSize(2);
  display.setCursor(30, 0);
  display.print(beatAvg);
  display.print(" bpm");

  display.setTextSize(1);
  display.setCursor(0, 24);
  display.print("SpO2:");
  display.setTextSize(2);
  display.setCursor(40, 24);
  display.print(spo2);
  display.print("%");

  display.setTextSize(1);
  display.setCursor(0, 50);
  display.print("Temp:");
  display.print(temp, 1);
  display.print(" C");

  display.display();
}

void showMessage(const char *msg) {
  display.clearDisplay();
  display.setTextSize(1);
  display.setCursor(0, 28);
  display.print(msg);
  display.display();
}

void displayStartup() {
  display.clearDisplay();
  display.setTextSize(2);
  display.setCursor(10, 20);
  display.print("BAYMAX");
  display.display();
  delay(2000);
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
