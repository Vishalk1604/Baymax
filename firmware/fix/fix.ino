#include <Wire.h>
#include "MAX30105.h"
#include "heartRate.h"
#include <Adafruit_GFX.h>
#include <Adafruit_SSD1306.h>
#include <Adafruit_MLX90614.h>

/* ================= I2C ================= */
#define OLED_SDA 21
#define OLED_SCL 22
#define SENSOR_SDA 25
#define SENSOR_SCL 26

TwoWire Wire_OLED = TwoWire(0);
TwoWire Wire_Sensors = TwoWire(1);

/* ================= OLED ================= */
#define SCREEN_WIDTH 128
#define SCREEN_HEIGHT 64
Adafruit_SSD1306 display(SCREEN_WIDTH, SCREEN_HEIGHT, &Wire_OLED, -1);

/* ================= SENSORS ================= */
MAX30105 particleSensor;
Adafruit_MLX90614 mlx;

/* ================= MAX30102 CONFIG ================= */
const byte LED_BRIGHTNESS = 0x24;
const byte SAMPLE_AVG = 4;
const byte LED_MODE = 2;
const int SAMPLE_RATE = 400;
const int PULSE_WIDTH = 411;
const int ADC_RANGE = 4096;

/* ================= TIMING ================= */
#define HR_DURATION 15000
#define TEMP_DURATION 5000

/* ================= FILTER STORAGE ================= */
#define AVG_SIZE 12
int hrBuffer[AVG_SIZE];
int spo2Buffer[AVG_SIZE];
float tempBuffer[AVG_SIZE];
int hrIndex = 0, spo2Index = 0, tempIndex = 0;

/* ================= VALUES ================= */
int finalHR = 0;
int finalSpO2 = 0;
float finalTemp = 0;

/* ================= STATE MACHINE ================= */
enum State { WAIT_FINGER, HR_MEASURE, HR_DONE, TEMP_MEASURE, FINAL_SCREEN };
State state = WAIT_FINGER;

unsigned long stateStartTime = 0;
long lastBeat = 0;
float beatsPerMinute = 0;
int beatAvg = 0;
int spo2 = 0;

/* ================= SPO2 VARIABLES ================= */
float irDC = 0, redDC = 0;
float irSq = 0, redSq = 0;
int sampleCount = 0;

void setup() {
  Wire_OLED.begin(OLED_SDA, OLED_SCL);
  Wire_Sensors.begin(SENSOR_SDA, SENSOR_SCL);

  display.begin(SSD1306_SWITCHCAPVCC, 0x3C);
  display.clearDisplay();
  display.display();

  particleSensor.begin(Wire_Sensors, I2C_SPEED_STANDARD);
  particleSensor.setup(LED_BRIGHTNESS, SAMPLE_AVG, LED_MODE, SAMPLE_RATE, PULSE_WIDTH, ADC_RANGE);

  mlx.begin(0x5A, &Wire_Sensors);
}

void loop() {
  switch (state) {

    /* ================= WAIT FOR FINGER ================= */
    case WAIT_FINGER:
      startFrame();
      showCenterText("Place finger\non the sensor");
      endFrame();

      if (particleSensor.getIR() > 50000) {
        resetHRSpO2();
        state = HR_MEASURE;
        stateStartTime = millis();
      }
      break;

    /* ================= HR + SPO2 PHASE ================= */
    case HR_MEASURE:
      measureHRSpO2();

      startFrame();
      drawProgressBar(HR_DURATION);

      if (beatAvg == 0)
        showCenterText("Stabilizing...");
      else
        showLiveVitals();

      endFrame();

      if (millis() - stateStartTime >= HR_DURATION) {
        finalHR = averageInt(hrBuffer);
        finalSpO2 = averageInt(spo2Buffer);
        showTickFrame();
        delay(1200);
        state = TEMP_MEASURE;
        stateStartTime = millis();
      }
      break;

    /* ================= TEMP PHASE ================= */
    case TEMP_MEASURE: {
    startFrame();
    drawProgressBar(TEMP_DURATION);
    showCenterText("Head above sensor");
    endFrame();

    float t = mlx.readObjectTempC();

    if (!isnan(t) && t > 20 && t < 45) {
      tempBuffer[tempIndex++ % AVG_SIZE] = t;
    }

    if (millis() - stateStartTime >= TEMP_DURATION) {
      finalTemp = averageFloat(tempBuffer);
      showTickFrame();
      delay(1200);
      state = FINAL_SCREEN;
    }
    break;
}


    /* ================= FINAL DISPLAY ================= */
    case FINAL_SCREEN:
      startFrame();

      display.setTextSize(1);
      display.setCursor(0,0);
      display.print("Results");

      display.setTextSize(2);
      display.setCursor(0,18);
      display.print("HR "); display.print(finalHR);

      display.setCursor(0,38);
      display.print("SpO2 "); display.print(finalSpO2); display.print("%");

      display.setCursor(0,56);
      display.print("Temp "); display.print(finalTemp,1);

      endFrame();
      break;
  }
}

/* ================= HR & SPO2 LOGIC ================= */
void measureHRSpO2() {
  long irValue = particleSensor.getIR();
  long redValue = particleSensor.getRed();

  if (checkForBeat(irValue)) {
    long delta = millis() - lastBeat;
    lastBeat = millis();
    beatsPerMinute = 60 / (delta / 1000.0);

    if (beatsPerMinute > 40 && beatsPerMinute < 180) {
      beatAvg = beatsPerMinute;
      hrBuffer[hrIndex++ % AVG_SIZE] = beatAvg;
    }
  }

  irDC = 0.95 * irDC + 0.05 * irValue;
  redDC = 0.95 * redDC + 0.05 * redValue;

  float irAC = irValue - irDC;
  float redAC = redValue - redDC;

  irSq += irAC * irAC;
  redSq += redAC * redAC;
  sampleCount++;

  if (sampleCount >= 25) {
    float R = (sqrt(redSq/25)/redDC) / (sqrt(irSq/25)/irDC);
    spo2 = constrain(110 - 25 * R, 80, 100);
    spo2Buffer[spo2Index++ % AVG_SIZE] = spo2;
    irSq = redSq = 0;
    sampleCount = 0;
  }

  if (beatAvg == 0)
    showCenterText("Stabilizing...");
  else
    showLiveVitals();
}

/* ================= DISPLAY HELPERS ================= */
void showLiveVitals() {
  display.clearDisplay();
  showTopBar();
  display.setTextSize(2);
  display.setCursor(0,22);
  display.print("HR "); display.print(beatAvg);
  display.setCursor(0,44);
  display.print("SpO2 "); display.print(spo2); display.print("%");
  display.display();
}

void drawProgressBar(int duration) {
  int w = map(millis()-stateStartTime, 0, duration, 0, 128);
  display.fillRect(0, 0, w, 14, SSD1306_WHITE);
  display.display();
}

void showTopBar() {
  display.fillRect(0,0,128,14,SSD1306_WHITE);
}

void showCenterText(const char* msg) {
  display.clearDisplay();
  display.setTextSize(1);
  display.setCursor(10,24);
  display.println(msg);
  display.display();
}

void showTick() {
  display.clearDisplay();
  display.setTextSize(4);
  display.setCursor(40,18);
  display.print("✓");
  display.display();
}

/* ================= UTIL ================= */
int averageInt(int *arr) {
  long sum = 0;
  for (int i=0;i<AVG_SIZE;i++) sum += arr[i];
  return sum / AVG_SIZE;
}

float averageFloat(float *arr) {
  float sum = 0;
  for (int i=0;i<AVG_SIZE;i++) sum += arr[i];
  return sum / AVG_SIZE;
}

void resetHRSpO2() {
  for (int i=0;i<AVG_SIZE;i++) { hrBuffer[i]=0; spo2Buffer[i]=0; }
  hrIndex = spo2Index = 0;
}
