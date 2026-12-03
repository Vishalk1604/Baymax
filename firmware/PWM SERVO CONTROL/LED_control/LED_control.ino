#include <Wire.h>
#include <Adafruit_PWMServoDriver.h>

Adafruit_PWMServoDriver pwm = Adafruit_PWMServoDriver(0x40);


void setup() {
  Wire.begin(21, 22);   // SDA, SCL for ESP32
  pwm.begin();
  pwm.setPWMFreq(1000); // 1 kHz good for LEDs
}

void loop() {
  // Fade IN
  for (int i = 0; i <= 4095; i += 10) {
    pwm.setPWM(1, 0, 2000); // LED on channel 1
    pwm.setPWM(2, 0, 1000); // LED on channel 2

    delay(5);
  }

  // Fade OUT
  for (int i = 4095; i >= 0; i -= 10) {
    pwm.setPWM(1, 0, 2000); // LED on channel 1
    pwm.setPWM(2, 0, 1000); // LED on channel 2

    delay(5);
  }
}
