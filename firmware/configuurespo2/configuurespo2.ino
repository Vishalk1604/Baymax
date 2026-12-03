#include <Wire.h>
#include "MAX30105.h"
#include "heartRate.h"

MAX30105 particleSensor;

// Optimized configuration based on your sensor
const byte LED_BRIGHTNESS = 0x24;  // Balanced for accuracy
const byte SAMPLE_AVG = 4;
const byte LED_MODE = 2;           // Red + IR for SpO2
const int SAMPLE_RATE = 400;       // Hz
const int PULSE_WIDTH = 411;       // μs
const int ADC_RANGE = 4096;

// Heart rate tracking
const byte RATE_SIZE = 4;
byte rates[RATE_SIZE];
byte rateSpot = 0;
long lastBeat = 0;
float beatsPerMinute = 0;
int beatAvg = 0;

// SpO2 calculation
long irValue, redValue;
float irDCValue = 0;
float redDCValue = 0;
float irACValueSqSum = 0;
float redACValueSqSum = 0;
int samplesCount = 0;
const int SAMPLES_RECORDED = 25;
int spo2 = 0;

// State tracking
bool fingerDetected = false;
unsigned long startTime = 0;
const unsigned long STABILIZATION_TIME = 5000; // 5 seconds warmup

void setup() {
  Serial.begin(115200);
  Serial.println("\n╔══════════════════════════════════════════╗");
  Serial.println("║    MAX30102 Heart Rate & SpO2 Monitor    ║");
  Serial.println("╚══════════════════════════════════════════╝\n");
  
  // Initialize I2C
  Wire.begin();
  
  // Initialize sensor
  if (!particleSensor.begin(Wire, I2C_SPEED_FAST)) {
    Serial.println("❌ MAX30102 not found. Check connections:");
    Serial.println("   VIN → 3.3V | GND → GND");
    Serial.println("   SDA → GPIO21 | SCL → GPIO22");
    while (1);
  }
  
  // Configure sensor
  particleSensor.setup(LED_BRIGHTNESS, SAMPLE_AVG, LED_MODE, 
                       SAMPLE_RATE, PULSE_WIDTH, ADC_RANGE);
  
  particleSensor.setPulseAmplitudeRed(LED_BRIGHTNESS);
  particleSensor.setPulseAmplitudeIR(LED_BRIGHTNESS);
  
  Serial.println("✓ Sensor initialized successfully!");
  Serial.println("\n📍 Place your finger gently on the sensor...");
  Serial.println("   (Readings will stabilize in 5 seconds)\n");
  Serial.println("═══════════════════════════════════════════\n");
}

void loop() {
  // Read sensor values
  irValue = particleSensor.getIR();
  redValue = particleSensor.getRed();
  
  // Check for finger presence (auto-detect threshold)
  if (irValue < 50000) {
    if (fingerDetected) {
      Serial.println("\n✋ Finger removed\n");
      fingerDetected = false;
      resetMeasurements();
    }
    delay(100);
    return;
  }
  
  // Finger just detected
  if (!fingerDetected) {
    Serial.println("✓ Finger detected! Measuring...\n");
    fingerDetected = true;
    startTime = millis();
    resetMeasurements();
  }
  
  // Detect heartbeat
  if (checkForBeat(irValue) == true) {
    long delta = millis() - lastBeat;
    lastBeat = millis();
    
    beatsPerMinute = 60 / (delta / 1000.0);
    
    // Filter out unrealistic values
    if (beatsPerMinute > 40 && beatsPerMinute < 200) {
      rates[rateSpot++] = (byte)beatsPerMinute;
      rateSpot %= RATE_SIZE;
      
      // Calculate average heart rate
      beatAvg = 0;
      for (byte x = 0; x < RATE_SIZE; x++) {
        beatAvg += rates[x];
      }
      beatAvg /= RATE_SIZE;
    }
  }
  
  // Calculate SpO2
  calculateSpO2();
  
  // Display readings every 1 second
  static unsigned long lastDisplay = 0;
  if (millis() - lastDisplay >= 1000) {
    displayReadings();
    lastDisplay = millis();
  }
  
  delay(25);
}

void calculateSpO2() {
  samplesCount++;
  
  // DC component (slow-changing baseline)
  irDCValue = irDCValue * 0.95 + irValue * 0.05;
  redDCValue = redDCValue * 0.95 + redValue * 0.05;
  
  // AC component (heartbeat pulses)
  float irACValue = irValue - irDCValue;
  float redACValue = redValue - redDCValue;
  
  // Accumulate for RMS calculation
  irACValueSqSum += irACValue * irACValue;
  redACValueSqSum += redACValue * redACValue;
  
  // Calculate SpO2 after collecting enough samples
  if (samplesCount >= SAMPLES_RECORDED) {
    // Calculate RMS of AC components
    float irACValueRMS = sqrt(irACValueSqSum / SAMPLES_RECORDED);
    float redACValueRMS = sqrt(redACValueSqSum / SAMPLES_RECORDED);
    
    // Calculate R ratio (ratio of ratios)
    if (irDCValue > 0 && irACValueRMS > 0) {
      float R = (redACValueRMS / redDCValue) / (irACValueRMS / irDCValue);
      
      // Empirical formula for SpO2
      // Note: May need calibration against medical device
      spo2 = 110 - 25 * R;
      
      // Constrain to realistic range
      spo2 = constrain(spo2, 70, 100);
    }
    
    // Reset for next calculation
    samplesCount = 0;
    irACValueSqSum = 0;
    redACValueSqSum = 0;
  }
}

void displayReadings() {
  unsigned long elapsed = millis() - startTime;
  bool isStabilized = elapsed > STABILIZATION_TIME;
  
  // Show stabilization status
  if (!isStabilized) {
    Serial.print("⏳ Stabilizing... ");
    Serial.print((STABILIZATION_TIME - elapsed) / 1000);
    Serial.println(" seconds remaining");
    return;
  }
  
  // Only display if we have valid readings
  if (beatAvg > 0) {
    Serial.println("╔══════════════════════════════════════════╗");
    Serial.print("║  ❤️  Heart Rate:  ");
    
    // Format heart rate with proper spacing
    if (beatAvg < 100) Serial.print(" ");
    Serial.print(beatAvg);
    Serial.println(" bpm                  ║");
    
    Serial.print("║  🫁 SpO2:         ");
    if (spo2 < 100) Serial.print(" ");
    Serial.print(spo2);
    Serial.println(" %                    ║");
    
    Serial.println("╚══════════════════════════════════════════╝");
    
    // Health status indicator
    if (spo2 >= 95 && beatAvg >= 60 && beatAvg <= 100) {
      Serial.println("✅ Normal readings");
    } else if (spo2 < 95) {
      Serial.println("⚠️  Low SpO2 detected");
    } else if (beatAvg < 60) {
      Serial.println("⚠️  Low heart rate detected");
    } else if (beatAvg > 100) {
      Serial.println("⚠️  Elevated heart rate detected");
    }
    
    Serial.println();
  } else {
    Serial.println("📊 Collecting data... Keep finger still");
  }
  
  // Optional: Detailed signal info (uncomment if needed)
  /*
  Serial.print("Signal - IR: ");
  Serial.print(irValue / 1000);
  Serial.print("k | Instant HR: ");
  Serial.println(beatsPerMinute, 0);
  */
}

void resetMeasurements() {
  beatsPerMinute = 0;
  beatAvg = 0;
  spo2 = 0;
  rateSpot = 0;
  irDCValue = 0;
  redDCValue = 0;
  irACValueSqSum = 0;
  redACValueSqSum = 0;
  samplesCount = 0;
  
  // Clear rate array
  for (byte i = 0; i < RATE_SIZE; i++) {
    rates[i] = 0;
  }
}

// Optional: Function to get readings programmatically
void getReadings(int &hr, int &oxygen) {
  hr = beatAvg;
  oxygen = spo2;
}

// Optional: Check if readings are stable and valid
bool hasValidReadings() {
  return (fingerDetected && 
          beatAvg > 0 && 
          spo2 > 0 && 
          (millis() - startTime) > STABILIZATION_TIME);
}