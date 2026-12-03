#include <Wire.h>
#include <Adafruit_GFX.h>
#include <Adafruit_SSD1306.h>

#define SCREEN_WIDTH 128
#define SCREEN_HEIGHT 64
#define OLED_RESET -1
#define SCREEN_ADDRESS 0x3C

// SDA = GPIO 23, SCL = GPIO 22
#define SDA_PIN 21
#define SCL_PIN 22

Adafruit_SSD1306 display(SCREEN_WIDTH, SCREEN_HEIGHT, &Wire, OLED_RESET);

void setup() {
  Serial.begin(115200);
  
  // Initialize I2C with custom pins
  Wire.begin(SDA_PIN, SCL_PIN);
  
  // Initialize display
  if(!display.begin(SSD1306_SWITCHCAPVCC, SCREEN_ADDRESS)) {
    Serial.println(F("SSD1306 allocation failed"));
    for(;;);
  }
  
  // Run startup animation
  startupAnimation();
  
  endAnimation();
}

void loop() {
  // Your main code here
}

void startupAnimation() {
  
  // Animation 3: Progress bar loading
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
  for(int i = 0; i <= 96; i += 1) {
    display.fillRect(16, 37, i, 6, SSD1306_WHITE);
    display.display();
    delay(20);
  }
  
  delay(300);
  
  // Animation 4: Checkmark appear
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

void endAnimation(){

const char* frames[] = {"B", "Ba", "Bay", "Baym", "Bayma", "Baymax"};

for (int i = 0; i < 6; i++) {
  display.clearDisplay();
  display.setCursor(0, 0);
  display.setTextSize(2);
  display.print(frames[i]);
  display.display();
  delay(100);
}

}