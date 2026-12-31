# Sensor board

One small computer reads all sensors of the payload and sends their values to the rocket. Its program is finished: **copy one file, plug in the sensors, done.** It knows every sensor of the [part library](part-library.md) and works without a rocket too, as a data logger for the desk or the lab.

**Status: first run on real hardware on 31 December 2026,** a QT Py RP2040 with a BMP580: recognised at once, pressure and temperature arrive over USB. All other sensors have only run in an emulator of the RP2040 chip, against pretend sensors written from the data sheets, see the last column below. Expect small surprises with real boards and [tell us](https://github.com/JonathanHuettmann/hoplab/issues).

## Which board

| Board | Good for |
|---|---|
| [Adafruit QT Py RP2040](https://www.adafruit.com/product/4900) | recommended: 2 g, and a STEMMA QT plug for most sensors, no soldering |
| Raspberry Pi Pico | cheap and everywhere, but you solder the sensors. More free pins |

## Put the program on it

1. Hold **BOOT** (Pico: BOOTSEL) while you plug the board into the computer. A drive called `RPI-RP2` appears.
2. Drag `sensor-board-qtpy.uf2` or `sensor-board-pico.uf2` onto it. Both are in **Make** and in the folder `firmware`.

## Connect

| | QT Py RP2040 | Pico |
|---|---|---|
| Flight controller | TX to its RX, RX to its TX, 5V, GND | GP0 to its RX, GP1 to its TX, VSYS, GND |
| Sensors with STEMMA QT or Qwiic | plug, one after the other | SDA GP4, SCL GP5, 3V3, GND |
| GPS PA1616D | its TX to A0, its RX to A1 | its TX to GP9, its RX to GP8 |
| HX711 | DAT to A2, CLK to A3 | DAT to GP14, CLK to GP15 |
| MAX31855 | CLK to SCK, DO to MI, CS to SDA | GP18, GP16, CS to GP17 |
| MAX31865 | CLK to SCK, SDO to MI, SDI to MO, CS to SCL | GP18, GP16, GP19, CS to GP20 |
| SPH0645 | BCLK to SDA, LRCL to SCL, DOUT to MI, SEL to GND | GP10, GP11, GP12, SEL to GND |

The serial port of the flight controller needs `SERIALn_PROTOCOL = 28` (scripting) in ArduPilot. The rocket has one such line, so one board has to read all sensors.

Two sensors with the same I2C address do not work together. HopLab says so in Build and names the address to set with the solder jumper. Of two equal sensors, the one with the address that comes first in the table is number 1.

## Hold it in the rocket

With a BMP580 in the payload, **Make** prints a sensor carrier: one plate with a place for the QT Py and one for the sensor. Hook each board in on one side and press the other side down until it clicks. USB, both buttons and the air around the sensor stay free. Do not solder pin headers on, the boards would not lie flat.

Other sensors get a plain plate with slots for screws and cable ties. Boards with the same outline (25.4 x 17.8 mm, holes along one long side, STEMMA QT at both ends) fit the carrier too: add their id to `CARRIED` in `web/src/make/carrier.ts` after checking them with `node test/carrier.test.mjs`.

**Status:** printed in PETG on 31 December 2026, a real QT Py and BMP580 click in and sit well. Not flown yet.

## Try it on the desk

In the browser: open [Measure](measure.md), choose the port, and see and record all values. In a terminal:

```bash
hoplab sensors                        # finds the board on USB and shows all values
hoplab sensors -csv room.csv          # also writes a table, see measure.md
hoplab sensors -set "sensors=sht4x,adxl375 sht4x.interval=1"
```

Any serial monitor works as well (115200 baud). Type `?` to see what was found.

## What it sends and understands

Plain text, one value a line, so any program can read it. Lines with `#` are for people.

| Direction | Line | Meaning |
|---|---|---|
| out | `sht4x.temp=21.35` | driver, value, number |
| out | `sht4x_2.temp=20.90` | the second sensor of the same kind |
| in | `sensors=sht4x,adxl375` | use exactly these. Without this line it takes what it recognises |
| in | `sht4x.interval=0.5` | seconds between two values, 0.05 to 600 |
| in | `hx711.scale=21500` | counts for one newton, see below |
| in | `max31865.wires=4` | wires of the PT100 probe: 2, 3 or 4 |
| in | `?` | list what was found |

HopLab sends the list and the settings by itself. A few sensors cannot be recognised and need the list: ADXL375 (looks like an ADXL343) and everything on its own pins.

If a sensor loses contact, the others go on, and it is found again within a few seconds. HopLab drops values older than 20 s, and the rocket reports sensors that stay silent before launch.

## Good to know

- **Load cells** (HX711, NAU7802) take the load in the first second as zero. To calibrate, add the sensor in [Measure](measure.md), put a known weight on it and press "Apply". For a rocket, enter the resulting number in Build. Until then there is no force.
- **ADXL375 and H3LIS331** report the strongest shock since the last value, so short peaks are not lost.
- **Tilt** (BNO055, BNO085) is the angle between the top of the sensor board and the sky. Mount it flat.
- **SGP40, SGP41** need 45 s for the first index, the **ENS160** up to three minutes, more on its very first day.
- **SCD30, SCD40, SCD41 and PMSA003I** slow the bus down for everybody. CO2 comes every 2 to 5 s, whatever the interval.
- **Sound level** is not weighted, so it is not dB(A).
- **Not for safety.** Flight control has its own sensors and never waits for this board.

## Sensors

"Emulator" means: found, read, released and started again in the emulator, with values that match the data sheet.

| Sensor | Driver | Values | I2C address | Emulator |
|---|---|---|---|---|
| ADXL343 | `adxl343` | `accel` g | 0x53, 0x1D | yes |
| ADXL375 | `adxl375` | `accel` g | 0x53, 0x1D | yes |
| AHT20 | `aht20` | `temp` °C, `humidity` % | 0x38 | yes |
| AMG8833 | `amg8833` | `hot` °C, `mean` °C | 0x69, 0x68 | yes |
| AS7341 | `as7341` | `blue`, `green`, `red`, `nir` | 0x39 | yes |
| BH1750 | `bh1750` | `lux` lx | 0x23, 0x5C | yes |
| BME280 | `bme280` | `temp` °C, `humidity` %, `pressure` hPa | 0x77, 0x76 | yes |
| BME680, BME688 | `bme680` | `temp` °C, `humidity` %, `pressure` hPa, `gas` kOhm | 0x77, 0x76 | no |
| BMP388, BMP390 | `bmp3xx` | `pressure` hPa, `temp` °C | 0x77, 0x76 | yes |
| BMP580 | `bmp5xx` | `pressure` hPa, `temp` °C | 0x47, 0x46 | yes |
| BNO055 | `bno055` | `tilt` °, `accel` g, `rate` °/s | 0x28, 0x29 | yes |
| BNO085 | `bno085` | `tilt` °, `accel` g, `rate` °/s | 0x4A, 0x4B | no |
| DPS310 | `dps310` | `pressure` hPa, `temp` °C | 0x77, 0x76 | yes |
| ENS160 | `ens160` | `tvoc` ppb, `eco2` ppm | 0x53, 0x52 | yes |
| H3LIS331 | `h3lis331` | `accel` g | 0x18, 0x19 | yes |
| HX711 | `hx711` | `force` N | own pins | yes |
| ICM-20948 | `icm20948` | `accel` g, `rate` °/s, `field` µT | 0x69, 0x68 | yes |
| INA260 | `ina260` | `voltage` V, `current` mA | 0x40, 0x41, 0x44, 0x45 | yes |
| LIS3DH | `lis3dh` | `accel` g | 0x18, 0x19 | yes |
| LIS3MDL | `lis3mdl` | `field` µT | 0x1C, 0x1E | yes |
| LSM6DSOX + LIS3MDL | `lsm6dsox` | `accel` g, `rate` °/s, `field` µT | 0x6A, 0x6B | yes |
| LTR390 | `ltr390` | `uvi`, `lux` lx | 0x53 | yes |
| MAX31855 | `max31855` | `hot` °C | own pins | yes |
| MAX31865 | `max31865` | `probe` °C | own pins | yes |
| MCP9808 | `mcp9808` | `temp` °C | 0x18, 0x19, 0x1A, 0x1B | yes |
| MLX90393 | `mlx90393` | `field` µT | 0x0C, 0x18, 0x0D, 0x19 | yes |
| MLX90640 | `mlx90640` | `hot` °C, `mean` °C | 0x33 | no |
| MMC5603 | `mmc5603` | `field` µT | 0x30 | yes |
| MPU-6050 | `mpu6050` | `accel` g, `rate` °/s | 0x68, 0x69 | yes |
| MS8607 | `ms8607` | `pressure` hPa, `humidity` %, `temp` °C | 0x40 | yes |
| NAU7802 | `nau7802` | `force` N | 0x2A | yes |
| GPS PA1010D | `pa1010d` | `sats`, `speed` m/s | 0x10 | yes |
| GPS PA1616D | `pa1616d` | `sats`, `speed` m/s | own pins | yes |
| PMSA003I | `pmsa003i` | `pm1` µg/m³, `pm25` µg/m³, `pm10` µg/m³ | 0x12 | yes |
| SCD-30 | `scd30` | `co2` ppm, `temp` °C, `humidity` % | 0x61 | yes |
| SCD-40, SCD-41 | `scd4x` | `co2` ppm, `temp` °C, `humidity` % | 0x62 | yes |
| SGP40 | `sgp40` | `voc` | 0x59 | yes |
| SGP41 | `sgp41` | `voc`, `nox` | 0x59 | yes |
| SHT40, SHT41, SHT45 | `sht4x` | `temp` °C, `humidity` % | 0x44, 0x45, 0x46 | yes |
| SPH0645 | `sph0645` | `level` dB | own pins | no |
| TMP117 | `tmp117` | `temp` °C | 0x48, 0x49, 0x4A, 0x4B | yes |
| TSL2591 | `tsl2591` | `lux` lx | 0x29 | yes |
| VEML7700 | `veml7700` | `lux` lx | 0x10 | yes |
| VL53L0X | `vl53l0x` | `range` mm | 0x29 | no |
| VL53L4CX | `vl53l4cx` | `range` mm | 0x29 | no |

## Change it or add a sensor

The source is in `firmware/sensor-board` (Arduino, GPL-3.0-or-later). A driver is one class of about 15 lines in `sensors.cpp` and one line in the table at its end. Add the same line to `parts/drivers.go`, a pretend sensor to `firmware/test/devices.mjs` and a part to `parts/library`.

```bash
cd firmware
./build.sh setup              # once: arduino-cli core and libraries, about 2 GB
./build.sh                    # makes both .uf2 files
cd test && npm ci
node run.mjs sht4x            # one sensor
node run.mjs                  # all of them, about 15 minutes on four processors
```

You do not have to use this board. Your own only has to send the same kind of lines, see [part format](part-format.md). The libraries inside the program and their licences: `firmware/THIRD-PARTY.txt`.
