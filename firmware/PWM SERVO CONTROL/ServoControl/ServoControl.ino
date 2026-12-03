#include <Wire.h>
#include <Adafruit_PWMServoDriver.h>

Adafruit_PWMServoDriver pwm = Adafruit_PWMServoDriver(0x40);

/* ===== USER VARIABLES ===== */
int servoChannel1 = 0;        // PCA9685 channel (0–15)
int servoChannel2 = 1;
int minPulse = 102;          // 0°
int maxPulse = 512;          // 180°
int startAngle = 20;          // initial angle
int targetAngle = 160;       // target angle
int stepAngle = 1;           // angle step (smaller = smoother)
int speedDelay = 5;         // ms delay between steps (higher = slower)
/* ========================== */

void setup() {
  Wire.begin(21, 22);        // ESP32 SDA, SCL
  pwm.begin();
  pwm.setPWMFreq(50);        // Servo frequency
  delay(10);

  setServoAngle(servoChannel1, startAngle);
  setServoAngle(servoChannel2, startAngle);
}

void setServoAngle(uint8_t channel, int angle) {
  angle = constrain(angle, 0, 180);
  int pulse = map(angle, 0, 180, minPulse, maxPulse);
  pwm.setPWM(channel, 0, pulse);
}

void moveServo(int fromAngle, int toAngle, int step, int delayMs) {
  if (fromAngle < toAngle) {
    for (int a = fromAngle; a <= toAngle; a += step) {
      setServoAngle(servoChannel1, a);
      setServoAngle(servoChannel2, a);
      delay(delayMs);
    }
  } else {
    for (int a = fromAngle; a >= toAngle; a -= step) {
      setServoAngle(servoChannel1, a);
      setServoAngle(servoChannel2, a);
      delay(delayMs);
    }
  }
}

void loop() {
  moveServo(startAngle, targetAngle, stepAngle, speedDelay);
  delay(500);
  moveServo(targetAngle, startAngle, stepAngle, speedDelay);
  delay(500);
}
