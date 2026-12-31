# Measure without a rocket

**Measure** turns HopLab into a small data logger: one board, one or more sensors, live curves, recordings and files that every program can read. You need no rocket and no project for it.

**Status:** tested with a simulated board, and with the finished program of the sensor board in a chip emulator. A real QT Py with a BMP580 delivers its values over USB since 31 December 2026, and lifting it from the floor to head height shows in the pressure as expected. Long recordings with real sensors are still to come.

## Start

1. Get a [sensor board](sensor-board.md) (Adafruit QT Py RP2040), a sensor from the [library](part-library.md) and a STEMMA QT / Qwiic cable.
2. Hold BOOT, plug the board in, copy `sensor-board-qtpy.uf2` onto the drive that appears. Measure offers the file.
3. Choose the USB port in Measure. The board has to be plugged into the computer HopLab runs on.

No hardware yet? "Try it without hardware" connects a simulated board. Its values are invented, and recordings of it say so.

## Live

- One curve for each value, 30 seconds to 10 minutes. The scale follows the values, so look at the numbers on the axis: a lively curve can be a tiny change.
- Open a sensor on the left to change how often it measures.
- "Sensor missing?" adds sensors the board cannot recognise by itself: HX711, MAX31855, MAX31865, SPH0645, GPS PA1616D and ADXL375. From then on the board reads exactly the listed sensors, until you press "Detect automatically".
- **Load cells** need one known weight. Leave the cell empty when the board starts, because that load counts as zero. Then put the weight on, enter its mass and press "Apply".
- If the cable comes loose, HopLab reconnects and sends the settings again.

## Record

- A recording runs on the HopLab computer. You can close the browser. It ends when somebody stops it, when HopLab is closed, or at 300 MB, which is about 5 million values.
- "Mark" notes what is happening at this moment. Changed settings and lost connections are noted by themselves.
- In the finished recording, drag across a section to enlarge it. The table then shows mean, lowest, highest, standard deviation and count of that section. They always count every value, also when a long curve is drawn in reduced form.
- After a power failure the values up to about the last second are kept.
- In a [team](team.md) everybody sees the same board and all recordings, and anybody can start, stop and remove. Removed recordings move to the folder `removed-measurements` in the settings folder.

## Your own board

You are not tied to our board. Any device with a serial port at 115200 baud works if it prints lines like these, for example from an Arduino:

```
temp=21.5
temp=21.5 hum=48
co2.ppm=415
```

Names start with a letter and contain letters, digits and `_`, with one optional dot. Lines that start with `#` are ignored. Names and units appear only for values of the part library. Up to 64 different values.

## Format of a recording

"Everything as ZIP" contains three files. On the HopLab computer the first two are in `measurements/<id>` in the settings folder.

**`data.csv`**, one row for each value, exactly as received:

```
time,seconds,channel,value,unit
2026-12-24T19:28:51.983Z,0.022,sht4x.temp,21.35,°C
```

`time` is UTC, `seconds` counts from the start of the recording and does not jump when the clock of the computer is set. The time is taken when the line arrives at the computer, so it is a few milliseconds late. `hoplab sensors -csv` writes the same format.

**`measurement.json`** describes it (`"format": "hoplab-measurement/0.1"`, a draft):

| Field | Meaning |
|---|---|
| `name`, `by`, `note` | what people wrote |
| `started`, `ended`, `seconds` | UTC, and the duration |
| `stopped` | why it ended, if nobody stopped it |
| `simulated` | true: invented values of the simulated board |
| `board`, `hoplab`, `sensors` | program of the board, version of HopLab, sensors at the start |
| `settings` | settings that were changed before the start, for example `"sht4x.interval": "0.5"` |
| `channels` | for each value: sensor, name, unit, count, lowest, highest, mean, standard deviation |
| `marks` | `t` in seconds, `text`, and `auto` for those HopLab wrote |

**`spreadsheet.csv`** has one column for each value, for Excel or LibreOffice. Values that arrived within 20 ms share a row. If HopLab is set to German, it has semicolons and decimal commas. Its time is that of the HopLab computer.

In Python:

```python
import pandas as pd
d = pd.read_csv("data.csv")
d[d.channel == "sht4x.temp"].plot(x="seconds", y="value")
```
