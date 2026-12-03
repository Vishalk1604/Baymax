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

/* ================ NEW: STATE MACHINE & BUFFERS ================ */
#define HR_DURATION 15000
#define TEMP_DURATION 5000
#define AVG_SIZE 12
enum State { WAIT_FINGER, HR_MEASURE, TEMP_MEASURE, FINAL_SCREEN };
State state = WAIT_FINGER;

int hrReadings[AVG_SIZE];
int spo2Readings[AVG_SIZE];
float tempReadings[AVG_SIZE];
int hrIdx = 0, spo2Idx = 0, tempIdx = 0;

int finalHR = 0;
int finalSpO2 = 0;
float finalTemp = 0.0;

unsigned long stateStartTime = 0;
unsigned long lastHRPush = 0;
unsigned long lastSpO2Push = 0;
bool hrTimerStarted = false;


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
  // Initial screen will prompt user; don't show diagnostics banner

  /* MLX90614 INIT - Address 0x5A confirmed */
  mlxAvailable = mlx.begin(0x5A, &Wire_Sensors);
  
  if (mlxAvailable) Serial.println("MLX90614: OK");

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
  display.clearDisplay();
  display.display();
}

void loop() {
  // Read sensor values every loop
  irValue = particleSensor.getIR();
  redValue = particleSensor.getRed();

  switch (state) {
    case WAIT_FINGER:
      startFrame();
      showTopBar();
      showCenterText("Place finger\non the sensor");
      endFrame();

      if (irValue > 50000) {
        // finger detected -> enter HR/SpO2 phase (timer will start once a valid HR arrives)
        state = HR_MEASURE;
        hrTimerStarted = false;
        stateStartTime = 0;
        // reset buffers
        for (int i=0;i<AVG_SIZE;i++) { hrReadings[i]=0; spo2Readings[i]=0; }
        hrIdx = spo2Idx = 0;
        lastHRPush = lastSpO2Push = 0;
      }
      break;

    case HR_MEASURE:
      // heartbeat detection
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
          // start HR countdown when a stable HR above threshold is seen
          if (!hrTimerStarted && beatAvg > 40) {
            hrTimerStarted = true;
            stateStartTime = millis();
          }
        }
      }

      // SpO2 calculation
      calculateSpO2();

      // push recent readings periodically to buffers for averaging
      if (beatAvg > 0 && millis() - lastHRPush >= 500) {
        hrReadings[hrIdx++ % AVG_SIZE] = beatAvg;
        lastHRPush = millis();
      }
      if (spo2 > 0 && millis() - lastSpO2Push >= 500) {
        spo2Readings[spo2Idx++ % AVG_SIZE] = spo2;
        lastSpO2Push = millis();
      }

      // render UI
      startFrame();
      // only draw progress while timer is running
      if (hrTimerStarted) drawProgressBar(HR_DURATION); else showTopBar();
      if (!hrTimerStarted) showCenterText("Stabilizing..."); else showLiveVitals();
      endFrame();

      if (hrTimerStarted && millis() - stateStartTime >= HR_DURATION) {
        finalHR = averageInt(hrReadings);
        finalSpO2 = averageInt(spo2Readings);
        showTickFrame();
        delay(1200);
        state = TEMP_MEASURE;
        stateStartTime = millis();
        // reset temp buffer
        for (int i=0;i<AVG_SIZE;i++) tempReadings[i]=0;
        tempIdx = 0;
      }
      break;

    case TEMP_MEASURE:
      // UI
      startFrame();
      drawProgressBar(TEMP_DURATION);
      showCenterText("Put your head\nabove sensor");
      endFrame();

      if (mlxAvailable) {
        float t = mlx.readObjectTempC();
        if (!isnan(t) && t > 20 && t < 45) tempReadings[tempIdx++ % AVG_SIZE] = t;
      }

      if (millis() - stateStartTime >= TEMP_DURATION) {
        finalTemp = averageFloat(tempReadings);
        showTickFrame();
        delay(1200);
        state = FINAL_SCREEN;
      }
      break;

    case FINAL_SCREEN:
      startFrame();
      display.setTextSize(3);
      display.setCursor(0,0);
      display.print("Results");

      display.setTextSize(1);
      display.setCursor(0,26);
      display.print("HR "); display.print(finalHR);

      display.setCursor(0,40);
      display.print("SpO2 "); display.print(finalSpO2); display.print("%");

      display.setCursor(0,54);
      display.print("Temp "); display.print(finalTemp,1);
      endFrame();
      // remain on final screen
      delay(1000);
      break;
  }

  delay(25);
}

/* ================= DISPLAY ================= */
void updateDisplay() {
  // No longer used: rendering happens in state machine via startFrame/endFrame
}

void showMessage(const char *msg) {
  // deprecated - use startFrame/showCenterText/endFrame
}

/* ================= NEW DISPLAY HELPERS ================= */
void startFrame() {
  display.clearDisplay();
}

void endFrame() {
  display.display();
}

void showCenterText(const char* msg) {
  display.setTextSize(1);
  display.setCursor(10,26);
  display.println(msg);
}

void drawProgressBar(int duration) {
  int w = map(millis()-stateStartTime, 0, duration, 0, SCREEN_WIDTH);
  display.fillRect(0,0,w,14,SSD1306_WHITE);
}

void showTopBar() {
  display.fillRect(0,0,SCREEN_WIDTH,14,SSD1306_WHITE);
}

void showLiveVitals() {
  showTopBar();
  display.setTextSize(2);
  display.setCursor(0,20);
  display.print("HR "); display.print(beatAvg);
  display.setCursor(0,44);
  display.print("SpO2 "); display.print(spo2); display.print("%");
}

void showTickFrame() {
  startFrame();
  display.setTextSize(4);
  display.setCursor(40,18);
  display.print("\xE2\x9C\x93");
  endFrame();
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

int averageInt(int *arr) {
  long sum = 0;
  int cnt = 0;
  for (int i=0;i<AVG_SIZE;i++) if (arr[i] != 0) { sum += arr[i]; cnt++; }
  if (cnt == 0) return 0;
  return sum / cnt;
}

float averageFloat(float *arr) {
  float sum = 0;
  int cnt = 0;
  for (int i=0;i<AVG_SIZE;i++) if (arr[i] != 0) { sum += arr[i]; cnt++; }
  if (cnt == 0) return 0.0;
  return sum / cnt;
}

void resetMeasurements() {
  beatAvg = 0;
  spo2 = 0;
  rateSpot = 0;
  irDCValue = redDCValue = 0;
  irACValueSqSum = redACValueSqSum = 0;
  samplesCount = 0;
  for (int i=0;i<AVG_SIZE;i++) { hrReadings[i]=0; spo2Readings[i]=0; tempReadings[i]=0; }
  hrIdx = spo2Idx = tempIdx = 0;
}