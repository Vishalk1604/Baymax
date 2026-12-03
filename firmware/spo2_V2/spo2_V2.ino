#include <Wire.h>
#include "MAX30105.h"
#include "spo2_algorithm.h"
#include <Adafruit_GFX.h>
#include <Adafruit_SSD1306.h>

#define SCREEN_WIDTH 128
#define SCREEN_HEIGHT 64
#define OLED_RESET -1

Adafruit_SSD1306 display(SCREEN_WIDTH, SCREEN_HEIGHT, &Wire, OLED_RESET);
MAX30105 sensor;

/* ===== SENSOR TUNING ===== */
#define SAMPLE_RATE   100
#define LED_BRIGHT    80
#define PULSE_WIDTH   411
#define ADC_RANGE     4096
#define AVG_SAMPLES   8
#define BUFFER_SIZE   200
/* ========================= */

uint32_t irBuffer[BUFFER_SIZE];
uint32_t redBuffer[BUFFER_SIZE];

int32_t bpm, spo2;
int8_t bpmValid, spo2Valid;

unsigned long lastOLED = 0;

void setup() {
  Serial.begin(115200);

  Wire.begin(22, 23);
  Wire.setClock(100000);   // 🔑 VERY IMPORTANT for yellow-blue OLED

  display.begin(SSD1306_SWITCHCAPVCC, 0x3C);
  display.clearDisplay();
  display.setTextColor(SSD1306_WHITE);

  // Draw static UI once
  display.setTextSize(1);
  display.setCursor(0, 0);
  display.println("Heart Monitor");
  display.drawFastHLine(0, 10, 128, SSD1306_WHITE);
  display.display();

  if (!sensor.begin(Wire, I2C_SPEED_FAST)) {
    Serial.println("MAX30102 not found");
    while (1);
  }

  sensor.setup(
    LED_BRIGHT,
    AVG_SAMPLES,
    2,
    SAMPLE_RATE,
    PULSE_WIDTH,
    ADC_RANGE
  );
}

void loop() {
  for (int i = 0; i < BUFFER_SIZE; i++) {
    while (!sensor.available())
      sensor.check();

    redBuffer[i] = sensor.getRed();
    irBuffer[i]  = sensor.getIR();
    sensor.nextSample();
  }

  maxim_heart_rate_and_oxygen_saturation(
    irBuffer, BUFFER_SIZE,
    redBuffer,
    &spo2, &spo2Valid,
    &bpm, &bpmValid
  );

  Serial.print("BPM: ");
  Serial.print(bpmValid ? bpm : -1);
  Serial.print(" | SpO2: ");
  Serial.println(spo2Valid ? spo2 : -1);

  /* ===== OLED UPDATE (SLOW + PARTIAL) ===== */
  if (millis() - lastOLED > 1200) {
    lastOLED = millis();

    // Clear only data area (not full screen)
    display.fillRect(0, 14, 128, 50, SSD1306_BLACK);

    display.setTextSize(2);
    display.setCursor(0, 18);
    display.print("HR:");
    display.println(bpmValid ? String(bpm) : "--");

    display.setCursor(0, 42);
    display.print("O2:");
    display.println(spo2Valid ? String(spo2) : "--");

    display.display();
  }
}
