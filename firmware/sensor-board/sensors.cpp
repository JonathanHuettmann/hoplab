// SPDX-License-Identifier: GPL-3.0-or-later
#include "sensors.h"

#include <Adafruit_ADXL343.h>
#include <Adafruit_ADXL375.h>
#include <Adafruit_AHTX0.h>
#include <Adafruit_AMG88xx.h>
#include <Adafruit_AS7341.h>
#include <Adafruit_BME280.h>
#include <Adafruit_BME680.h>
#include <Adafruit_BMP3XX.h>
#include <Adafruit_BMP5xx.h>
#include <Adafruit_BNO055.h>
#include <Adafruit_BNO08x.h>
#include <Adafruit_DPS310.h>
#include <Adafruit_H3LIS331.h>
#include <Adafruit_ICM20948.h>
#include <Adafruit_INA260.h>
#include <Adafruit_LIS3DH.h>
#include <Adafruit_LIS3MDL.h>
#include <Adafruit_LSM6DSOX.h>
#include <Adafruit_LTR390.h>
#include <Adafruit_MAX31855.h>
#include <Adafruit_MAX31865.h>
#include <Adafruit_MCP9808.h>
#include <Adafruit_MLX90393.h>
#include <Adafruit_MLX90640.h>
#include <Adafruit_MMC56x3.h>
#include <Adafruit_MPU6050.h>
#include <Adafruit_MS8607.h>
#include <Adafruit_NAU7802.h>
#include <Adafruit_TMP117.h>
#include <Adafruit_TSL2591.h>
#include <Adafruit_VEML7700.h>
#include <Adafruit_VL53L0X.h>
#include <BH1750.h>
#include <I2S.h>
#include <NOxGasIndexAlgorithm.h>
#include <VOCGasIndexAlgorithm.h>
#include <vl53l4cx_class.h>

static const float G = 9.80665f, DEG = 57.29578f;

static float length(float x, float y, float z) { return sqrtf(x * x + y * y + z * z); }

// ---- the bus ----

bool answers(uint8_t a) {
  BUS.beginTransmission(a);
  return BUS.endTransmission() == 0;
}

static bool get(uint8_t a, uint8_t reg, uint8_t *to, uint8_t n) {
  BUS.beginTransmission(a);
  BUS.write(reg);
  if (BUS.endTransmission(false) != 0) return false;
  if (BUS.requestFrom(a, n) != n) return false;
  for (uint8_t i = 0; i < n; i++) to[i] = BUS.read();
  return true;
}

static int get8(uint8_t a, uint8_t reg) {
  uint8_t b;
  return get(a, reg, &b, 1) ? b : -1;
}

static int32_t get16(uint8_t a, uint8_t reg) {  // high byte first
  uint8_t b[2];
  return get(a, reg, b, 2) ? b[0] << 8 | b[1] : -1;
}

static bool put(uint8_t a, uint8_t reg, uint8_t v) {
  BUS.beginTransmission(a);
  BUS.write(reg);
  BUS.write(v);
  return BUS.endTransmission() == 0;
}

// Sensirion: 16 bit commands, every word followed by a checksum
static uint8_t crc(uint8_t a, uint8_t b) {
  uint8_t c = 0xFF;
  for (uint8_t x : {a, b}) {
    c ^= x;
    for (int i = 0; i < 8; i++) c = c & 0x80 ? c << 1 ^ 0x31 : c << 1;
  }
  return c;
}

static bool order(uint8_t a, uint16_t cmd, std::initializer_list<uint16_t> words = {}) {
  BUS.beginTransmission(a);
  BUS.write(cmd >> 8);
  BUS.write(cmd & 0xFF);
  for (uint16_t w : words) {
    BUS.write(w >> 8);
    BUS.write(w & 0xFF);
    BUS.write(crc(w >> 8, w & 0xFF));
  }
  return BUS.endTransmission() == 0;
}

static bool words(uint8_t a, uint16_t *to, uint8_t n) {
  if (BUS.requestFrom(a, (size_t)(n * 3)) != n * 3) return false;
  bool ok = true;
  for (uint8_t i = 0; i < n; i++) {
    uint8_t h = BUS.read(), l = BUS.read();
    ok &= BUS.read() == crc(h, l);
    to[i] = h << 8 | l;
  }
  return ok;
}

// ---- air ----

class Sht4x : public Sensor {  // SHT40, SHT41, SHT45
  bool measure(float *t, float *h) {
    BUS.beginTransmission(address);
    BUS.write(0xFD);
    if (BUS.endTransmission() != 0) return false;
    delay(10);
    uint16_t w[2];
    if (!words(address, w, 2)) return false;
    *t = -45 + 175 * w[0] / 65535.0f;
    *h = constrain(-6 + 125 * w[1] / 65535.0f, 0.0f, 100.0f);
    return true;
  }
  float t, h;

 public:
  bool begin() override { return measure(&t, &h); }
  int read() override {
    if (!measure(&t, &h)) return -1;
    send("temp", t);
    send("humidity", h);
    return 1;
  }
};

class Aht20 : public Sensor {
  Adafruit_AHTX0 x;

 public:
  bool begin() override { return x.begin(&BUS, 0, address); }
  int read() override {
    sensors_event_t h, t;
    if (!answers(address) || !x.getEvent(&h, &t)) return -1;
    send("temp", t.temperature);
    send("humidity", h.relative_humidity);
    return 1;
  }
};

class Bme280 : public Sensor {
  Adafruit_BME280 x;

 public:
  bool begin() override { return get8(address, 0xD0) == 0x60 && x.begin(address, &BUS); }
  int read() override {
    if (!answers(address)) return -1;
    send("temp", x.readTemperature());
    send("humidity", x.readHumidity());
    send("pressure", x.readPressure() / 100, 3);
    return 1;
  }
};

class Bme680 : public Sensor {  // BME680, BME688
  Adafruit_BME680 x{&BUS};
  bool running = false;

 public:
  bool begin() override {
    if (get8(address, 0xD0) != 0x61 || !x.begin(address)) return false;
    x.setTemperatureOversampling(BME680_OS_4X);
    x.setHumidityOversampling(BME680_OS_2X);
    x.setPressureOversampling(BME680_OS_4X);
    x.setIIRFilterSize(BME680_FILTER_SIZE_0);
    x.setGasHeater(320, 150);
    return true;
  }
  int read() override {  // heats for 150 ms, meanwhile the others go on
    if (!running) {
      running = x.beginReading() != 0;
      return running ? 0 : -1;
    }
    if (x.remainingReadingMillis() > 0) return 0;
    running = false;
    if (!x.endReading()) return -1;
    send("temp", x.temperature);
    send("humidity", x.humidity);
    send("pressure", x.pressure / 100.0f, 3);
    send("gas", x.gas_resistance / 1000.0f);
    return 1;
  }
};

class Bmp3xx : public Sensor {  // BMP388, BMP390
  Adafruit_BMP3XX x;

 public:
  bool begin() override {
    int id = get8(address, 0x00);
    if ((id != 0x50 && id != 0x60) || !x.begin_I2C(address, &BUS)) return false;
    x.setTemperatureOversampling(BMP3_OVERSAMPLING_2X);
    x.setPressureOversampling(BMP3_OVERSAMPLING_8X);
    x.setIIRFilterCoeff(BMP3_IIR_FILTER_DISABLE);
    x.setOutputDataRate(BMP3_ODR_50_HZ);
    return true;
  }
  int read() override {
    if (!x.performReading()) return -1;
    send("pressure", x.pressure / 100, 3);
    send("temp", x.temperature);
    return 1;
  }
};

class Bmp5xx : public Sensor {  // BMP580, BMP581
  Adafruit_BMP5xx x;

 public:
  bool begin() override {
    int id = get8(address, 0x01);
    return (id == 0x50 || id == 0x51) && x.begin(address, &BUS);
  }
  int read() override {
    if (!x.performReading()) return -1;
    send("pressure", x.pressure, 3);
    send("temp", x.temperature);
    return 1;
  }
};

class Dps310 : public Sensor {
  Adafruit_DPS310 x;

 public:
  bool begin() override {
    if ((get8(address, 0x0D) & 0x0F) != 0 || (get8(address, 0x0D) >> 4) != 1 || !x.begin_I2C(address, &BUS)) return false;
    x.configurePressure(DPS310_32HZ, DPS310_16SAMPLES);
    x.configureTemperature(DPS310_32HZ, DPS310_2SAMPLES);
    return true;
  }
  int read() override {
    if (!answers(address)) return -1;
    if (!x.temperatureAvailable() || !x.pressureAvailable()) return 0;
    sensors_event_t t, p;
    if (!x.getEvents(&t, &p)) return -1;
    send("pressure", p.pressure, 3);
    send("temp", t.temperature);
    return 1;
  }
};

class Ms8607 : public Sensor {
  Adafruit_MS8607 x;

 public:
  bool begin() override {
    second = 0x76;
    return answers(second) && get16(address, 0xFE) != 0x5449 && x.begin(&BUS);
  }
  int read() override {
    sensors_event_t p, t, h;
    if (!answers(second) || !x.getEvent(&p, &t, &h)) return -1;
    send("pressure", p.pressure, 3);
    send("humidity", h.relative_humidity);
    send("temp", t.temperature);
    return 1;
  }
};

class Tmp117 : public Sensor {
  Adafruit_TMP117 x;

 public:
  bool begin() override {
    if ((get16(address, 0x0F) & 0x0FFF) != 0x0117 || !x.begin(address, &BUS)) return false;
    return x.setAveragedSampleCount(TMP117_AVERAGE_8X);
  }
  int read() override {
    if (!answers(address)) return -1;
    sensors_event_t t;
    x.getEvent(&t);
    send("temp", t.temperature, 3);
    return 1;
  }
};

class Mcp9808 : public Sensor {
  Adafruit_MCP9808 x;

 public:
  bool begin() override { return get16(address, 0x06) == 0x0054 && x.begin(address, &BUS); }
  int read() override {
    if (!answers(address)) return -1;
    send("temp", x.readTempC());
    return 1;
  }
};

class Scd4x : public Sensor {  // SCD40, SCD41. A new value every 5 s
 public:
  bool begin() override {
    order(address, 0x3F86);  // stop, in case it is still measuring
    delay(500);
    uint16_t serial[3];
    if (!order(address, 0x3682)) return false;
    delay(1);
    return words(address, serial, 3) && order(address, 0x21B1);
  }
  int read() override {
    uint16_t w[3];
    if (!order(address, 0xE4B8)) return -1;
    delay(1);
    if (!words(address, w, 1)) return -1;
    if (!(w[0] & 0x07FF)) return 0;
    if (!order(address, 0xEC05)) return -1;
    delay(1);
    if (!words(address, w, 3)) return -1;
    send("co2", w[0], 0);
    send("temp", -45 + 175 * w[1] / 65535.0f);
    send("humidity", 100 * w[2] / 65535.0f);
    return 1;
  }
};

class Scd30 : public Sensor {  // a new value every 2 s
  static float number(const uint16_t *w) {
    uint32_t v = (uint32_t)w[0] << 16 | w[1];
    float f;
    memcpy(&f, &v, 4);
    return f;
  }

 public:
  bool begin() override {
    uint16_t version;
    if (!order(address, 0xD100)) return false;
    delay(4);
    return words(address, &version, 1) && order(address, 0x4600, {2}) && (delay(4), order(address, 0x0010, {0}));
  }
  int read() override {
    uint16_t w[6];
    if (!order(address, 0x0202)) return -1;
    delay(4);
    if (!words(address, w, 1)) return -1;
    if (w[0] != 1) return 0;
    if (!order(address, 0x0300)) return -1;
    delay(4);
    if (!words(address, w, 6)) return -1;
    float co2 = number(w);
    if (co2 > 0) send("co2", co2, 0);  // 0 until it has warmed up
    send("temp", number(w + 2));
    send("humidity", number(w + 4));
    return 1;
  }
};

class Ens160 : public Sensor {
 public:
  bool begin() override {
    uint8_t id[2];
    return get(address, 0x00, id, 2) && id[0] == 0x60 && id[1] == 0x01 && put(address, 0x10, 0x02);
  }
  int read() override {
    int state = get8(address, 0x20);
    if (state < 0) return -1;
    if (!(state & 0x02) || (state >> 2 & 3) == 3) return 0;  // nothing new, or not valid
    uint8_t b[4];
    if (!get(address, 0x22, b, 4)) return -1;
    send("tvoc", b[0] | b[1] << 8, 0);
    send("eco2", b[2] | b[3] << 8, 0);
    return 1;
  }
};

class Sgp4x : public Sensor {  // the index needs one measurement a second, whatever the interval
  const bool nitrogen;
  VOCGasIndexAlgorithm voc;
  NOxGasIndexAlgorithm nox;
  uint32_t next = 0, started = 0;
  int32_t vocIndex = 0, noxIndex = 0;
  bool asked = false, good = true;

  // 50 % humidity and 25 degrees, as the data sheet suggests without a second sensor
  bool ask(uint16_t cmd) { return order(address, cmd, {0x8000, 0x6666}); }

 public:
  Sgp4x(bool nitrogen) : nitrogen(nitrogen) {}
  bool begin() override {
    uint16_t w;
    // Only the SGP41 knows conditioning. It must not take longer than 10 s.
    bool is41 = ask(0x2612) && (delay(50), words(address, &w, 1));
    started = millis();
    if (is41 != nitrogen) return false;
    return nitrogen || (ask(0x260F) && (delay(30), words(address, &w, 1)));
  }
  void poll() override {
    if (asked && millis() >= next - 940) {
      asked = false;
      uint16_t w[2] = {0, 0};
      bool warm = !nitrogen || millis() - started > 9000;
      good = words(address, w, nitrogen && warm ? 2 : 1);
      if (!good) return;
      vocIndex = voc.process(w[0]);
      if (nitrogen && warm) noxIndex = nox.process(w[1]);
    } else if (!asked && millis() >= next) {
      next = millis() + 1000;
      good = ask(!nitrogen ? 0x260F : millis() - started > 9000 ? 0x2619 : 0x2612);
      asked = good;
    }
  }
  int read() override {
    if (!good) return -1;
    if (!vocIndex) return 0;  // the first 45 s
    send("voc", vocIndex, 0);
    if (noxIndex) send("nox", noxIndex, 0);
    return 1;
  }
};

class Pmsa003i : public Sensor {
  bool frame(uint16_t *w) {
    if (BUS.requestFrom(address, (size_t)32) != 32) return false;
    uint16_t sum = 0;
    for (int i = 0; i < 16; i++) {
      uint8_t h = BUS.read(), l = BUS.read();
      w[i] = h << 8 | l;
      if (i < 15) sum += h + l;
    }
    return w[0] == 0x424D && sum == w[15];
  }
  uint16_t w[16];

 public:
  bool begin() override { return frame(w); }
  int read() override {
    if (!frame(w)) return -1;
    send("pm1", w[5], 0);
    send("pm25", w[6], 0);
    send("pm10", w[7], 0);
    return 1;
  }
};

// ---- motion ----

// Strong shocks are over in milliseconds. Keep the strongest since the last report.
class Shock : public Sensor {
 protected:
  float peak = -1;
  void see(float g) { peak = max(peak, g); }
  int report() {
    if (peak < 0) return -1;
    send("accel", peak);
    peak = -1;
    return 1;
  }
};

class Adxl343 : public Sensor {
  Adafruit_ADXL343 x{1, &BUS};

 public:
  bool begin() override {
    if (get8(address, 0x00) != 0xE5 || !x.begin(address)) return false;
    x.setRange(ADXL343_RANGE_16_G);
    return true;
  }
  int read() override {
    sensors_event_t e;
    if (!answers(address) || !x.getEvent(&e)) return -1;
    send("accel", length(e.acceleration.x, e.acceleration.y, e.acceleration.z) / G);
    return 1;
  }
};

class Adxl375 : public Shock {
  Adafruit_ADXL375 x{1, &BUS};

 public:
  bool begin() override {
    if (get8(address, 0x00) != 0xE5 || !x.begin(address)) return false;
    x.setDataRate(ADXL343_DATARATE_800_HZ);
    return true;
  }
  void poll() override {
    sensors_event_t e;
    if ((get8(address, 0x30) & 0x80) == 0x80 && x.getEvent(&e)) see(length(e.acceleration.x, e.acceleration.y, e.acceleration.z) / G);
  }
  int read() override { return answers(address) ? report() : -1; }
};

class H3lis331 : public Shock {
  Adafruit_H3LIS331 x;

 public:
  bool begin() override {
    if (get8(address, 0x0F) != 0x32 || !x.begin_I2C(address, &BUS)) return false;
    x.setRange(H3LIS331_RANGE_400_G);
    x.setDataRate(LIS331_DATARATE_400_HZ);
    return true;
  }
  void poll() override {
    int state = get8(address, 0x27);
    if (state < 0 || !(state & 0x08)) return;
    sensors_event_t e;
    if (x.getEvent(&e)) see(length(e.acceleration.x, e.acceleration.y, e.acceleration.z) / G);
  }
  int read() override { return answers(address) ? report() : -1; }
};

class Lis3dh : public Sensor {
  Adafruit_LIS3DH x{&BUS};

 public:
  bool begin() override {
    if (get8(address, 0x0F) != 0x33 || !x.begin(address)) return false;
    x.setRange(LIS3DH_RANGE_16_G);
    x.setDataRate(LIS3DH_DATARATE_100_HZ);
    return true;
  }
  int read() override {
    if (!answers(address)) return -1;
    x.read();
    send("accel", length(x.x_g, x.y_g, x.z_g));
    return 1;
  }
};

class Mpu6050 : public Sensor {
  Adafruit_MPU6050 x;

 public:
  bool begin() override {
    if (get8(address, 0x75) != 0x68 || !x.begin(address, &BUS)) return false;
    x.setAccelerometerRange(MPU6050_RANGE_16_G);
    x.setGyroRange(MPU6050_RANGE_2000_DEG);
    x.setFilterBandwidth(MPU6050_BAND_44_HZ);
    return true;
  }
  int read() override {
    sensors_event_t a, g, t;
    if (!answers(address) || !x.getEvent(&a, &g, &t)) return -1;
    send("accel", length(a.acceleration.x, a.acceleration.y, a.acceleration.z) / G);
    send("rate", length(g.gyro.x, g.gyro.y, g.gyro.z) * DEG, 1);
    return 1;
  }
};

class Icm20948 : public Sensor {
  Adafruit_ICM20948 x;

 public:
  bool begin() override { return put(address, 0x7F, 0) && get8(address, 0x00) == 0xEA && x.begin_I2C(address, &BUS); }
  int read() override {
    sensors_event_t a, g, t, m;
    if (!answers(address) || !x.getEvent(&a, &g, &t, &m)) return -1;
    send("accel", length(a.acceleration.x, a.acceleration.y, a.acceleration.z) / G);
    send("rate", length(g.gyro.x, g.gyro.y, g.gyro.z) * DEG, 1);
    send("field", length(m.magnetic.x, m.magnetic.y, m.magnetic.z), 1);
    return 1;
  }
};

class Lsm6dsox : public Sensor {  // together with a LIS3MDL on one board
  Adafruit_LSM6DSOX x;
  Adafruit_LIS3MDL m;

 public:
  bool begin() override {
    if (get8(address, 0x0F) != 0x6C || !x.begin_I2C(address, &BUS)) return false;
    x.setAccelRange(LSM6DS_ACCEL_RANGE_16_G);
    x.setGyroRange(LSM6DS_GYRO_RANGE_2000_DPS);
    if (get8(0x1C, 0x0F) == 0x3D && m.begin_I2C(0x1C, &BUS)) second = 0x1C;
    return true;
  }
  int read() override {
    sensors_event_t a, g, t;
    if (!answers(address) || !x.getEvent(&a, &g, &t)) return -1;
    send("accel", length(a.acceleration.x, a.acceleration.y, a.acceleration.z) / G);
    send("rate", length(g.gyro.x, g.gyro.y, g.gyro.z) * DEG, 1);
    if (second && m.getEvent(&t)) send("field", length(t.magnetic.x, t.magnetic.y, t.magnetic.z), 1);
    return 1;
  }
};

// Tilt is the angle between the board's upper side and the sky, so mount it flat.
class Bno055 : public Sensor {
  Adafruit_BNO055 *x = nullptr;

 public:
  ~Bno055() { delete x; }
  bool begin() override {
    if (get8(address, 0x00) != 0xA0) return false;
    x = new Adafruit_BNO055(1, address, &BUS);
    return x->begin();
  }
  int read() override {
    if (!answers(address)) return -1;
    imu::Quaternion q = x->getQuat();
    if (q.magnitude() < 0.5) return 0;  // still starting
    auto a = x->getVector(Adafruit_BNO055::VECTOR_ACCELEROMETER), g = x->getVector(Adafruit_BNO055::VECTOR_GYROSCOPE);
    send("tilt", acosf(constrain(1 - 2 * (q.x() * q.x() + q.y() * q.y()), -1.0, 1.0)) * DEG, 1);
    send("accel", a.magnitude() / G);
    send("rate", g.magnitude(), 1);
    return 1;
  }
};

class Bno085 : public Sensor {
  Adafruit_BNO08x x{-1};
  float tilt = -1, accel = -1, rate = -1;
  bool reports() {
    return x.enableReport(SH2_GAME_ROTATION_VECTOR, 20000) && x.enableReport(SH2_ACCELEROMETER, 20000) &&
           x.enableReport(SH2_GYROSCOPE_CALIBRATED, 20000);
  }

 public:
  bool begin() override { return x.begin_I2C(address, &BUS) && reports(); }
  void poll() override {
    if (x.wasReset()) reports();
    sh2_SensorValue_t v;
    for (int i = 0; i < 4 && x.getSensorEvent(&v); i++) {
      if (v.sensorId == SH2_GAME_ROTATION_VECTOR) {
        auto &q = v.un.gameRotationVector;
        tilt = acosf(constrain(1 - 2 * (q.i * q.i + q.j * q.j), -1.0f, 1.0f)) * DEG;
      } else if (v.sensorId == SH2_ACCELEROMETER) {
        accel = length(v.un.accelerometer.x, v.un.accelerometer.y, v.un.accelerometer.z) / G;
      } else if (v.sensorId == SH2_GYROSCOPE_CALIBRATED) {
        rate = length(v.un.gyroscope.x, v.un.gyroscope.y, v.un.gyroscope.z) * DEG;
      }
    }
  }
  int read() override {
    if (!answers(address)) return -1;
    if (tilt < 0 && accel < 0 && rate < 0) return 0;
    if (tilt >= 0) send("tilt", tilt, 1);
    if (accel >= 0) send("accel", accel);
    if (rate >= 0) send("rate", rate, 1);
    tilt = accel = rate = -1;
    return 1;
  }
};

class Lis3mdl : public Sensor {
  Adafruit_LIS3MDL x;

 public:
  bool begin() override { return get8(address, 0x0F) == 0x3D && x.begin_I2C(address, &BUS); }
  int read() override {
    sensors_event_t e;
    if (!answers(address) || !x.getEvent(&e)) return -1;
    send("field", length(e.magnetic.x, e.magnetic.y, e.magnetic.z), 1);
    return 1;
  }
};

class Mmc5603 : public Sensor {
  Adafruit_MMC5603 x;

 public:
  bool begin() override {
    if (get8(address, 0x39) != 0x10 || !x.begin(address, &BUS)) return false;
    x.setDataRate(100);
    x.setContinuousMode(true);
    return true;
  }
  int read() override {
    sensors_event_t e;
    if (!answers(address) || !x.getEvent(&e)) return -1;
    send("field", length(e.magnetic.x, e.magnetic.y, e.magnetic.z), 1);
    return 1;
  }
};

class Mlx90393 : public Sensor {
  Adafruit_MLX90393 x;

 public:
  bool begin() override { return x.begin_I2C(address, &BUS) && x.setGain(MLX90393_GAIN_1X) && x.setFilter(MLX90393_FILTER_3) && x.setOversampling(MLX90393_OSR_2); }
  int read() override {
    float a, b, c;
    if (!x.readData(&a, &b, &c)) return -1;
    send("field", length(a, b, c), 1);
    return 1;
  }
};

// ---- light ----

class Bh1750 : public Sensor {
  BH1750 x;

 public:
  // Shortest measuring time, so that it reaches 120000 lx in the sun
  bool begin() override { return x.begin(BH1750::CONTINUOUS_HIGH_RES_MODE, address, &BUS) && x.setMTreg(31); }
  int read() override {
    float lux = x.readLightLevel();
    if (lux < 0) return -1;
    send("lux", lux, 1);
    return 1;
  }
};

class Tsl2591 : public Sensor {
  Adafruit_TSL2591 x{1};

 public:
  bool begin() override {
    if (get8(address, 0xA0 | 0x12) != 0x50 || !x.begin(&BUS, address)) return false;
    x.setGain(TSL2591_GAIN_LOW);
    x.setTiming(TSL2591_INTEGRATIONTIME_100MS);
    return true;
  }
  int read() override {
    if (!answers(address)) return -1;
    uint32_t both = x.getFullLuminosity();
    float lux = x.calculateLux(both & 0xFFFF, both >> 16);
    if (lux < 0) return 0;  // too bright
    send("lux", lux, 1);
    return 1;
  }
};

class Veml7700 : public Sensor {
  Adafruit_VEML7700 x;

 public:
  bool begin() override {
    if (!x.begin(&BUS)) return false;
    x.setGain(VEML7700_GAIN_1_8);
    x.setIntegrationTime(VEML7700_IT_25MS);
    return true;
  }
  int read() override {
    if (!answers(address)) return -1;
    // The library still counts with 0.0036 lx, Vishay has corrected that to 0.0042 (gain 2, 800 ms)
    float lux = x.readALS() * 0.0042f * (800 / 25) * (2 / 0.125f);
    send("lux", (((6.0135e-13f * lux - 9.3924e-9f) * lux + 8.1488e-5f) * lux + 1.0023f) * lux, 1);
    return 1;
  }
};

class Ltr390 : public Sensor {  // measures UV and brightness in turns
  Adafruit_LTR390 x;
  bool uv = true;
  void turn() {
    x.setMode(uv ? LTR390_MODE_UVS : LTR390_MODE_ALS);
    x.setGain(uv ? LTR390_GAIN_18 : LTR390_GAIN_1);
    x.setResolution(uv ? LTR390_RESOLUTION_18BIT : LTR390_RESOLUTION_16BIT);
    x.newDataAvailable();
  }

 public:
  bool begin() override {
    if ((get8(address, 0x06) & 0xF0) != 0xB0 || !x.begin(&BUS)) return false;
    turn();
    return true;
  }
  int read() override {
    if (!answers(address)) return -1;
    if (!x.newDataAvailable()) return 0;
    if (uv) send("uvi", x.readUVS() / 575.0f);  // 2300 per index at 400 ms, here 100 ms
    else send("lux", 0.6f * x.readALS() / 0.25f, 1);
    uv = !uv;
    turn();
    return 1;
  }
};

class As7341 : public Sensor {
  Adafruit_AS7341 x;

 public:
  bool begin() override {
    if ((get8(address, 0x92) >> 2) != 0x09 || !x.begin(address, &BUS)) return false;
    return x.setATIME(29) && x.setASTEP(599) && x.setGain(AS7341_GAIN_4X);
  }
  int read() override {
    if (!answers(address) || !x.readAllChannels()) return -1;
    send("blue", x.getChannel(AS7341_CHANNEL_480nm_F3), 0);
    send("green", x.getChannel(AS7341_CHANNEL_555nm_F5), 0);
    send("red", x.getChannel(AS7341_CHANNEL_630nm_F7), 0);
    send("nir", x.getChannel(AS7341_CHANNEL_NIR), 0);
    return 1;
  }
};

class Amg8833 : public Sensor {
  Adafruit_AMG88xx x;

 public:
  bool begin() override { return x.begin(address, &BUS); }
  int read() override {
    if (!answers(address)) return -1;
    float p[64], sum = 0, hot = -1000;
    x.readPixels(p);
    for (float v : p) {
      sum += v;
      hot = max(hot, v);
    }
    send("hot", hot, 1);
    send("mean", sum / 64, 1);
    return 1;
  }
};

class Mlx90640 : public Sensor {
  Adafruit_MLX90640 x;
  float p[768];

 public:
  bool begin() override {
    if (!x.begin(address, &BUS)) return false;
    x.setMode(MLX90640_CHESS);
    x.setResolution(MLX90640_ADC_18BIT);
    x.setRefreshRate(MLX90640_4_HZ);
    return true;
  }
  int read() override {
    if (!answers(address) || x.getFrame(p) != 0) return -1;
    float sum = 0, hot = -1000;
    int n = 0;
    for (float v : p) {
      if (!isfinite(v)) continue;
      sum += v;
      hot = max(hot, v);
      n++;
    }
    if (!n) return -1;
    send("hot", hot, 1);
    send("mean", sum / n, 1);
    return 1;
  }
};

// ---- distance and position ----

class Vl53l0x : public Sensor {
  Adafruit_VL53L0X x;

 public:
  bool begin() override {
    return get8(address, 0xC0) == 0xEE && x.begin(address, false, &BUS) && x.startRangeContinuous(50);
  }
  int read() override {
    if (!answers(address)) return -1;
    if (!x.isRangeComplete()) return 0;
    uint16_t mm = x.readRangeResult();
    if (x.readRangeStatus() == 4 || mm >= 8190) return 1;  // nothing within reach
    send("range", mm, 0);
    return 1;
  }
};

class Vl53l4cx : public Sensor {
  VL53L4CX x{&BUS, -1};

 public:
  bool begin() override {
    BUS.beginTransmission(address);
    BUS.write(0x01);
    BUS.write(0x0F);
    if (BUS.endTransmission(false) != 0 || BUS.requestFrom(address, (size_t)2) != 2) return false;
    if (BUS.read() != 0xEB) return false;
    BUS.read();
    x.begin();
    return x.InitSensor(address * 2) == VL53L4CX_ERROR_NONE && x.VL53L4CX_StartMeasurement() == VL53L4CX_ERROR_NONE;
  }
  int read() override {
    uint8_t ready = 0;
    if (!answers(address) || x.VL53L4CX_GetMeasurementDataReady(&ready) != VL53L4CX_ERROR_NONE) return -1;
    if (!ready) return 0;
    VL53L4CX_MultiRangingData_t d;
    bool ok = x.VL53L4CX_GetMultiRangingData(&d) == VL53L4CX_ERROR_NONE;
    x.VL53L4CX_ClearInterruptAndStartMeasurement();
    if (!ok) return -1;
    int nearest = 0;
    for (int i = 0; i < d.NumberOfObjectsFound; i++) {
      auto &o = d.RangeData[i];
      if (o.RangeStatus == VL53L4CX_RANGESTATUS_RANGE_VALID && (!nearest || o.RangeMilliMeter < nearest)) nearest = o.RangeMilliMeter;
    }
    if (nearest) send("range", nearest, 0);
    return 1;
  }
};

class Gps : public Sensor {
  String line;
  float speed = -1;
  int sats = -1;

  static String field(const String &s, int n) {
    int from = 0;
    while (n-- > 0) {
      from = s.indexOf(',', from) + 1;
      if (!from) return "";
    }
    int to = s.indexOf(',', from);
    return s.substring(from, to < 0 ? s.length() : to);
  }
  void sentence() {  // $GNGGA,time,lat,N,lon,E,fix,satellites... and $GNRMC,time,status,lat,N,lon,E,knots...
    int star = line.indexOf('*');
    if (line[0] != '$' || star < 0) return;
    uint8_t sum = 0;
    for (int i = 1; i < star; i++) sum ^= line[i];
    if (strtol(line.c_str() + star + 1, nullptr, 16) != sum) return;
    line.remove(star);
    String kind = line.substring(3, 6);
    if (kind == "GGA") sats = field(line, 7).toInt();
    if (kind == "RMC") speed = field(line, 2) == "A" ? field(line, 7).toFloat() * 0.514444f : -1;
  }

 protected:
  void take(char c) {
    if (c == '$') line = "";
    if (c == '\n' || c == '\r') {
      if (line.length()) sentence();
      line = "";
    } else if (line.length() < 100) {
      line += c;
    }
  }

 public:
  int read() override {
    if (sats < 0) return 0;
    send("sats", sats, 0);
    if (speed >= 0) send("speed", speed);
    sats = -1;
    return 1;
  }
};

class Pa1010d : public Gps {  // GPS on I2C. Sends line feeds while it has nothing to say
  int fill(char *to) {
    int n = BUS.requestFrom(address, (size_t)32);
    for (int i = 0; i < n; i++) to[i] = BUS.read();
    return n;
  }

 public:
  bool begin() override {
    char b[32];
    if (fill(b) != 32) return false;
    for (char c : b) {
      if (c != '\n' && c != '\r' && (c < ' ' || c > '~')) return false;  // a VEML7700 has the same address
    }
    return true;
  }
  void poll() override {
    static uint32_t next = 0;
    if ((int32_t)(millis() - next) < 0) return;
    char b[32];
    int n = fill(b), fresh = 0;
    for (int i = 0; i < n; i++) {
      take(b[i]);
      fresh += b[i] != '\n';
    }
    next = millis() + (fresh ? 0 : 20);
  }
};

class Pa1616d : public Gps {  // GPS on its own serial port
 public:
  bool begin() override {
    GPS_PORT.setTX(GPS_TX);
    GPS_PORT.setRX(GPS_RX);
    GPS_PORT.setFIFOSize(256);
    GPS_PORT.begin(9600);
    return true;
  }
  ~Pa1616d() { GPS_PORT.end(); }
  void poll() override {
    while (GPS_PORT.available()) take(GPS_PORT.read());
  }
};

// ---- measuring ----

// Zero is the load during the first second. scale: counts for one newton, found out with a known weight.
class Load : public Sensor {
  double zero = 0;
  int n = 0;
  float scale = 0;

 protected:
  int value(int32_t raw) {
    if (n < 10) {
      zero += raw / 10.0;
      n++;
      return 0;
    }
    if (scale) send("force", (raw - zero) / scale, 3);
    else send("counts", raw - zero, 0);
    return 1;
  }

 public:
  void set(const String &key, float v) override {
    if (key == "scale") scale = v;
  }
};

class Nau7802 : public Load {
  Adafruit_NAU7802 x;

 public:
  bool begin() override {
    if ((get8(address, 0x1F) & 0x0F) != 0x0F || !x.begin(&BUS)) return false;
    x.setLDO(NAU7802_3V0);
    x.setGain(NAU7802_GAIN_128);
    x.setRate(NAU7802_RATE_80SPS);
    // Calibrates itself. Not with the library: it does not wait for the end and can hang.
    int ctrl = get8(address, 0x02);
    if (ctrl < 0 || !put(address, 0x02, (ctrl & 0xF0) | 0x04)) return false;
    for (uint32_t t = millis(); (ctrl = get8(address, 0x02)) & 0x04; delay(5)) {
      if (ctrl < 0 || millis() - t > 1500) return false;
    }
    if (ctrl & 0x08) return false;
    for (int i = 0; i < 10; i++) {  // the first values are off
      for (uint32_t t = millis(); !x.available(); delay(1)) {
        if (millis() - t > 500) return false;
      }
      x.read();
    }
    return true;
  }
  int read() override {
    if (!answers(address)) return -1;
    return x.available() ? value(x.read()) : 0;
  }
};

class Hx711 : public Load {
 public:
  bool begin() override {
    pinMode(LOAD_DATA, INPUT_PULLUP);
    pinMode(LOAD_CLOCK, OUTPUT);
    digitalWrite(LOAD_CLOCK, LOW);
    return true;
  }
  int read() override {
    if (digitalRead(LOAD_DATA)) return 0;  // not ready, or not there
    uint32_t v = 0;
    noInterrupts();  // more than 60 us high would switch it off
    for (int i = 0; i < 25; i++) {
      digitalWrite(LOAD_CLOCK, HIGH);
      delayMicroseconds(1);
      if (i < 24) v = v << 1 | digitalRead(LOAD_DATA);
      digitalWrite(LOAD_CLOCK, LOW);
      delayMicroseconds(1);
    }
    interrupts();
    return value((int32_t)(v << 8) >> 8);
  }
};

class Ina260 : public Sensor {
  Adafruit_INA260 x;

 public:
  bool begin() override { return get16(address, 0xFE) == 0x5449 && x.begin(address, &BUS); }
  int read() override {
    if (!answers(address)) return -1;
    send("voltage", x.readBusVoltage() / 1000, 3);
    send("current", x.readCurrent(), 1);
    return 1;
  }
};

class Max31855 : public Sensor {
  Adafruit_MAX31855 x{THERMO_CS, &SPI};

 public:
  bool begin() override { return x.begin(); }
  int read() override {
    float t = x.readCelsius();
    if (!isfinite(t)) return 0;  // no thermocouple
    send("hot", t, 1);
    return 1;
  }
};

class Max31865 : public Sensor {
  Adafruit_MAX31865 x{RTD_CS, &SPI};
  int wires = 3;

 public:
  bool begin() override { return x.begin(MAX31865_3WIRE); }
  void set(const String &key, float v) override {
    if (key != "wires" || v == wires || v < 2 || v > 4) return;
    wires = v;
    x.setWires(wires == 2 ? MAX31865_2WIRE : wires == 3 ? MAX31865_3WIRE : MAX31865_4WIRE);
  }
  int read() override {
    uint16_t raw = x.readRTD();
    if (raw == 0 || raw >= 0x7F00) {  // no probe, or no board
      x.clearFault();
      return 0;
    }
    send("probe", x.calculateTemperature(raw, 100, 430));
    return 1;
  }
};

class Sph0645 : public Sensor {  // sound level, not weighted
  I2S x{INPUT, MIC_CLOCK, MIC_DATA};
  double mean = 0, sum = 0;
  uint32_t n = 0, skip = 8000;

 public:
  bool begin() override { return x.setBitsPerSample(32) && x.setFrequency(16000) && x.begin(); }
  ~Sph0645() { x.end(); }
  void poll() override {
    int32_t l, r;
    for (int i = 0; i < 256 && x.available() >= 8; i++) {
      if (!x.read32(&l, &r)) return;
      float v = l / 2147483648.0f;
      mean += (v - mean) * 0.002;  // takes the constant part away
      if (skip) {
        skip--;
        continue;
      }
      sum += (v - mean) * (v - mean);
      n++;
    }
  }
  int read() override {
    if (n < 500) return 0;
    double power = sum / n;
    sum = n = 0;
    if (power < 1e-12) return 0;  // no microphone
    send("level", 10 * log10(power * 2) + 120, 1);  // 94 dB give -26 dB of full scale
    return 1;
  }
};

// ---- the list ----

template <class T>
static Sensor *make() {
  return new T();
}

// Order matters where chips share an address: first those that can be recognised for sure.
// HopLab reads this table in its tests, so keep one line for each driver.
const Driver drivers[] = {
  // id, addresses, class, interval, patience, ask first, slow bus
  {"tmp117", {0x48, 0x49, 0x4A, 0x4B}, make<Tmp117>, 200, 5000, false, false},
  {"mcp9808", {0x18, 0x19, 0x1A, 0x1B}, make<Mcp9808>, 250, 5000, false, false},
  {"lis3dh", {0x18, 0x19}, make<Lis3dh>, 100, 5000, false, false},
  {"h3lis331", {0x18, 0x19}, make<H3lis331>, 100, 5000, false, false},
  {"lsm6dsox", {0x6A, 0x6B}, make<Lsm6dsox>, 100, 5000, false, false},
  {"lis3mdl", {0x1C, 0x1E}, make<Lis3mdl>, 100, 5000, false, false},
  {"icm20948", {0x69, 0x68}, make<Icm20948>, 100, 5000, false, false},
  {"mpu6050", {0x68, 0x69}, make<Mpu6050>, 100, 5000, false, false},
  {"adxl375", {0x53, 0x1D}, make<Adxl375>, 100, 5000, true, false},
  {"adxl343", {0x53, 0x1D}, make<Adxl343>, 100, 5000, false, false},
  {"ltr390", {0x53}, make<Ltr390>, 150, 5000, false, false},
  {"ens160", {0x53, 0x52}, make<Ens160>, 500, 400000, false, false},
  {"tsl2591", {0x29}, make<Tsl2591>, 250, 5000, false, false},
  {"bno055", {0x28, 0x29}, make<Bno055>, 100, 10000, false, false},
  {"vl53l0x", {0x29}, make<Vl53l0x>, 100, 5000, false, false},
  {"vl53l4cx", {0x29}, make<Vl53l4cx>, 100, 5000, false, false},
  {"bme280", {0x77, 0x76}, make<Bme280>, 200, 5000, false, false},
  {"bme680", {0x77, 0x76}, make<Bme680>, 200, 10000, false, false},
  {"dps310", {0x77, 0x76}, make<Dps310>, 200, 5000, false, false},
  {"bmp3xx", {0x77, 0x76}, make<Bmp3xx>, 200, 5000, false, false},
  {"bmp5xx", {0x47, 0x46}, make<Bmp5xx>, 200, 5000, false, false},
  {"ina260", {0x40, 0x41, 0x44, 0x45}, make<Ina260>, 200, 5000, false, false},
  {"ms8607", {0x40}, make<Ms8607>, 200, 5000, false, false},
  {"sht4x", {0x44, 0x45, 0x46}, make<Sht4x>, 200, 5000, false, false},
  {"aht20", {0x38}, make<Aht20>, 250, 5000, false, false},
  {"scd4x", {0x62}, make<Scd4x>, 500, 20000, false, true},
  {"scd30", {0x61}, make<Scd30>, 500, 20000, false, true},
  {"sgp41", {0x59}, []() -> Sensor * { return new Sgp4x(true); }, 1000, 90000, false, false},
  {"sgp40", {0x59}, []() -> Sensor * { return new Sgp4x(false); }, 1000, 90000, false, false},
  {"pmsa003i", {0x12}, make<Pmsa003i>, 1000, 10000, false, true},
  {"mmc5603", {0x30}, make<Mmc5603>, 100, 5000, false, false},
  {"as7341", {0x39}, make<As7341>, 250, 5000, false, false},
  {"nau7802", {0x2A}, make<Nau7802>, 100, 5000, false, false},
  {"mlx90640", {0x33}, make<Mlx90640>, 1000, 10000, false, false},
  {"pa1010d", {0x10}, make<Pa1010d>, 500, 60000, false, false},
  {"veml7700", {0x10}, make<Veml7700>, 200, 5000, false, false},
  {"bh1750", {0x23, 0x5C}, make<Bh1750>, 200, 5000, false, false},
  {"mlx90393", {0x0C, 0x18, 0x0D, 0x19}, make<Mlx90393>, 200, 5000, false, false},
  {"bno085", {0x4A, 0x4B}, make<Bno085>, 100, 10000, false, false},
  {"amg8833", {0x69, 0x68}, make<Amg8833>, 200, 5000, false, false},
  {"pa1616d", {}, make<Pa1616d>, 500, 60000, true, false},
  {"hx711", {}, make<Hx711>, 100, 5000, true, false},
  {"max31855", {}, make<Max31855>, 200, 5000, true, false},
  {"max31865", {}, make<Max31865>, 250, 5000, true, false},
  {"sph0645", {}, make<Sph0645>, 200, 10000, true, false},
  {nullptr, {}, nullptr, 0, 0, false, false},
};

// ---- settings ----

Settings settings;

bool Settings::keep(const String &key, const String &value) {
  char *end;
  float v = strtof(value.c_str(), &end);
  if (end == value.c_str() || *end || !isfinite(v) || key.length() > 40) return false;
  for (auto &p : list) {
    if (p.first == key) {
      bool changed = p.second != v;
      p.second = v;
      return changed;
    }
  }
  if (list.size() >= 64) return false;
  list.push_back({key, v});
  return true;
}

void Settings::apply(Sensor *s) {
  String prefix = s->driver->id;
  if (s->number > 1) prefix += "_" + String(s->number);
  prefix += ".";
  for (auto &p : list) {
    if (!p.first.startsWith(prefix)) continue;
    String key = p.first.substring(prefix.length());
    if (key == "interval") s->interval = constrain(p.second, 0.05f, 600.0f) * 1000;
    else s->set(key, p.second);
  }
}
