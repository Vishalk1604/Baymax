#include <Wire.h>
#include <Adafruit_SSD1306.h>
#include <Adafruit_MLX90614.h>

#define SCREEN_WIDTH 128
#define SCREEN_HEIGHT 64

Adafruit_SSD1306 display(SCREEN_WIDTH, SCREEN_HEIGHT, &Wire, -1);
Adafruit_MLX90614 mlx = Adafruit_MLX90614();

void setup() {
  Serial.begin(115200);

  Wire.begin(21, 22);  // SDA = 21, SCL = 22

  // OLED init
  if(!display.begin(SSD1306_SWITCHCAPVCC, 0x3C)) {
    Serial.println(F("OLED not found"));
    while(1);
  }
  display.clearDisplay();
  display.setTextSize(2);
  display.setTextColor(SSD1306_WHITE);

  // MLX90614 init
  if (!mlx.begin()) {
    Serial.println("MLX90614 not found!");
    while (1);
  }
}

void loop() {
  float ambient = mlx.readAmbientTempC();
  float object = mlx.readObjectTempC();

  display.clearDisplay();
  display.setCursor(0, 0);
  display.setTextSize(1);
  display.println("MLX90614 Temp:");

  display.setTextSize(2);
  display.setCursor(0, 18);
  display.print("Obj: ");
  display.print(object, 1);
  display.println("C");

  display.setTextSize(1);
  display.setCursor(0, 50);
  display.print("Amb: ");
  display.print(ambient, 1);
  display.println("C");

  display.display();

  delay(300);
}
