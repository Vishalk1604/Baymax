#include <Wire.h>
#include <Adafruit_GFX.h>
#include <Adafruit_SSD1306.h>
#include "MAX30105.h"
#include "spo2_algorithm.h"

// I2C Bus 1 for OLED
TwoWire I2COLED = TwoWire(0);

// I2C Bus 2 for MAX30102
TwoWire I2CMAX = TwoWire(1);

#define OLED_ADDR 0x3C

Adafruit_SSD1306 display(128, 64, &I2COLED, -1);
MAX30105 particleSensor;

void setup() {
  Serial.begin(115200);

  // Start OLED I2C (Bus 1)
  I2COLED.begin(21, 22);   // SDA, SCL
  if (!display.begin(SSD1306_SWITCHCAPVCC, OLED_ADDR)) {
    Serial.println("OLED fail");
    while (1);
  }

  // Start MAX30102 I2C (Bus 2)
  I2CMAX.begin(25, 26);    // SDA, SCL
  if (!particleSensor.begin(I2CMAX, I2C_SPEED_FAST)) {
    Serial.println("MAX30102 fail");
    while (1);
  }

  particleSensor.setup();
  particleSensor.setPulseAmplitudeRed(0x0A);
  particleSensor.setPulseAmplitudeIR(0x0A);

  display.clearDisplay();
  display.setTextColor(WHITE);
}

void loop() {
  uint32_t irBuffer[100], redBuffer[100];
  int32_t spo2, heartRate;
  int8_t validSPO2, validHR;

  for (int i = 0; i < 100; i++) {
    while (!particleSensor.available()) particleSensor.check();
    redBuffer[i] = particleSensor.getRed();
    irBuffer[i] = particleSensor.getIR();
    particleSensor.nextSample();
  }

  maxim_heart_rate_and_oxygen_saturation(
    irBuffer, 100,
    redBuffer, &spo2, &validSPO2,
    &heartRate, &validHR
  );

  display.clearDisplay();
  display.setTextSize(2);
  display.setCursor(0, 10);
  display.print("HR: ");
  if (validHR) display.println(heartRate);
  else display.println("--");

  display.setCursor(0, 40);
  display.print("SpO2: ");
  if (validSPO2) display.println(spo2);
  else display.println("--");

  display.display();

  delay(200);
}
