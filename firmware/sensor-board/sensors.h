// SPDX-License-Identifier: GPL-3.0-or-later
// One class per sensor. begin() has to make sure that it talks to the right chip, because many share an address.
#pragma once
#include <functional>
#include <vector>

#include "pins.h"

struct Driver;

class Sensor {
 public:
  const Driver *driver = nullptr;
  uint8_t address = 0, second = 0;  // second: some boards carry two chips
  uint8_t number = 1;               // counts sensors of the same kind
  uint32_t interval = 200, last = 0, lastGood = millis();
  int failures = 0;

  virtual ~Sensor() {}
  virtual bool begin() = 0;
  virtual void poll() {}                               // as often as possible
  virtual int read() = 0;                              // every interval: 1 sent values, 0 nothing new, -1 no answer
  virtual void set(const String &key, float value) {}  // a setting from HopLab

 protected:
  void send(const char *key, float value, int digits = 2);
};

struct Driver {
  const char *id;
  uint8_t addresses[4];  // empty: not on the I2C bus
  std::function<Sensor *()> make;
  uint32_t interval;  // ms
  uint32_t patience;  // ms without a value until it counts as lost
  bool askFirst;      // cannot be recognised, only used if HopLab names it
  bool slowBus;       // cannot do more than 100 kHz
};

extern const Driver drivers[];  // ends with an empty entry

bool answers(uint8_t address);

// Settings arrive again and again, and before the sensor does. So keep them.
class Settings {
 public:
  bool keep(const String &key, const String &value);  // true if something changed
  void apply(Sensor *s);

 private:
  std::vector<std::pair<String, float>> list;
};
extern Settings settings;
