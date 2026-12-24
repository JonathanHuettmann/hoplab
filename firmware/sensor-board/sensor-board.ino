// SPDX-License-Identifier: GPL-3.0-or-later
//
// HopLab sensor board. Reads the sensors of the part library and sends their values to the rocket.
//
// Plug the sensors in, power it, done: known sensors are found by themselves. HopLab also sends the list of the sensors in the
// payload bay, which settles the cases that look alike (for example ADXL343 and ADXL375).
//
//   to the rocket and over USB, 115200 baud:   sht4x.temp=21.35      <driver>.<value>=<number>
//                                              # sht4x at 0x44       lines with # are for people
//   from the rocket or typed over USB:         sensors=sht4x,adxl375
//                                              adxl375.interval=0.1
//                                              ?                     lists what was found
//
// Wiring and supported sensors: docs/sensor-board.md. Drivers: sensors.h

#include "pins.h"
#include "sensors.h"

static std::vector<Sensor *> active;
static std::vector<String> wanted;  // drivers in the payload bay, empty: take what is there
static uint32_t lastScan = 0;

static void say(const String &line) {
  ROCKET.println(line);
  if (Serial) Serial.println(line);
}

void Sensor::send(const char *key, float v, int digits) {
  if (!isfinite(v) || fabsf(v) > 1e7f) return;
  String line = driver->id;
  if (number > 1) line += "_" + String(number);
  String value(v, digits);
  value.trim();
  say(line + "." + key + "=" + value);
}

static bool want(const Driver &d) {
  if (wanted.empty()) return !d.askFirst;
  for (auto &w : wanted) {
    if (w == d.id) return true;
  }
  return false;
}

static bool taken(uint8_t address) {
  for (auto s : active) {
    if (address && (s->address == address || s->second == address)) return true;
  }
  return false;
}

static String name(const Sensor *s) {
  String n = s->driver->id;
  if (s->number > 1) n += "_" + String(s->number);
  return s->address ? n + " at 0x" + String(s->address, HEX) : n + " on its own pins";
}

static void setBusSpeed() {
  bool slow = false;
  for (auto s : active) slow |= s->driver->slowBus;
  BUS.setClock(slow ? 100000 : 400000);
}

static void release(Sensor *s) {
  delete s;
  BUS.begin();  // some libraries switch the whole bus off when they go. Does nothing if it is still on.
}

static bool start(const Driver &d, uint8_t address) {
  rp2040.wdt_reset();
  Sensor *s = d.make();
  s->driver = &d;
  s->address = address;
  s->interval = d.interval;
  if (!s->begin()) {
    release(s);
    return false;
  }
  // Two sensors of one kind: the lower number is free or the next one. A sensor that comes back gets its old number.
  for (bool used = true; used; ) {
    used = false;
    for (auto o : active) {
      if (o->driver == &d && o->number == s->number) {
        s->number++;
        used = true;
      }
    }
  }
  settings.apply(s);
  active.push_back(s);
  setBusSpeed();
  say("# " + name(s));
  return true;
}

// Looks for sensors that are not running yet. Fast if there are none: only an answer on the bus is examined.
static void scan() {
  BUS.setClock(100000);
  for (const Driver *d = drivers; d->id; d++) {
    if (!want(*d)) continue;
    if (!d->addresses[0]) {
      bool running = false;
      for (auto s : active) running |= s->driver == d;
      if (!running) start(*d, 0);
      continue;
    }
    for (uint8_t a : d->addresses) {
      if (a && !taken(a) && answers(a)) start(*d, a);
    }
  }
  setBusSpeed();
  lastScan = millis();
}

static void stopAll() {
  for (auto s : active) release(s);
  active.clear();
}

static void list() {
  say("# HopLab sensor board " VERSION ", " BOARD);
  for (auto s : active) say("# " + name(s));
  for (auto &w : wanted) {
    bool there = false;
    for (auto s : active) there |= w == s->driver->id;
    if (!there) say("# " + w + " is missing");
  }
  if (active.empty()) say("# no sensor found");
}

static void command(String line) {
  line.trim();
  if (line == "?") return list();
  int at = line.indexOf('=');
  if (at < 1) return;
  String key = line.substring(0, at), value = line.substring(at + 1);
  key.trim();
  value.trim();
  if (key != "sensors") {
    if (settings.keep(key, value)) {
      for (auto s : active) settings.apply(s);
    }
    return;
  }
  std::vector<String> now;
  while (value.length() && now.size() < 16) {
    int comma = value.indexOf(',');
    String one = comma < 0 ? value : value.substring(0, comma);
    one.trim();
    if (one.length()) now.push_back(one);
    value = comma < 0 ? "" : value.substring(comma + 1);
  }
  if (now == wanted) return;  // the rocket repeats its list
  wanted = now;
  stopAll();
  scan();
}

struct Lines {
  String line;
  void read(Stream &from) {
    for (int n = 0; n < 200 && from.available(); n++) {
      char c = from.read();
      if (c == '\n') {
        command(line);
        line = "";
      } else if (c >= ' ' && line.length() < 240) {
        line += c;
      }
    }
  }
} rocketLines, usbLines;

void setup() {
  Serial.begin(115200);
  ROCKET.setTX(ROCKET_TX);
  ROCKET.setRX(ROCKET_RX);
  ROCKET.setFIFOSize(512);
  ROCKET.begin(115200);
  BUS.setSDA(BUS_SDA);
  BUS.setSCL(BUS_SCL);
  BUS.setTimeout(200);
  BUS.begin();
  rp2040.wdt_begin(8300);  // starts over if a sensor blocks everything
  delay(100);
  scan();
  list();
}

void loop() {
  rp2040.wdt_reset();
  rocketLines.read(ROCKET);
  usbLines.read(Serial);
  uint32_t now = millis();
  for (size_t i = 0; i < active.size(); i++) {
    Sensor *s = active[i];
    s->poll();
    if (millis() - s->last < s->interval) continue;
    s->last = millis();
    int r = s->read();
    if (r > 0) s->lastGood = millis();
    if (r >= 0) s->failures = 0;
    else s->failures++;
    // Gone for good, or alive but silent: let the scan find it again
    if (s->failures >= 5 || millis() - s->lastGood > s->interval + s->driver->patience) {
      say("# lost " + name(s));
      active.erase(active.begin() + i);
      release(s);
      break;
    }
  }
  if (now - lastScan > 3000) scan();
}
