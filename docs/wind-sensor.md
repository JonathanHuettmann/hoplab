# Wind sensor

HopLab can read a wind sensor at the launch site. In **Ground station**, open "Connect a real rocket" and there "Connect a wind sensor". With a real rocket connected you find it in the checklist, below the points for the launch site. Without a sensor HopLab shows no wind. With one it shows speed, gusts and direction,
tells whether the wind is within the range of the test flights, and hands the wind to the test flights.
With a real rocket the wind is part of the flight data (CSV). All computers of a team see the same sensor.

No sensor at hand? `hoplab wind` pretends to be one.

## The format

One line of text about once a second:

```
wind=3.4 dir=270
```

| Value | Meaning |
|---|---|
| `wind` | speed in m/s, best averaged over 3 seconds |
| `dir` | optional: direction the wind comes from, in degrees. 0 is north, 90 is east |

| Connection | How |
|---|---|
| USB | serial port with 115200 baud, one line a second |
| Network | the sensor answers `http://<address>/wind` with one line. HopLab asks once a second |

Any board that can do one of the two works. Commercial sensors with the NMEA 0183 sentence `MWV` are read as well, if they send with
115200 baud. Their direction is relative to the housing, so point it north.

## Build one

You need an ESP32 board, a cup anemometer with a switch contact and, if you like, a wind vane. The
[SparkFun Weather Meter Kit](https://www.sparkfun.com/weather-meter-kit.html) has both. The
[example program](../examples/wind-sensor/wind-sensor/wind-sensor.ino) is written for it, the wiring is at the top of the file.
Other cup anemometers with a contact only need a different `MPS_PER_PULSE`.

Put the sensor on a pole **2 m above the ground**, away from cars, walls and people.

**Tested so far:** reading, display and simulation with a pretend sensor. The program compiles for the ESP32 but has not run with a real
anemometer yet.

## What HopLab makes of it

Wind gets stronger with height. HopLab estimates the wind in flight with the wind profile of its simulator: 2 m above the ground about half of
it is left. Strong gusts count like more wind. This is an estimate, the real profile depends on the landscape.

| Wind at flight height | Rating |
|---|---|
| up to 6 m/s | within the range of our test series: 100 of 100 simulated landings |
| 6-8 m/s | stronger, better wait |
| above 8 m/s | do not launch |

The rating is advice from simulated flights. It does not replace the rules of your launch site.
