#include <Wire.h>
#include "MAX30105.h"
#include "heartRate.h"
#include <Adafruit_GFX.h>
#include <Adafruit_SSD1306.h>
#include <Adafruit_MLX90614.h>

/* ================= I2C PINS ================= */
#define OLED_SDA 21
#define OLED_SCL 22
#define SENSOR_SDA 25
#define SENSOR_SCL 26

/* ================= OLED ================= */
#define SCREEN_WIDTH 128
#define SCREEN_HEIGHT 64
#define OLED_RESET -1
#define YELLOW_HEIGHT 8

TwoWire Wire_OLED = TwoWire(0);
Adafruit_SSD1306 display(SCREEN_WIDTH, SCREEN_HEIGHT, &Wire_OLED, OLED_RESET);

TwoWire Wire_Sensors = TwoWire(1);

/* ================= SENSORS ================= */
MAX30105 particleSensor;
Adafruit_MLX90614 mlx = Adafruit_MLX90614();

/* ================= MAX30102 CONFIG ================= */
const byte LED_BRIGHTNESS = 0x7F;
const byte SAMPLE_AVG = 4;
const byte LED_MODE = 2;
const int SAMPLE_RATE = 400;
const int PULSE_WIDTH = 411;
const int ADC_RANGE = 4096;

/* ================= MEASUREMENT STATE ================= */
enum State {
  WAIT_FINGER,
  STABILIZING,
  MEASURING_HR_SPO2,
  HR_SPO2_COMPLETE,
  WAIT_HEAD,
  MEASURING_TEMP,
  TEMP_COMPLETE,
  SHOW_RESULTS
};

State currentState = WAIT_FINGER;

/* ================= HEART RATE ================= */
const byte RATE_SIZE = 15;
byte hrReadings[RATE_SIZE];
byte hrIndex = 0;
byte hrCount = 0;
long lastBeat = 0;
float beatsPerMinute = 0;

/* ================= SPO2 ================= */
const byte SPO2_SIZE = 15;
byte spo2Readings[SPO2_SIZE];
byte spo2Index = 0;
byte spo2Count = 0;

long irValue, redValue;
float irDCValue = 0, redDCValue = 0;
float irACValueSqSum = 0, redACValueSqSum = 0;
int samplesCount = 0;
const int SAMPLES_RECORDED = 25;
int currentSpo2 = 0;

/* ================= TEMPERATURE ================= */
const byte TEMP_SIZE = 10;
float tempReadings[TEMP_SIZE];
byte tempIndex = 0;
byte tempCount = 0;

/* ================= STORED FINAL VALUES ================= */
int finalHeartRate = 0;
int finalSpO2 = 0;
float finalTemp = 0;

/* ================= TIMING ================= */
unsigned long stateStartTime = 0;
const unsigned long STABILIZATION_TIME = 3000;  // 3 seconds to stabilize
const unsigned long HR_SPO2_DURATION = 15000;   // 15 seconds
const unsigned long TEMP_DURATION = 5000;        // 5 seconds

void setup() {
  Serial.begin(115200);
  
  Wire_OLED.begin(OLED_SDA, OLED_SCL, 100000);
  Wire_Sensors.begin(SENSOR_SDA, SENSOR_SCL, 100000);
  delay(100);

  // Initialize OLED
  if (!display.begin(SSD1306_SWITCHCAPVCC, 0x3C)) {
    while (1) delay(1000);
  }
  display.clearDisplay();
  display.display();

  // Initialize MLX90614
  mlx.begin(0x5A, &Wire_Sensors);

  // Initialize MAX30102
  if (!particleSensor.begin(Wire_Sensors, I2C_SPEED_STANDARD)) {
    while (1) delay(1000);
  }

  particleSensor.setup(LED_BRIGHTNESS, SAMPLE_AVG, LED_MODE, SAMPLE_RATE, PULSE_WIDTH, ADC_RANGE);
  particleSensor.setPulseAmplitudeRed(LED_BRIGHTNESS);
  particleSensor.setPulseAmplitudeIR(LED_BRIGHTNESS);
}

void loop() {
  switch (currentState) {
    case WAIT_FINGER:
      handleWaitFinger();
      break;
      
    case STABILIZING:
      handleStabilizing();
      break;
      
    case MEASURING_HR_SPO2:
      handleMeasuringHrSpO2();
      break;
      
    case HR_SPO2_COMPLETE:
      handleHrSpO2Complete();
      break;
      
    case WAIT_HEAD:
      handleWaitHead();
      break;
      
    case MEASURING_TEMP:
      handleMeasuringTemp();
      break;
      
    case TEMP_COMPLETE:
      handleTempComplete();
      break;
      
    case SHOW_RESULTS:
      handleShowResults();
      break;
  }
  
  delay(60);
}

/* ================= STATE HANDLERS ================= */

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
  
  // Check if finger removed
  if (irValue < 50000) {
    currentState = WAIT_FINGER;
    return;
  }
  
  display.clearDisplay();
  display.setTextSize(1);
  display.setCursor(0, 25);
  display.println("Stabilizing...");
  display.display();
  
  // Continue reading to stabilize DC values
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
  
  // Check if finger removed
  if (irValue < 50000) {
    currentState = WAIT_FINGER;
    return;
  }
  
  // Detect heartbeat
  if (checkForBeat(irValue)) {
    long delta = millis() - lastBeat;
    lastBeat = millis();
    beatsPerMinute = 60 / (delta / 1000.0);

    if (beatsPerMinute > 40 && beatsPerMinute < 200) {
      hrReadings[hrIndex] = (byte)beatsPerMinute;
      hrIndex = (hrIndex + 1) % RATE_SIZE;
      if (hrCount < RATE_SIZE) hrCount++;
    }
  }
  
  // Calculate SpO2
  calculateSpO2();
  
  // Calculate current averages
  int currentHR = 0;
  if (hrCount > 0) {
    for (byte i = 0; i < hrCount; i++) currentHR += hrReadings[i];
    currentHR /= hrCount;
  }
  
  int avgSpO2 = 0;
  if (spo2Count > 0) {
    for (byte i = 0; i < spo2Count; i++) avgSpO2 += spo2Readings[i];
    avgSpO2 /= spo2Count;
  }
  
  // Draw progress bar
  unsigned long elapsed = millis() - stateStartTime;
  int progress = map(elapsed, 0, HR_SPO2_DURATION, 0, SCREEN_WIDTH);
  if (progress > SCREEN_WIDTH) progress = SCREEN_WIDTH;
  
  display.clearDisplay();
  
  // Progress bar in yellow section
  display.fillRect(0, 0, progress, YELLOW_HEIGHT, SSD1306_WHITE);
  display.drawRect(0, 0, SCREEN_WIDTH, YELLOW_HEIGHT, SSD1306_WHITE);
  
  // Display readings
  display.setTextSize(1);
  display.setCursor(0, 22);
  display.print("HR: ");
  display.setTextSize(2);
  display.setCursor(30, 20);
  if (currentHR > 0) {
    display.print(currentHR);
  } else {
    display.print("--");
  }
  display.print(" bpm");
  
  display.setTextSize(1);
  display.setCursor(0, 46);
  display.print("SpO2: ");
  display.setTextSize(2);
  display.setCursor(50, 44);
  if (avgSpO2 > 0) {
    display.print(avgSpO2);
  } else {
    display.print("--");
  }
  display.print("%");
  
  display.display();
  
  // Check if duration complete
  if (elapsed >= HR_SPO2_DURATION) {
    // Store final values
    finalHeartRate = currentHR;
    finalSpO2 = avgSpO2;
    currentState = HR_SPO2_COMPLETE;
    stateStartTime = millis();
  }
}

void handleHrSpO2Complete() {
  display.clearDisplay();
  
  // Full progress bar
  display.fillRect(0, 0, SCREEN_WIDTH, YELLOW_HEIGHT, SSD1306_WHITE);
  
  // Checkmark in yellow section
  display.drawLine(40, 8, 50, 13, SSD1306_BLACK);
  display.drawLine(50, 13, 70, 3, SSD1306_BLACK);
  display.drawLine(40, 9, 50, 14, SSD1306_BLACK);
  display.drawLine(50, 14, 70, 4, SSD1306_BLACK);
  
  display.setTextSize(1);
  display.setCursor(0, 28);
  display.println("Measurement");
  display.setCursor(0, 40);
  display.println("Complete!");
  
  display.display();
  
  if (millis() - stateStartTime >= 2000) {
    currentState = WAIT_HEAD;
  }
}

void handleWaitHead() {
  display.clearDisplay();
  display.setTextSize(1);
  display.setCursor(0, 20);
  display.println("Place forehead");
  display.setCursor(0, 35);
  display.println("above sensor");
  display.display();
  
  // Auto-advance after 3 seconds
  static unsigned long waitStartTime = 0;
  if (waitStartTime == 0) waitStartTime = millis();
  
  if (millis() - waitStartTime >= 3000) {
    currentState = MEASURING_TEMP;
    stateStartTime = millis();
    resetTempMeasurements();
    waitStartTime = 0;
  }
}

void handleMeasuringTemp() {
  float temp = mlx.readObjectTempC();
  
  // Store temperature reading
  if (!isnan(temp) && temp > 20 && temp < 45) {
    tempReadings[tempIndex] = temp;
    tempIndex = (tempIndex + 1) % TEMP_SIZE;
    if (tempCount < TEMP_SIZE) tempCount++;
  }
  
  // Calculate average
  float avgTemp = 0;
  if (tempCount > 0) {
    for (byte i = 0; i < tempCount; i++) avgTemp += tempReadings[i];
    avgTemp /= tempCount;
  }
  
  // Progress
  unsigned long elapsed = millis() - stateStartTime;
  int progress = map(elapsed, 0, TEMP_DURATION, 0, SCREEN_WIDTH);
  if (progress > SCREEN_WIDTH) progress = SCREEN_WIDTH;
  
  display.clearDisplay();
  
  // Progress bar
  display.fillRect(0, 0, progress, YELLOW_HEIGHT, SSD1306_WHITE);
  display.drawRect(0, 0, SCREEN_WIDTH, YELLOW_HEIGHT, SSD1306_WHITE);
  
  display.setTextSize(1);
  display.setCursor(0, 22);
  display.println("Measuring");
  display.setCursor(0, 35);
  display.println("Temperature...");
  
  display.setTextSize(2);
  display.setCursor(20, 48);
  if (avgTemp > 0) {
    display.print(avgTemp, 1);
    display.print(" C");
  }
  
  display.display();
  
  if (elapsed >= TEMP_DURATION) {
    finalTemp = avgTemp;
    currentState = TEMP_COMPLETE;
    stateStartTime = millis();
  }
}

void handleTempComplete() {
  display.clearDisplay();
  
  // Full progress bar with checkmark
  display.fillRect(0, 0, SCREEN_WIDTH, YELLOW_HEIGHT, SSD1306_WHITE);
  display.drawLine(40, 8, 50, 13, SSD1306_BLACK);
  display.drawLine(50, 13, 70, 3, SSD1306_BLACK);
  display.drawLine(40, 9, 50, 14, SSD1306_BLACK);
  display.drawLine(50, 14, 70, 4, SSD1306_BLACK);
  
  display.setTextSize(1);
  display.setCursor(0, 28);
  display.println("Temperature");
  display.setCursor(0, 40);
  display.println("Complete!");
  
  display.display();
  
  if (millis() - stateStartTime >= 2000) {
    currentState = SHOW_RESULTS;
  }
}

void handleShowResults() {
  display.clearDisplay();
  
  display.setTextSize(1);
  display.setCursor(0, 0);
  display.println("=== RESULTS ===");
  
  display.setCursor(0, 15);
  display.print("HR: ");
  display.print(finalHeartRate);
  display.println(" bpm");
  
  display.setCursor(0, 30);
  display.print("SpO2: ");
  display.print(finalSpO2);
  display.println(" %");
  
  display.setCursor(0, 45);
  display.print("Temp: ");
  display.print(finalTemp, 1);
  display.println(" C");
  
  display.display();
  
  // Stay in this state (can add reset button functionality later)
}

/* ================= HELPER FUNCTIONS ================= */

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
      
      // Store SpO2 reading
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
  hrIndex = 0;
  hrCount = 0;
  spo2Index = 0;
  spo2Count = 0;
  irDCValue = 0;
  redDCValue = 0;
  irACValueSqSum = 0;
  redACValueSqSum = 0;
  samplesCount = 0;
  lastBeat = 0;
}

void resetTempMeasurements() {
  tempIndex = 0;
  tempCount = 0;
}