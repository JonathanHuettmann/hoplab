# Thrust stand

Measures what one propeller really pulls. HopLab assumes 1100 g for the standard drive, and every simulated landing rests on that number.

**Status:** designed and checked on the computer only. Nobody has printed or used it yet. The page in HopLab that turns the motor is tested with the original ArduPilot program on a computer, **not with a real flight controller or motor**. Do the first run without a propeller. The load cell shows almost nothing then, but you see that the right motor turns and that it stops.

![The stand from both sides: printed parts orange, load cell grey, arm black, the area of the propeller blue](images/thrust-stand.png)

The propeller pulls to the front, the load cell bends by a fraction of a millimetre and HopLab shows newtons. The arm and the motor plate are those of the rocket. So the arm disturbs the air just as it will in flight, and the result is the thrust the rocket gets.

## Parts

Print files: [thrust-stand.zip](../web/public/thrust-stand.zip), also in HopLab under **Measure**. PETG, 5 walls, 50 % infill, no supports.

| Count | Part | |
|---|---|---|
| 1 | `thrust-stand-base` | printed, 170 x 110 x 34 mm |
| 1 | `thrust-stand-clamp` | printed, 65 x 32 x 40 mm |
| 1 | `motor-plate` | printed, the same as in the rocket |
| 1 | propeller arm of the rocket | square carbon tube 10 x 10 x 1 mm, 83 mm long |
| 1 | load cell 5 kg with HX711 | [Joy-IT SEN-HX711-05R2](https://www.reichelt.de/de/de/shop/produkt/entwicklerboards_-_waegezelle_5_kg_hx711-444850): 75 x 12.7 x 12.7 mm, four M4 holes 5.5 and 15.5 mm from the ends. Others of the same shape fit |
| 1 | [sensor board](sensor-board.md) QT Py RP2040 | |
| 6 + 1 | M3 x 30 and M3 x 20 screws with lock nuts | 4 for the load cell, 2 for the clamp, 1 for the motor plate. The M3 screws go through the M4 threads |
| 4 | M3 x 8 | for the motor. Longer ones can touch the winding |
| 2 | screw clamps | hold the base on the table |

## Put it together

1. Screw the **load cell** to the front of the base. The end where the cable comes out points down. Only the two ends touch plastic, the middle has to stay free.
2. Screw the **clamp** to the front of the upper end. There is a gap of 1 mm between the load cell and the block above it. Keep it free.
3. Fix the motor plate to the arm and the motor to the plate, as in the rocket. The wires run inside the arm.
4. Push the arm into the clamp down to the stop, wires out at the back, the motor facing forward. Tighten the two screws at the back until the arm no longer moves.
5. Leave a loose loop in the motor wires and tape them to the **base**. A tight cable pulls along and falsifies the measurement.
6. Connect the load cell to the HX711: red to E+, black to E-, white to A-, green to A+. These are the usual colours, check the print on your board.
7. Connect the HX711 to the QT Py: VCC to 3V, GND to GND, DT to A2, SCK to A3.

**No propeller yet.**

## Calibrate

You need a known weight of about 1 kg. A full 1 litre bottle does, weigh it on a kitchen scale.

1. Clamp the base **upright** to a table leg or the edge of a shelf, so that the motor faces straight **down**.
2. Plug in the sensor board. The load of the first second counts as zero, so hang nothing on it yet.
3. In **Measure** choose the USB port and add the HX711 under "Sensor missing?".
4. Hang the bottle on the motor shaft with a loop of string. Put the propeller nut on, so that the loop cannot slip off.
5. Enter the weight, wait until the value is steady, press "Apply".
6. Take the bottle off: the value has to return to 0 N, within 0.05 N. Hang it on again: 1000 g are 9.81 N.
7. Check with a second weight, for example half a bottle. If it is off by more than 2 %, something touches the load cell or the cable pulls.

Then clamp the base flat on the table, unplug the sensor board and plug it in again. Now zero is right for this position. HopLab still knows the calibration.

## Before a propeller goes on

A 5 inch propeller at full power cuts deep and throws splinters far.

- Safety glasses for everybody. Hair, sleeves and cables away.
- Nobody stands **beside** the propeller, in the plane it turns in. That is where splinters go. Put a thick board on both sides.
- Stay 3 m behind the stand. A long USB cable or a computer that is controlled from another one helps.
- Two clamps on the base, 1 m of free space in front and behind, nothing loose on the table.
- One person has the only job of pulling the battery. The plug has to be within reach without passing the propeller.
- **The battery is the last thing you connect and the first you disconnect.** Hands on the propeller only without battery.
- Check first without propeller that the motor turns the right way. The air has to blow over the arm to the back.

## Measure

Open **Measure > Thrust stand**. Connect the sensor board there and the flight controller in the **Ground station** as a real rocket, by USB or Wi-Fi. The HopLab settings have to be on the flight controller, the page tells you if they are not.

1. Choose the motor output and tick off the list for safety.
2. Connect the battery. The page shows its voltage and whether it fits the project.
3. **Hold the button.** The motor turns only while you hold it.

One run takes 33 seconds: zero, then 30, 40, 50, 60, 70, 85 and 100 % throttle without a break, then zero again. Each step has 1.5 seconds to settle and 2.5 seconds of measuring. HopLab notes thrust, its spread, battery voltage and current. Do three runs with a full battery each. The motor gets hot, touch it after each run with the battery disconnected: if you cannot keep a finger on it, wait.

| Result at 100 % | Meaning |
|---|---|
| 900 g or more under load | enough for the standard rocket |
| less than 900 g | do not fly. Other propeller, other motor or a lighter rocket |

Choose the complete runs and press **Use for the rocket**. HopLab makes a [propeller drive](part-format.md#propeller-drive) with `"estimate": false` from their mean and puts it into the project. From then on it calculates and simulates with measured thrust, so do the test flights again. Every run stays on the computer as a JSON file with raw data.

### What stops the motor

| What happens | Motor stops |
|---|---|
| button released, page hidden or closed | at once, after 0.6 s if the browser says nothing |
| anybody in the team presses "Stop the motor" | at once |
| HopLab crashes, USB or Wi-Fi fails | within about 1 s, the flight controller does it by itself |
| load cell or flight controller silent | after 1 s |
| battery below 3 V per cell | at once |
| more than 40 N, or force in the wrong direction | at once, the direction is checked in the first step |

Only the computer that connected the flight controller can start. **None of this replaces the person at the battery plug.** A motor controller can fail too.

What the stand does not show: the loss of thrust when the rocket falls through its own air stream, and how fast the thrust follows the throttle. The load cell delivers about 10 values per second, too slow for that.

## Change it

Both parts are in [`web/src/make/stand.ts`](../web/src/make/stand.ts). `node test/stand.test.mjs --write` in `web` checks that nothing touches and writes the print files again.
