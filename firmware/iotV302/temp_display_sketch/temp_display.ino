#include <Wire.h>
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

// Use separate TwoWire instances to match existing wiring
TwoWire Wire_OLED = TwoWire(0);
TwoWire Wire_SENS = TwoWire(1);

Adafruit_SSD1306 display(SCREEN_WIDTH, SCREEN_HEIGHT, &Wire_OLED, OLED_RESET);
Adafruit_MLX90614 mlx = Adafruit_MLX90614();
// Scan an I2C bus and print detected addresses
void scanBus(TwoWire &wire, const char* name) {
  Serial.print("Scanning ");
  Serial.print(name);
  Serial.println(" ...");
  bool found = false;
  for (uint8_t addr = 1; addr < 127; addr++) {
    wire.beginTransmission(addr);
    if (wire.endTransmission() == 0) {
      Serial.print("  Found 0x");
      if (addr < 16) Serial.print('0');
      Serial.println(addr, HEX);
      found = true;
      delay(10);
    }
  }
  if (!found) Serial.println("  No I2C devices found on this bus.");
}

void setup() {
  Serial.begin(115200);

  // Initialize I2C buses (match existing wiring)
  Wire_OLED.begin(OLED_SDA, OLED_SCL, 100000);
  Wire_SENS.begin(SENSOR_SDA, SENSOR_SCL, 100000);
  delay(50);

  // Scan I2C buses to help diagnose MLX presence/address
  scanBus(Wire_OLED, "Wire_OLED (21/22)");
  scanBus(Wire_SENS, "Wire_SENS (25/26)");
  delay(100);

  // Init OLED
  if (!display.begin(SSD1306_SWITCHCAPVCC, 0x3C)) {
    Serial.println("OLED Init Failed!");
    while (1) delay(1000);
  }
  display.clearDisplay();
  display.setTextColor(SSD1306_WHITE);

  // Init MLX90614 on sensor bus
  bool ok = mlx.begin(0x5A, &Wire_SENS);
  if (!ok) {
    Serial.println("MLX90614 Init Failed!");
    display.setTextSize(1);
    display.setCursor(0, 10);
    display.println("MLX sensor error");
    display.display();
    while (1) delay(1000);
  }

  display.setTextSize(1);
  display.setCursor(0, 0);
  display.println("Temp Display Ready");
  display.display();
  delay(500);
}

void loop() {
  float objTemp = mlx.readObjectTempC();
  float ambTemp = mlx.readAmbientTempC();

  // Print to Serial for debugging
  Serial.print("Object C: "); Serial.print(objTemp, 2);
  Serial.print("  | Ambient C: "); Serial.println(ambTemp, 2);

  // Update OLED
  display.clearDisplay();
  display.setTextSize(2);
  display.setCursor(0, 0);
  display.print("Obj:");
  display.setCursor(64, 0);
  display.print(objTemp, 1);
  display.print("C");

  display.setTextSize(1);
  display.setCursor(0, 40);
  display.print("Ambient: ");
  display.print(ambTemp, 1);
  display.print(" C");

  display.display();

  delay(500);
}
