// SPDX-License-Identifier: GPL-3.0-or-later
//
// Wind sensor for HopLab. ESP32 with a cup anemometer (one switch closure per second = 2.4 km/h) and, if you have one,
// a wind vane with resistors, as in the SparkFun Weather Meter Kit SEN-15901.
//
//   Anemometer: one wire to GND, the other to GPIO 27
//   Wind vane:  one wire to GND, the other to GPIO 34, and a 10 kOhm resistor from GPIO 34 to 3.3 V
//
// Without Wi-Fi it works over USB. For Wi-Fi fill in name and password; the address appears on the serial monitor.

#include <WebServer.h>
#include <WiFi.h>

const char *WIFI_NAME = "";
const char *WIFI_PASSWORD = "";

const int SPEED_PIN = 27;
const int VANE_PIN = 34;                // -1 without a wind vane
const float MPS_PER_PULSE = 2.4 / 3.6;  // m/s for one pulse per second, see the data sheet of your sensor
const float NORTH = 0;                  // degrees to add if the vane does not point north

const int SECONDS = 3;  // gusts are commonly measured over 3 seconds

// Resistance of the vane in ohms, clockwise in steps of 22.5 degrees from north
const float VANE[16] = { 33000, 6570, 8200, 891, 1000, 688, 2200, 1410, 3900, 3140, 16000, 14120, 120000, 42120, 64900, 21880 };

volatile uint32_t pulses = 0;
volatile uint32_t lastPulse = 0;

void IRAM_ATTR onPulse() {
  uint32_t now = micros();
  if (now - lastPulse > 5000) {  // the switch bounces
    pulses = pulses + 1;
    lastPulse = now;
  }
}

WebServer server(80);
String line = "wind=0.00\n";
uint32_t counts[SECONDS + 1];
int filled = 0;
uint32_t next = 0;

// Direction in degrees, or -1 if no vane is connected
float direction() {
  if (VANE_PIN < 0) return -1;
  float mv = analogReadMilliVolts(VANE_PIN);
  if (mv > 3200) return -1;
  int best = 0;
  float least = 1e9;
  for (int i = 0; i < 16; i++) {
    float want = 3300.0 * VANE[i] / (VANE[i] + 10000.0);
    if (fabsf(want - mv) < least) {
      least = fabsf(want - mv);
      best = i;
    }
  }
  return fmodf(best * 22.5 + NORTH + 360, 360);
}

void measure() {
  for (int i = SECONDS; i > 0; i--) counts[i] = counts[i - 1];
  counts[0] = pulses;
  if (filled < SECONDS) filled++;
  float speed = (counts[0] - counts[filled]) * MPS_PER_PULSE / filled;
  line = "wind=" + String(speed, 2);
  float dir = direction();
  if (dir >= 0) line += " dir=" + String(dir, 0);
  line += "\n";
  Serial.print(line);
}

void setup() {
  Serial.begin(115200);
  pinMode(SPEED_PIN, INPUT_PULLUP);
  attachInterrupt(digitalPinToInterrupt(SPEED_PIN), onPulse, FALLING);
  if (strlen(WIFI_NAME) > 0) {
    WiFi.mode(WIFI_STA);
    WiFi.begin(WIFI_NAME, WIFI_PASSWORD);
    server.on("/wind", []() { server.send(200, "text/plain", line); });
    server.begin();
  }
  next = millis() + 1000;
}

void loop() {
  static bool told = false;
  if (strlen(WIFI_NAME) > 0) {
    server.handleClient();
    if (!told && WiFi.status() == WL_CONNECTED) {
      told = true;
      Serial.println("Address for HopLab: " + WiFi.localIP().toString());
    }
  }
  if ((int32_t)(millis() - next) >= 0) {
    next += 1000;
    measure();
  }
  delay(2);
}
