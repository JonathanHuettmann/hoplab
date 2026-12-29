# HopLab blueprint reference

A blueprint tells the payload of a model rocket what to do during the flight: which event or value starts something, what is calculated and checked on the way, and which output is switched. It is an XML file. HopLab turns it into a program for the flight controller. A blueprint cannot reach propellers, igniters or the parachute.

## Shape

```xml
<blueprint format="hoplab-blueprint/0.1" name="Photo at the top">
  <module id="cam" part="camera-xiao-sense"/>
  <step id="top" use="phase" event="FALL"/>
  <step id="photo" use="switch" output="cam.shutter" mode="pulse" value="0.5"/>
  <step id="tell" use="message" text="Photo at {{round(height)}} m"/>
  <route from="top" to="photo" filter="height &gt; 20"/>
  <route from="photo" to="tell"/>
</blueprint>
```

- `module`: a part in the payload bay that steps refer to. `id` is the name used in `id.value` and `id.output`, `part` is the id of the part. `cam` always means the two cameras behind the nose. Name every payload module the steps refer to: if it is not in the payload bay yet, the import adds it.
- `step`: `id` is free but must be unique, `use` is one of the steps below. Fields that are left out get their default. `label` is a note. Leave out `x` and `y`, then HopLab arranges the steps.
- `route`: leads from one step to the next. `filter` is a condition: the route is only taken if it is true. `else="true"` is taken if no other route with a filter was. A step may have several routes, and several routes may lead to one step. Loops are not allowed, use `repeat` or `timer`.
- Every route begins with a trigger. In XML write `&lt;`, `&gt;` and `&amp;`.

## Triggers

### `use="phase"`: Flight event

Starts when a part of the flight begins.

- `event`: event, see below. Default `FALL`

### `use="value"`: Value reached

Starts each time the value crosses the limit: with above on the way up, with below on the way down.

- `signal`: value, see below
- `op`: comparison, one of `above` (above), `below` (below). Default `above`
- `value`: limit, a number from -100000 to 100000. Default `20`

### `use="when"`: Condition becomes true

Starts when a formula with any values becomes true.

- `expr`: condition, a formula that is true or false. Default `height > 20 and speed < 5`
- `value`: time it must stay true in s, a number from 0 to 60. Default `0`

### `use="timer"`: At intervals

Starts again and again, from ignition to touchdown.

- `value`: every in s, a number from 0.2 to 600. Default `1`

## Logic and calculation

### `use="router"`: Router

Splits the route. Filters on the connections decide where it goes.

- `mode`: routes, one of `all` (all whose filter is true), `first` (only the first whose filter is true). Default `all`

### `use="delay"`: Sleep

Continues later.

- `value`: duration in s, a number from 0 to 600. Default `1`

### `use="repeat"`: Repeater

Continues several times and counts along in a variable, from 1.

- `count`: repeats, a number from 1 to 1000. Default `5`
- `value`: interval in s, a number from 0.1 to 600. Default `1`
- `name`: name of the variable, small letters, digits and _. Used in formulas as `var.name`. Default `i`

### `use="once"`: Only once

Passes on the first time only, per flight.


### `use="limit"`: At most every

Holds back what comes too quickly.

- `value`: shortest interval in s, a number from 0.1 to 600. Default `2`

### `use="set"`: Set variable

Calculates a formula and keeps the result.

- `name`: name of the variable, small letters, digits and _. Used in formulas as `var.name`. Default `x`
- `expr`: value, a formula that gives a number. Default `round(height; 1)`

### `use="count"`: Counter

Counts how often the route passes here.

- `name`: name of the variable, small letters, digits and _. Used in formulas as `var.name`. Default `n`

### `use="aggregate"`: Numeric aggregator

Turns the last seconds of a measurement into one number.

- `expr`: value, a formula that gives a number. Default `height`
- `mode`: function, one of `average` (Average), `min` (Smallest), `max` (Largest), `median` (Median), `sum` (Sum), `stdev` (Standard deviation), `slope` (Change per second), `count` (Number of values). Default `average`
- `value`: period in s, a number from 0.5 to 60. Default `3`
- `name`: name of the variable, small letters, digits and _. Used in formulas as `var.name`. Default `mean`

## Actions

### `use="switch"`: Switch output

Camera, light, experiment.

- `output`: output, see below
- `mode`: switch, one of `on` (on), `off` (off), `pulse` (on for), `level` (to a level). Default `pulse`
- `value`: duration in s, a number from 0.05 to 60, only with mode `pulse`. Default `0.5`
- `expr`: level from 0 to 100 in %, a formula that gives a number, only with mode `level`. Default `50`

### `use="record"`: Record

All values and variables, 10 times a second, as a CSV file.

- `mode`: recording, one of `start` (start), `stop` (stop). Default `start`

### `use="message"`: Send message

Text with values, for example: {{round(height; 1)}} m

- `text`: text, cut off after 46 characters, letters without accents. `{{formula}}` inserts a value

## Flight events of this rocket

| `event` | What | Detected by | Rule |
|---|---|---|---|
| `BOOST` | Ignition | Flight program | Order to ignite, 2.5 s after the propellers start. Whether the motor burns is not measured yet. |
| `BOOST2` | Second pair ignites | Flight program, Gyro, Accelerometer, Barometer, GPS | Order to ignite after the first burnout, only if the rocket is upright, above 8 m and still climbing. |
| `COAST` | Burnout | Accelerometer | Thrust drops to that of the propellers for 0.1 s, at the latest 4 s after ignition. |
| `FALL` | Top of flight | Accelerometer, Barometer, GPS | Climb speed drops below 0: from now on the rocket descends. |
| `BRAKE` | Braking | Accelerometer, Barometer, GPS | Height and descent speed: what is left is just enough to brake. Earlier if less thrust arrives in the fall than was asked for, for example with a weak battery. |
| `LAND` | Final approach, still in the air | Range sensor, Accelerometer, Barometer, GPS | Below 1.2 m and slower than 1.2 m/s. Below 7 m the range sensor counts. Or it stands still although it should sink. |
| `DONE` | Landed | Accelerometer, Barometer, GPS, Range sensor | The flight controller finds that nothing moves and switches the motors off. Also comes after an aborted launch. |
| `EMERGENCY` | Emergency: parachute | Gyro, Accelerometer | Tilted by more than 50° or spinning too fast. Also if GPS fails high up. |

For "after landing" use `DONE`, the rocket then stands on the ground. The order above is the order of the flight. A flight lasts between half a minute and a few minutes, coming down included.

## Values

Use them as `signal` or in formulas. Those without a dot are built in, they need no module.

| Value | Unit | Meaning |
|---|---|---|
| `height` | m | Height. Height above the launch point, calculated by the flight controller from all three. (Accelerometer, Barometer, GPS) |
| `speed` | m/s | Climb speed. Calculated by the flight controller from all three. Negative while descending. (Accelerometer, Barometer, GPS) |
| `distance` | m | Distance from the launch point, level. Calculated from the position of the flight controller. (Accelerometer, Barometer, GPS) |
| `load` | g | Acceleration. Measured directly. At rest on the ground: 1 g. (Accelerometer) |
| `along` | g | Acceleration along the rocket. Only the long axis: what motor and propellers push at the moment. In free fall 0 g. (Accelerometer) |
| `sideways` | g | Acceleration sideways. Across the long axis, for example from wind. (Accelerometer) |
| `tilt` | ° | Tilt. 0° means upright. (Gyro, Accelerometer) |
| `spin` | °/s | Rotation about the long axis. Measured directly, the sign gives the direction. (Gyro) |
| `wobble` | °/s | Wobble. Measured directly: how fast the rocket tilts at the moment, whichever way. (Gyro) |
| `heading` | ° | Heading. 0° is north, 90° east. Standing upright this is the direction of arm 1. (Gyro, Compass) |
| `pressure` | hPa | Air pressure. Measured directly, about 1013 hPa at sea level. (Barometer) |
| `baro_height` | m | Height from the barometer only. Converted from air pressure, without the other sensors. Varies more than the height of the flight controller. (Barometer) |
| `gps_climb` | m/s | Climb speed from GPS only. Directly from GPS, arrives a little later than the calculated one. (GPS) |
| `gps_speed` | m/s | Ground speed. Directly from GPS, level only. (GPS) |
| `satellites` |  | Satellites. How many satellites GPS uses at the moment. (GPS) |
| `range` | m | Distance to the ground. Measured directly, from the sensor: 10 to 30 cm are left while the rocket stands. Empty higher than about 8 m. (Range sensor) |
| `battery` | V | Battery voltage. Measured directly, drops under load. (Voltage sensor) |
| `current` | A | Current. Measured directly. (Voltage sensor) |
| `used` | mAh | Used. Added up from the current. (Voltage sensor) |
| `time` | s | Time since ignition. From the order to ignite. Empty before. (Flight program) |

## Outputs in this payload bay

This rocket has 4 switched outputs for the payload.

| Output | |
|---|---|
| `cam.shutter` | Seeed XIAO ESP32S3 Sense: Shutter |
| `cam.video` | Seeed XIAO ESP32S3 Sense: Video |

## Other modules that can be added

Put `<module id="m5" part="..."/>` into the blueprint and use `m5.value`. HopLab adds the part to the payload bay when the blueprint is imported.

| `part` | Name | Values | Outputs |
|---|---|---|---|
| `air` | Air sensor | temp °C, humidity %, co2 ppm |  |
| `beacon` | Beacon |  | light |
| `camera` | Camera |  | shutter, video |
| `zero-g` | Free-fall box |  | start |
| `own-board` | Your own board | value | out |
| `sensor-adxl343` | ADXL343 | accel g |  |
| `sensor-adxl375` | ADXL375 | accel g |  |
| `sensor-aht20` | AHT20 | temp °C, humidity % |  |
| `sensor-amg8833` | AMG8833 | hot °C, mean °C |  |
| `sensor-as7341` | AS7341 | blue, green, red, nir |  |
| `sensor-bh1750` | BH1750 | lux lx |  |
| `sensor-bme280` | BME280 | temp °C, humidity %, pressure hPa |  |
| `sensor-bme680` | BME680 | temp °C, humidity %, pressure hPa, gas kOhm |  |
| `sensor-bme688` | BME688 | temp °C, humidity %, pressure hPa, gas kOhm |  |
| `sensor-bmp388` | BMP388 | pressure hPa, temp °C |  |
| `sensor-bmp390` | BMP390 | pressure hPa, temp °C |  |
| `sensor-bmp580` | BMP580 | pressure hPa, temp °C |  |
| `sensor-bno055` | BNO055 | tilt °, accel g, rate °/s |  |
| `sensor-bno085` | BNO085 | tilt °, accel g, rate °/s |  |
| `sensor-dps310` | DPS310 | pressure hPa, temp °C |  |
| `sensor-ens160` | ENS160 | tvoc ppb, eco2 ppm |  |
| `gps-pa1010d` | GPS PA1010D | sats, speed m/s |  |
| `gps-pa1616d` | GPS PA1616D | sats, speed m/s |  |
| `sensor-h3lis331` | H3LIS331 | accel g |  |
| `sensor-hx711` | HX711 | force N |  |
| `sensor-icm20948` | ICM-20948 | accel g, rate °/s, field µT |  |
| `sensor-ina260` | INA260 | voltage V, current mA |  |
| `sensor-lis3dh` | LIS3DH | accel g |  |
| `sensor-lis3mdl` | LIS3MDL | field µT |  |
| `sensor-lsm6dsox` | LSM6DSOX + LIS3MDL | accel g, rate °/s, field µT |  |
| `sensor-ltr390` | LTR390 | uvi, lux lx |  |
| `sensor-max31855` | MAX31855 | hot °C |  |
| `sensor-max31865` | MAX31865 | probe °C |  |
| `sensor-mcp9808` | MCP9808 | temp °C |  |
| `sensor-mlx90393` | MLX90393 | field µT |  |
| `sensor-mlx90640` | MLX90640 | hot °C, mean °C |  |
| `sensor-mmc5603` | MMC5603 | field µT |  |
| `sensor-mpu6050` | MPU-6050 | accel g, rate °/s |  |
| `sensor-ms8607` | MS8607 | pressure hPa, humidity %, temp °C |  |
| `sensor-nau7802` | NAU7802 | force N |  |
| `sensor-pmsa003i` | PMSA003I | pm1 µg/m³, pm25 µg/m³, pm10 µg/m³ |  |
| `sensor-scd30` | SCD-30 | co2 ppm, temp °C, humidity % |  |
| `sensor-scd40` | SCD-40 | co2 ppm, temp °C, humidity % |  |
| `sensor-scd41` | SCD-41 | co2 ppm, temp °C, humidity % |  |
| `sensor-sgp40` | SGP40 | voc |  |
| `sensor-sgp41` | SGP41 | voc, nox |  |
| `sensor-sht40` | SHT40 | temp °C, humidity % |  |
| `sensor-sht41` | SHT41 | temp °C, humidity % |  |
| `sensor-sht45` | SHT45 | temp °C, humidity % |  |
| `sensor-sph0645` | SPH0645 | level dB |  |
| `camera-xiao-sense` | Seeed XIAO ESP32S3 Sense |  | shutter, video |
| `sensor-tmp117` | TMP117 | temp °C |  |
| `sensor-tsl2591` | TSL2591 | lux lx |  |
| `sensor-veml7700` | VEML7700 | lux lx |  |
| `finder-vifly-2` | VIFLY Finder 2 |  | sound |
| `finder-vifly-mini` | VIFLY Finder Mini |  | sound |
| `sensor-vl53l0x` | VL53L0X | range mm |  |
| `sensor-vl53l4cx` | VL53L4CX | range mm |  |

## Formulas

Operators: `+ - * / % ^`, `< <= > >= = !=`, `and or not`, brackets, `pi`. Arguments are separated by `;` or `,`, decimals have a point. A value that is missing is empty: calculations with it stay empty and comparisons with it are false. Variables are empty until a step sets them, counters start at 0.

| Function | | Example | Result |
|---|---|---|---|
| `abs(x)` | without the sign | `abs(-3)` | 3 |
| `round(x; digits)` | rounded, to whole numbers without a second value | `round(12.345; 1)` | 12.3 |
| `floor(x)` | rounded down | `floor(-1.2)` | -2 |
| `ceil(x)` | rounded up | `ceil(1.2)` | 2 |
| `trunc(x)` | decimals cut off | `trunc(-1.9)` | -1 |
| `min(a; b; ...)` | the smallest, empty ones do not count | `min(4; 2; 9)` | 2 |
| `max(a; b; ...)` | the largest, empty ones do not count | `max(4; 2; 9)` | 9 |
| `average(a; b; ...)` | mean, empty ones do not count | `average(1; 2; 6)` | 3 |
| `sum(a; b; ...)` | sum, empty ones do not count | `sum(1; 2; 6)` | 9 |
| `median(a; b; ...)` | the middle value | `median(1; 2; 6)` | 2 |
| `sqrt(x)` | square root | `sqrt(16)` | 4 |
| `pow(x; y)` | x to the power of y, also x ^ y | `pow(2; 10)` | 1024 |
| `exp(x)` | e to the power of x | `round(exp(1); 3)` | 2.718 |
| `ln(x)` | natural logarithm | `round(ln(10); 3)` | 2.303 |
| `log10(x)` | logarithm to base 10 | `log10(1000)` | 3 |
| `sin(x)` | sine, x in degrees | `sin(30)` | 0.5 |
| `cos(x)` | cosine, x in degrees | `cos(60)` | 0.5 |
| `tan(x)` | tangent, x in degrees | `tan(45)` | 1 |
| `atan2(y; x)` | angle in degrees | `atan2(1; 1)` | 45 |
| `clamp(x; low; high)` | kept within a range | `clamp(130; 0; 100)` | 100 |
| `scale(x; a; b; c; d)` | converts the range a to b into c to d | `scale(5; 0; 10; 0; 100)` | 50 |
| `random(a; b)` | random number between a and b | `random(1; 6)` | differs |
| `if(condition; a; b)` | a if the condition is true, otherwise b | `if(3 > 2; 10; 20)` | 10 |
| `ifempty(x; y)` | x, or y if x is empty | `ifempty(5; 0)` | 5 |
| `exists(x)` | true if there is a value | `exists(5)` | true |
| `between(x; a; b)` | true from a to b | `between(5; 1; 10)` | true |

### Recipes

Small blueprints that work as they are. In HopLab they are in **Program**, **How to calculate**.

**Remember a value.** Set variable keeps what is true at this moment. Here the height at the top of the flight, reported after the landing.

```xml
<blueprint format="hoplab-blueprint/0.1" name="Remember a value">
  <step id="top" use="phase" event="FALL"/>
  <step id="keep" use="set" name="top" expr="round(height; 1)"/>
  <step id="down" use="phase" event="DONE"/>
  <step id="tell" use="message" text="Top {{var.top}} m"/>
  <route from="top" to="keep"/>
  <route from="down" to="tell"/>
</blueprint>
```

**Keep track of the largest value.** A variable may use itself. The first time it is still empty, and max does not count empty values.

```xml
<blueprint format="hoplab-blueprint/0.1" name="Keep track of the largest value">
  <step id="often" use="timer" value="0.2"/>
  <step id="keep" use="set" name="fast" expr="max(var.fast; abs(speed))"/>
  <step id="down" use="phase" event="DONE"/>
  <step id="tell" use="message" text="At most {{round(var.fast; 1)}} m/s"/>
  <route from="often" to="keep"/>
  <route from="down" to="tell"/>
</blueprint>
```

**Only every third time.** The counter counts along. % is the remainder of a division: at 3, 6 and 9 it is 0, and only then the filter lets it pass.

```xml
<blueprint format="hoplab-blueprint/0.1" name="Only every third time">
  <step id="often" use="timer" value="1"/>
  <step id="count" use="count" name="n"/>
  <step id="tell" use="message" text="Number {{var.n}}"/>
  <route from="often" to="count"/>
  <route from="count" to="tell" filter="var.n % 3 = 0"/>
</blueprint>
```

**Smooth a restless value.** The numeric aggregator collects all the time and sums up the last seconds: as average, median, change per second and more.

```xml
<blueprint format="hoplab-blueprint/0.1" name="Smooth a restless value">
  <step id="often" use="timer" value="2"/>
  <step id="calm" use="aggregate" expr="load" mode="average" value="2" name="mean"/>
  <step id="tell" use="message" text="{{round(var.mean; 2)}} g on average"/>
  <route from="often" to="calm"/>
  <route from="calm" to="tell"/>
</blueprint>
```

**Measure the hardest knock of the landing.** The same aggregator with Largest: at the event Landed it looks back 3 seconds.

```xml
<blueprint format="hoplab-blueprint/0.1" name="Measure the hardest knock of the landing">
  <step id="down" use="phase" event="DONE"/>
  <step id="hit" use="aggregate" expr="load" mode="max" value="3" name="hit"/>
  <step id="tell" use="message" text="Knock {{round(var.hit; 1)}} g"/>
  <route from="down" to="hit"/>
  <route from="hit" to="tell"/>
</blueprint>
```

**React to a change.** Starts as soon as the rocket is 10 m below its top. As long as var.peak is empty the condition is false, so it does not start too early.

```xml
<blueprint format="hoplab-blueprint/0.1" name="React to a change">
  <step id="top" use="phase" event="FALL"/>
  <step id="keep" use="set" name="peak" expr="height"/>
  <step id="below" use="when" expr="var.peak - height &gt; 10"/>
  <step id="tell" use="message" text="10 m below the top"/>
  <route from="top" to="keep"/>
  <route from="below" to="tell"/>
</blueprint>
```

**Use another value if one is missing.** The range sensor sees only about 8 m, higher up its value is empty. ifempty takes the calculated height then.

```xml
<blueprint format="hoplab-blueprint/0.1" name="Use another value if one is missing">
  <step id="often" use="timer" value="1"/>
  <step id="tell" use="message" text="{{round(ifempty(range; height); 1)}} m above the ground"/>
  <route from="often" to="tell"/>
</blueprint>
```

## Limits

At most 60 steps, 20 variables, 4 switched outputs, 200 characters for a formula. The program runs 20 times a second. Values and `when` are only watched during the flight, from ignition to touchdown. Text and level messages share a slow radio link: a few per second at most, use `limit` for more.
