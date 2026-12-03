//best

//Mobile App Integrated Health Monitor - Heart Rate, SpO2, and Temperature
#include <Wire.h>
#include "MAX30105.h"
#include "heartRate.h"

#include <Adafruit_GFX.h>
#include <Adafruit_SSD1306.h>
#include <Adafruit_MLX90614.h>

#include <BluetoothSerial.h>
#include <Adafruit_PWMServoDriver.h>

/* ================= I2C PIN DEFINITIONS ================= */
#define OLED_SDA 21
#define OLED_SCL 22
#define SENSOR_SDA 25
#define SENSOR_SCL 26

/* ================= LED PIN & PWM ================= */
#define BT_LED_PIN 2  // Bluetooth status LED
#define LED_PWM_FREQ 5000
#define LED_PWM_RESOLUTION 8  // 8-bit resolution (0-255)

/* ================= MEASUREMENT STATE MACHINE ================= */
enum MeasurementState {
  STATE_IDLE,
  STATE_WAIT_FINGER,
  STATE_MEASURING_HR_SPO2,
  STATE_WAIT_TEMP,
  STATE_MEASURING_TEMP,
  STATE_COMPLETE
};

MeasurementState currentState = STATE_IDLE;

/* ================= OLED ================= */
#define SCREEN_WIDTH 128
#define SCREEN_HEIGHT 64
#define OLED_RESET -1

// Create separate Wire instance for OLED
TwoWire Wire_OLED = TwoWire(0);
Adafruit_SSD1306 display(SCREEN_WIDTH, SCREEN_HEIGHT, &Wire_OLED, OLED_RESET);

// Create separate Wire instance for sensors
TwoWire Wire_Sensors = TwoWire(1);

/* ================= BLUETOOTH ================= */
BluetoothSerial SerialBT;
bool bluetoothConnected = false;

/* ================= LED PULSING VARIABLES ================= */
float ledBrightness = 0;
float ledDirection = 1;
const float LED_FADE_SPEED = 7;  // Adjust for faster/slower pulse (1-10)

/* ================= SENSORS ================= */
MAX30105 particleSensor;
Adafruit_MLX90614 mlx = Adafruit_MLX90614();

// Check if a given I2C address responds on the provided TwoWire bus
bool scanForAddress(TwoWire &wire, uint8_t address) {
  wire.beginTransmission(address);
  return (wire.endTransmission() == 0);
}

/* ================= SERVO MOTOR ================= */
Adafruit_PWMServoDriver pwm = Adafruit_PWMServoDriver(0x40, Wire_OLED);

#define SERVO0 0
#define SERVO1 1
#define SERVO2 2

#define SERVOMIN 110
#define SERVOMAX 510

int defaultAngle = 90;
int servoSpeedDelay = 20;  // ms between angle steps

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

/* ================= MEASUREMENT SESSION ================= */
struct MeasurementData {
  float heartRate = 0;
  int spo2Value = 0;
  float temperature = 0;
};
MeasurementData finalReadings;

/* ================= HR/SPO2 AVERAGING ================= */
const int HR_BUFFER_SIZE = 20;
int hrBuffer[HR_BUFFER_SIZE];
int hrBufferIndex = 0;
int hrBufferCount = 0;
float avgHeartRate = 0;

const int SPO2_BUFFER_SIZE = 15;
int spo2Buffer[SPO2_BUFFER_SIZE];
int spo2BufferIndex = 0;
int spo2BufferCount = 0;
float avgSpo2 = 0;

/* ================= TEMP AVERAGING ================= */
const int TEMP_BUFFER_SIZE = 20;
float tempBuffer[TEMP_BUFFER_SIZE];
int tempBufferIndex = 0;
int tempBufferCount = 0;
float avgTemp = 0;
float baselineTemp = 0;
bool tempChangeDetected = false;
const float TEMP_CHANGE_THRESHOLD = 2;
unsigned long tempMeasureStartTime = 0;
const unsigned long TEMP_MEASURE_DURATION = 10000;

/* ================= APP COMMUNICATION ================= */
String receivedCommand = "";
bool readingInProgress = false;
unsigned long readingStartTime = 0;
const unsigned long MAX_READING_TIME = 60000;

void setup() {
  Serial.begin(115200);
  
  // Setup LED PWM (New ESP32 Arduino Core 3.0+ API)
  ledcAttach(BT_LED_PIN, LED_PWM_FREQ, LED_PWM_RESOLUTION);
  ledcWrite(BT_LED_PIN, 0);  // Start with LED off
  
  // Initialize I2C buses
  Wire_OLED.begin(OLED_SDA, OLED_SCL, 100000);
  Wire_Sensors.begin(SENSOR_SDA, SENSOR_SCL, 100000);
  delay(100);

  /* OLED INIT - Address 0x3C confirmed */
  if (!display.begin(SSD1306_SWITCHCAPVCC, 0x3C)) {
    Serial.println("OLED Init Failed!");
    while (1) delay(1000);
  }
  
  Serial.println("OLED: OK");

  // Run startup animation
  startupAnimation();
  
  // Initialize Bluetooth
  SerialBT.begin("BAYMAX");
  
  Serial.println("BAYMAX Starting...");
  Serial.println("Bluetooth: Waiting for connection...");

  /* MLX90614 INIT - Address 0x5A confirmed */
  mlxAvailable = mlx.begin(0x5A, &Wire_Sensors);
  
  if (mlxAvailable) {
    Serial.println("MLX90614: OK");
  } else {
    Serial.println("MLX90614: Not Available");
  }

  /* PWM SERVO DRIVER INIT - Address 0x40 confirmed */
  pwm.begin();
  pwm.setPWMFreq(50);
  
  // Allow PWM driver to stabilize
  delay(500);
  
  // Set all servos to default 90° and stabilize
  pwm.setPWM(SERVO0, 0, angleToPulse(defaultAngle));
  pwm.setPWM(SERVO1, 0, angleToPulse(defaultAngle));
  pwm.setPWM(SERVO2, 0, angleToPulse(defaultAngle));
  
  // Allow servos to reach default position before startup sequence
  delay(1000);
  
  Serial.println("Servo Motor: OK");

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
  
  // Allow servos extra time to stabilize before startup sequence
  delay(500);
  
  // Run servo startup sequence
  servostartup();
  
  endAnimation();
  
  delay(1000);
}

void loop() {
  // Handle Bluetooth LED pulsing
  handleBluetoothLED();
  
  // Handle app communication
  handleSerialCommand();

  // State machine for measurement
  switch (currentState) {
    case STATE_IDLE:
      handleIdleState();
      break;
    
    case STATE_WAIT_FINGER:
      handleWaitFingerState();
      break;
    
    case STATE_MEASURING_HR_SPO2:
      handleMeasuringHRSpO2State();
      break;
    
    case STATE_WAIT_TEMP:
      handleWaitTempState();
      break;
    
    case STATE_MEASURING_TEMP:
      handleMeasuringTempState();
      break;
    
    case STATE_COMPLETE:
      handleCompleteState();
      break;
  }

  delay(25);
}

/* ================= STARTUP ANIMATION ================= */
void startupAnimation() {
  // Animation: Progress bar loading
  display.clearDisplay();
  display.setTextSize(1);
  display.setTextColor(SSD1306_WHITE);
  display.setCursor(28, 20);
  display.println(F("Initializing..."));
  
  // Draw progress bar outline
  display.drawRect(14, 35, 100, 10, SSD1306_WHITE);
  display.display();
  delay(200);
  
  // Fill progress bar
  for(int i = 0; i <= 96; i += 2) {
    display.fillRect(16, 37, i, 6, SSD1306_WHITE);
    display.display();
    delay(20);
  }
  
  delay(300);
  
  // Checkmark appear
  display.clearDisplay();
  display.setTextSize(1);
  display.setCursor(25, 20);
  display.println(F("System Ready!"));
  
  // Draw checkmark
  display.drawLine(50, 40, 58, 48, SSD1306_WHITE);
  display.drawLine(58, 48, 75, 32, SSD1306_WHITE);
  display.drawLine(51, 40, 59, 48, SSD1306_WHITE);
  display.drawLine(59, 48, 76, 32, SSD1306_WHITE);
  
  display.display();
  delay(800);
}

void endAnimation() {
  const char* frames[] = {"B", "Ba", "Bay", "Baym", "Bayma", "Baymax"};

  for (int i = 0; i < 6; i++) {
    display.clearDisplay();
    display.setTextSize(2);
    display.setTextColor(SSD1306_WHITE);
    display.setCursor(10, 20);
    display.print(frames[i]);
    display.display();
    delay(150);
  }
  
  delay(500);
  display.clearDisplay();
  display.display();
}

/* ================= BLUETOOTH LED HANDLER WITH SMOOTH PULSING ================= */
void handleBluetoothLED() {
  // Check Bluetooth connection status
  bluetoothConnected = SerialBT.hasClient();
  
  if (bluetoothConnected) {
    // Connected - LED stays ON at full brightness
    ledcWrite(BT_LED_PIN, 255);
  } else {
    // Not connected - Create smooth pulsing effect
    
    // Update brightness
    ledBrightness += ledDirection * LED_FADE_SPEED;
    
    // Reverse direction at boundaries
    if (ledBrightness >= 255) {
      ledBrightness = 255;
      ledDirection = -1;
    } else if (ledBrightness <= 0) {
      ledBrightness = 0;
      ledDirection = 1;
    }
    
    // Apply brightness to LED
    ledcWrite(BT_LED_PIN, (int)ledBrightness);
  }
}

void showInstructions(const char *msg1, const char *msg2 = "") {
  display.clearDisplay();
  display.setTextSize(2);
  display.setTextColor(SSD1306_WHITE);
  display.setCursor(0, 10);
  display.println(msg1);
  if (msg2[0] != '\0') {
    display.setCursor(0, 35);
    display.println(msg2);
  }
  display.display();
}

/* ================= SERIAL COMMUNICATION ================= */
void handleSerialCommand() {
  while (SerialBT.available()) {
    char c = SerialBT.read();
    if (c == '\n') {
      processCommand(receivedCommand);
      receivedCommand = "";
    } else {
      receivedCommand += c;
    }
  }
}

void processCommand(String cmd) {
  cmd.trim();
  cmd.toLowerCase();
  
  if (cmd == "start") {
    startMeasurement();
  }
  else if (cmd.length() == 1 && cmd[0] >= '1' && cmd[0] <= '6') {
    // Dispensing blocks for ~20 s, which would wreck a running measurement.
    if (readingInProgress) {
      sendToApp("ERROR", "Busy measuring, dispense after the reading");
      return;
    }
    int compartment = cmd[0] - '0';
    SerialBT.println(String("DISPENSING:") + compartment);
    dispense(compartment);
    // Distinct from SUCCESS:, which the app reads as "measurement complete".
    SerialBT.println(String("DISPENSED:") + compartment);
  }
  else if (cmd.length() > 0) {
    sendToApp("ERROR", "Unknown command");
  }
}

void startMeasurement() {
  if (readingInProgress) {
    sendToApp("ERROR", "Measurement already in progress");
    return;
  }

  readingInProgress = true;
  readingStartTime = millis();
  currentState = STATE_WAIT_FINGER;
  resetAllBuffers();
  baselineTemp = 0;
  tempChangeDetected = false;
  finalReadings = MeasurementData();  // never report a previous session's values

  SerialBT.println("ACK");
}

// Ends a measurement that can't finish: tells the app, then goes back to idle
// so the next "start" is accepted (previously the device stayed stuck and
// repeated the error every loop).
void abortMeasurement(const char *reason) {
  sendToApp("ERROR", reason);
  resetMeasurement();
  readingInProgress = false;
  currentState = STATE_IDLE;
}

/* ================= STATE HANDLERS ================= */
void handleIdleState() {
  static unsigned long lastUpdate = 0;
  if (millis() - lastUpdate > 2000) {
    display.clearDisplay();
    display.setTextSize(1);
    display.setCursor(0, 10);
    
    if (bluetoothConnected) {
      display.println("BT: Connected");
      display.setCursor(0, 25);
      display.println("Waiting for app");
      display.setCursor(0, 40);
      display.println("command...");
    } else {
      display.println("BT: Waiting for");
      display.setCursor(0, 25);
      display.println("connection...");
    }
    
    display.display();
    lastUpdate = millis();
  }
}

void handleWaitFingerState() {
  irValue = particleSensor.getIR();
  redValue = particleSensor.getRed();

  if (irValue < 50000) {
    if (millis() - readingStartTime > MAX_READING_TIME) {
      abortMeasurement("No finger detected");
      return;
    }
    showInstructions("Put finger", "on sensor");
    delay(100);
    return;
  }

  fingerDetected = true;
  startTime = millis();
  currentState = STATE_MEASURING_HR_SPO2;
  resetHRSpo2Buffers();
  showInstructions("Finger OK", "Measuring...");
  SerialBT.println("STATUS:HR_SPO2_MEASURING");
}

void handleMeasuringHRSpO2State() {
  irValue = particleSensor.getIR();
  redValue = particleSensor.getRed();

  if (irValue < 50000) {
    if (millis() - readingStartTime > MAX_READING_TIME) {
      abortMeasurement("HR/SPO2 measurement timeout");
      return;
    }
    showInstructions("Put finger", "back!");
    delay(100);
    return;
  }

  if (checkForBeat(irValue)) {
    long delta = millis() - lastBeat;
    lastBeat = millis();
    beatsPerMinute = 60 / (delta / 1000.0);

    if (beatsPerMinute > 40 && beatsPerMinute < 200) {
      addToHRBuffer((int)beatsPerMinute);
      calculateAverageHR();
    }
  }

  calculateSpO2();
  addToSpo2Buffer(spo2);
  calculateAverageSpo2();

  static unsigned long lastDisplay = 0;
  if (millis() - lastDisplay > 500) {
    displayMeasurementProgress("HR & SpO2", (int)avgHeartRate, (int)avgSpo2);
    lastDisplay = millis();
  }

  if (millis() - startTime > STABILIZATION_TIME && hrBufferCount >= 5) {
    currentState = STATE_WAIT_TEMP;
    showInstructions("Now measure", "temperature");
    delay(1000);
  }

  if (millis() - readingStartTime > MAX_READING_TIME) {
    abortMeasurement("HR/SPO2 measurement timeout");
  }
}

void handleWaitTempState() {
  if (mlxAvailable) {
    float currentTemp = mlx.readObjectTempC();
    
    if (baselineTemp == 0 && !isnan(currentTemp) && currentTemp > -40 && currentTemp < 125) {
      baselineTemp = currentTemp;
      showInstructions("Put head", "near sensor");
    } else if (baselineTemp > 0) {
      float tempDiff = abs(currentTemp - baselineTemp);
      
      if (tempDiff >= TEMP_CHANGE_THRESHOLD) {
        tempChangeDetected = true;
        tempMeasureStartTime = millis();
        currentState = STATE_MEASURING_TEMP;
        resetTempBuffer();
        showInstructions("Measuring", "temperature");
        SerialBT.println("STATUS:TEMP_MEASURING");
      }
    }
  } else {
    // Without the MLX90614 there is no temperature; sending TEMP=0 made the
    // app report hypothermia. Fail the reading instead.
    abortMeasurement("Temperature sensor not available");
    return;
  }

  if (millis() - readingStartTime > MAX_READING_TIME) {
    abortMeasurement("Temperature measurement timeout");
  }
}

void handleMeasuringTempState() {
  if (mlxAvailable) {
    float temp = mlx.readObjectTempC();
    
    if (!isnan(temp) && temp > -40 && temp < 125) {
      addToTempBuffer(temp);
      calculateAverageTemp();
      
      static unsigned long lastDisplay = 0;
      if (millis() - lastDisplay > 500) {
        displayTempProgress((int)avgTemp, tempBufferCount);
        lastDisplay = millis();
      }
    }
  }

  if (millis() - tempMeasureStartTime > TEMP_MEASURE_DURATION) {
    if (tempBufferCount == 0) {
      abortMeasurement("No valid temperature samples");
      return;
    }
    finalReadings.temperature = avgTemp;
    currentState = STATE_COMPLETE;
    return;
  }

  if (millis() - readingStartTime > MAX_READING_TIME) {
    abortMeasurement("Temperature measurement timeout");
  }
}

void handleCompleteState() {
  finalReadings.heartRate = avgHeartRate;
  finalReadings.spo2Value = (int)avgSpo2;

  displayFinalResults();
  sendFinalDataToApp();

  delay(3000);
  readingInProgress = false;
  currentState = STATE_IDLE;
  resetMeasurement();
}

/* ================= BUFFER MANAGEMENT ================= */
void resetAllBuffers() {
  resetHRSpo2Buffers();
  resetTempBuffer();
}

void resetHRSpo2Buffers() {
  hrBufferCount = 0;
  hrBufferIndex = 0;
  spo2BufferCount = 0;
  spo2BufferIndex = 0;
  avgHeartRate = 0;
  avgSpo2 = 0;
}

void resetTempBuffer() {
  tempBufferCount = 0;
  tempBufferIndex = 0;
  avgTemp = 0;
}

void addToHRBuffer(int hr) {
  hrBuffer[hrBufferIndex] = hr;
  hrBufferIndex = (hrBufferIndex + 1) % HR_BUFFER_SIZE;
  if (hrBufferCount < HR_BUFFER_SIZE) {
    hrBufferCount++;
  }
}

void calculateAverageHR() {
  if (hrBufferCount == 0) return;
  
  float sum = 0;
  for (int i = 0; i < hrBufferCount; i++) {
    sum += hrBuffer[i];
  }
  avgHeartRate = sum / hrBufferCount;
}

void addToSpo2Buffer(int spo2Val) {
  spo2Buffer[spo2BufferIndex] = spo2Val;
  spo2BufferIndex = (spo2BufferIndex + 1) % SPO2_BUFFER_SIZE;
  if (spo2BufferCount < SPO2_BUFFER_SIZE) {
    spo2BufferCount++;
  }
}

void calculateAverageSpo2() {
  if (spo2BufferCount == 0) return;
  
  float sum = 0;
  for (int i = 0; i < spo2BufferCount; i++) {
    sum += spo2Buffer[i];
  }
  avgSpo2 = sum / spo2BufferCount;
}

void addToTempBuffer(float temp) {
  tempBuffer[tempBufferIndex] = temp;
  tempBufferIndex = (tempBufferIndex + 1) % TEMP_BUFFER_SIZE;
  if (tempBufferCount < TEMP_BUFFER_SIZE) {
    tempBufferCount++;
  }
}

void calculateAverageTemp() {
  if (tempBufferCount == 0) return;
  
  float sum = 0;
  for (int i = 0; i < tempBufferCount; i++) {
    sum += tempBuffer[i];
  }
  avgTemp = sum / tempBufferCount;
}

void resetMeasurement() {
  resetAllBuffers();
  resetMeasurements();
  fingerDetected = false;
  tempChangeDetected = false;
  baselineTemp = 0;
}

/* ================= DISPLAY ================= */
void displayMeasurementProgress(const char *label, int value1, int value2) {
  display.clearDisplay();
  display.setTextSize(1);
  display.setTextColor(SSD1306_WHITE);
  
  display.setCursor(0, 0);
  display.println(label);
  
  display.setCursor(0, 15);
  display.print("HR: ");
  display.print(value1);
  display.println(" bpm");
  
  display.setCursor(0, 30);
  display.print("SpO2: ");
  display.print(value2);
  display.println("%");
  
  display.setCursor(0, 50);
  display.print("Samples: ");
  display.println(hrBufferCount);
  
  display.display();
}

void displayTempProgress(int temp, int samples) {
  display.clearDisplay();
  display.setTextSize(1);
  display.setTextColor(SSD1306_WHITE);
  
  display.setCursor(0, 0);
  display.println("Measuring Temp");
  
  display.setCursor(0, 20);
  display.print("Temp: ");
  display.print(avgTemp, 2);
  display.println(" C");
  
  display.setCursor(0, 40);
  display.print("Samples: ");
  display.println(samples);
  
  display.display();
}

void displayFinalResults() {
  display.clearDisplay();
  display.setTextSize(1);
  display.setTextColor(SSD1306_WHITE);
  
  display.setCursor(0, 0);
  display.println("=== RESULTS ===");
  
  display.setCursor(0, 15);
  display.print("HR: ");
  display.print((int)finalReadings.heartRate);
  display.println(" bpm");
  
  display.setCursor(0, 28);
  display.print("SpO2: ");
  display.print(finalReadings.spo2Value);
  display.println("%");
  
  display.setCursor(0, 41);
  display.print("Temp: ");
  display.print(finalReadings.temperature, 1);
  display.println(" C");
  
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

/* ================= APP COMMUNICATION ================= */
void sendToApp(const char *status, const char *message) {
  String response = String(status) + ":" + String(message);
  SerialBT.println(response);
}

void sendFinalDataToApp() {
  String dataString = "DATA:HR=";
  dataString += String((int)finalReadings.heartRate);
  dataString += ",SPO2=";
  dataString += String(finalReadings.spo2Value);
  dataString += ",TEMP=";
  dataString += String(finalReadings.temperature, 1);
  
  SerialBT.println(dataString);
  sendToApp("SUCCESS", "Readings complete");
}

/* ================= SERVO MOTOR FUNCTIONS ================= */

// Convert angle to pulse
int angleToPulse(int angle) {
  return map(angle, 0, 180, SERVOMIN, SERVOMAX);
}

// Smooth servo movement
void moveServoSmooth(int channel, int startAngle, int targetAngle) {
  if (startAngle < targetAngle) {
    for (int a = startAngle; a <= targetAngle; a++) {
      pwm.setPWM(channel, 0, angleToPulse(a));
      delay(servoSpeedDelay);
    }
  } else {
    for (int a = startAngle; a >= targetAngle; a--) {
      pwm.setPWM(channel, 0, angleToPulse(a));
      delay(servoSpeedDelay);
    }
  }
}

// Startup sequence
void servostartup() {
  moveServoSmooth(SERVO0, defaultAngle, 60);
  delay(100);
  moveServoSmooth(SERVO1, defaultAngle, 60);
  delay(100);
  moveServoSmooth(SERVO2, defaultAngle, 60);
  delay(100);
  moveServoSmooth(SERVO0, 60, 120);
  delay(100);
  moveServoSmooth(SERVO1, 60, 120);
  delay(100);
  moveServoSmooth(SERVO2, 60, 120);
  delay(100);
  moveServoSmooth(SERVO0, 120, defaultAngle);
  delay(100);
  moveServoSmooth(SERVO1, 120, defaultAngle);
  delay(100);
  moveServoSmooth(SERVO2, 120, defaultAngle);
  delay(100);
}

/* ================= DISPENSING ================= */
// Compartment N (app command "N") tilts one servo to an angle, holds it so
// the pill drops, then returns to rest. The app maps paracetamol→1,
// cetirizine→2, ibuprofen→3, famotidine→4; 5 and 6 are the user's own.
//
// Angles are the hand-tuned values from the original func1..func6.
// CHECK ON HARDWARE: compartments 1 and 2 both tilt servo 0 the same way
// (160° vs 150°); by the other servos' pattern one of them may be meant to
// tilt the opposite way (~30°).
//
// Previously compartments 3 and 5 never returned to rest (the gate stayed
// open), and 4 and 6 "returned" from 135°/120° after moving to 150°, which
// made the servo jump.
const uint8_t DISPENSE_SERVO[6] = { SERVO0, SERVO0, SERVO1, SERVO1, SERVO2, SERVO2 };
const int DISPENSE_ANGLE[6]     = { 160,    150,    30,     150,    30,     150    };
const unsigned long DISPENSE_HOLD_MS = 10000;

void dispense(int compartment) {
  if (compartment < 1 || compartment > 6) return;
  uint8_t servo = DISPENSE_SERVO[compartment - 1];
  int angle = DISPENSE_ANGLE[compartment - 1];

  showInstructions("Dispensing", "medicine...");
  moveServoSmooth(servo, defaultAngle, angle);
  delay(DISPENSE_HOLD_MS);
  moveServoSmooth(servo, angle, defaultAngle);
}