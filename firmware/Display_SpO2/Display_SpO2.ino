/*
 * MAX30102 Heart Rate and SpO2 Monitor
 * OLED + Real-time Serial Output
 */

#include <Wire.h>
#include <Adafruit_GFX.h>
#include <Adafruit_SSD1306.h>
#include "MAX30105.h"

/* ================= OLED ================= */
#define OLED_ADDR 0x3C
#define SCREEN_WIDTH 128
#define SCREEN_HEIGHT 64
Adafruit_SSD1306 display(SCREEN_WIDTH, SCREEN_HEIGHT, &Wire, -1);

/* ================= SENSOR ================= */
MAX30105 particleSensor;

/* ================= HEART RATE ================= */
const byte RATE_SIZE = 4;
byte rates[RATE_SIZE];
byte rateSpot = 0;
float beatsPerMinute;
int beatAvg = 0;

long lastPeakTime = 0;
const int MIN_PEAK_DISTANCE = 300;
const int MAX_PEAK_DISTANCE = 2000;

/* ================= FILTERS ================= */
float dcIR = 0, dcRED = 0;
const float ALPHA_DCF = 0.95;

#define MA_SIZE 5
float maIR[MA_SIZE], maRED[MA_SIZE];
int maIndex = 0;

/* ================= PEAK ================= */
float lastIR = 0, lastLastIR = 0;
float thresholdIR = 0;
const float THRESHOLD_ALPHA = 0.02;

/* ================= SPO2 ================= */
float irAC = 0, redAC = 0, irDC = 0, redDC = 0;
float spo2 = 0;

/* ================= FLAGS ================= */
bool fingerDetected = false;
bool validHR = false;
bool validSpO2 = false;

/* ================= TIMING ================= */
unsigned long lastDisplay = 0;
unsigned long lastSerial = 0;

/* ============ FUNCTION PROTOTYPES (FIX) ============ */
float dcFilter(float x, float &dc);
float movingAvg(float v, float *buf);
bool detectPeak(float v);
void updateACDC(float ir, float red);
float calculateSpO2();
void drawOLED();
void drawNoFinger(long ir);
void serialOutput(long ir, long red, float fir);
/* =================================================== */

void setup() {
  Serial.begin(115200);

  Wire.begin(22, 23);
  Wire.setClock(100000); // OLED safe speed

  display.begin(SSD1306_SWITCHCAPVCC, OLED_ADDR);
  display.clearDisplay();
  display.setTextColor(WHITE);
  display.setCursor(0, 20);
  display.println("Initializing...");
  display.display();

  if (!particleSensor.begin(Wire, I2C_SPEED_FAST)) {
    while (1);
  }

  particleSensor.setup(
    0x1F, 4, 2, 100, 411, 4096
  );

  display.clearDisplay();
  display.setCursor(0, 20);
  display.println("Place finger");
  display.display();
}

void loop() {
  long ir = particleSensor.getIR();
  long red = particleSensor.getRed();

  if (ir < 20000) {
    fingerDetected = false;
    validHR = false;
    validSpO2 = false;
    beatAvg = 0;
    spo2 = 0;
    drawNoFinger(ir);
    serialOutput(ir, red, 0);
    delay(50);
    return;
  }

  fingerDetected = true;

  float fIR = dcFilter(ir, dcIR);
  float fRED = dcFilter(red, dcRED);

  fIR = movingAvg(fIR, maIR);
  fRED = movingAvg(fRED, maRED);

  updateACDC(fIR, fRED);

  if (detectPeak(fIR)) {
    long now = millis();
    long dt = now - lastPeakTime;

    if (dt > MIN_PEAK_DISTANCE && dt < MAX_PEAK_DISTANCE) {
      beatsPerMinute = 60000.0 / dt;
      if (beatsPerMinute > 40 && beatsPerMinute < 200) {
        rates[rateSpot++] = beatsPerMinute;
        rateSpot %= RATE_SIZE;

        beatAvg = 0;
        for (int i = 0; i < RATE_SIZE; i++) beatAvg += rates[i];
        beatAvg /= RATE_SIZE;

        validHR = true;
      }
    }
    lastPeakTime = now;
  }

  static unsigned long lastSpO2 = 0;
  if (millis() - lastSpO2 > 1000 && validHR) {
    spo2 = calculateSpO2();
    validSpO2 = (spo2 > 80 && spo2 <= 100);
    lastSpO2 = millis();
  }

  if (millis() - lastDisplay > 500) {
    drawOLED();
    lastDisplay = millis();
  }

  if (millis() - lastSerial > 100) {
    serialOutput(ir, red, fIR);
    lastSerial = millis();
  }

  lastLastIR = lastIR;
  lastIR = fIR;
}

/* ================= FUNCTIONS ================= */

float dcFilter(float x, float &dc) {
  dc = dc * ALPHA_DCF + x * (1 - ALPHA_DCF);
  return x - dc;
}

float movingAvg(float v, float *buf) {
  buf[maIndex] = v;
  maIndex = (maIndex + 1) % MA_SIZE;
  float s = 0;
  for (int i = 0; i < MA_SIZE; i++) s += buf[i];
  return s / MA_SIZE;
}

bool detectPeak(float v) {
  thresholdIR = thresholdIR * (1 - THRESHOLD_ALPHA) + abs(v) * THRESHOLD_ALPHA;
  return (lastIR > v && lastIR > lastLastIR && lastIR > thresholdIR * 0.6);
}

void updateACDC(float ir, float red) {
  static float irMax = -1e6, irMin = 1e6;
  static float redMax = -1e6, redMin = 1e6;
  static unsigned long t = 0;

  irMax = max(irMax, ir);
  irMin = min(irMin, ir);
  redMax = max(redMax, red);
  redMin = min(redMin, red);

  if (millis() - t > 2000) {
    irAC = irMax - irMin;
    redAC = redMax - redMin;
    irDC = (irMax + irMin) / 2;
    redDC = (redMax + redMin) / 2;
    irMax = -1e6; irMin = 1e6;
    redMax = -1e6; redMin = 1e6;
    t = millis();
  }
}

float calculateSpO2() {
  if (irAC == 0 || irDC == 0 || redDC == 0) return 0;
  float R = (redAC / redDC) / (irAC / irDC);
  return constrain(110.0 - 25.0 * R, 0, 100);
}

/* ================= OLED ================= */

void drawOLED() {
  display.clearDisplay();
  display.setTextSize(1);
  display.setCursor(0, 0);
  display.println("Health Monitor");
  display.drawLine(0, 10, 128, 10, WHITE);

  display.setCursor(0, 18);
  display.print("HR: ");
  display.print(validHR ? beatAvg : 0);

  display.setCursor(0, 36);
  display.print("SpO2: ");
  display.print(validSpO2 ? (int)spo2 : 0);

  display.display();
}

void drawNoFinger(long ir) {
  display.clearDisplay();
  display.setCursor(0, 22);
  display.println("No Finger");
  display.print("IR:");
  display.println(ir);
  display.display();
}

/* ================= SERIAL ================= */

void serialOutput(long ir, long red, float fir) {
  Serial.print("IR:");
  Serial.print(ir);
  Serial.print(",RED:");
  Serial.print(red);
  Serial.print(",FIR:");
  Serial.print(fir, 1);
  Serial.print(",BPM:");
  Serial.print(validHR ? beatAvg : 0);
  Serial.print(",SpO2:");
  Serial.print(validSpO2 ? spo2 : 0);
  Serial.print(",FINGER:");
  Serial.println(fingerDetected);
}
