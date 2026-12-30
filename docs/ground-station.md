# Ground station

Everything a team wants to see and set around a flight, in one page of windows. Everybody arranges their own: the launch director sees the state and the countdown, somebody else the battery, a third person the map to find the rocket.

![Ground station with numbers, 3D view, map, events and curves of a recorded flight](images/station.png)

**Tested so far:** with simulated flights, with the original ArduPilot 4.7.3 program running on a computer (also with 10 % lost packets) and with its recordings. Over the Wi-Fi of a real ESP32-S2 with DroneBridge, on a desk, all 1369 settings took 6 s to read, changing one less than 0.1 s, and recordings came from the memory card at about 8 kB/s while the live values went on. A real flight controller (OddityRC H743) has been connected over USB, on a desk and without other devices. **No real rocket has been connected yet.**

## Windows

| Window | Shows |
|---|---|
| Numbers | chosen values, large |
| Curves | chosen values over time. Values with the same unit share a chart |
| Map | flight path from above in metres, distance and direction from the pad, last position as a link for a map app |
| 3D view | the rocket in its attitude |
| Events | flight phases and messages. In a recording, click a time to jump there |
| Health | reception, sensors, GPS, battery, objections of the flight controller. It helps to find faults, it is no clearance to launch |
| All values | everything the rocket sends, under the names of ArduPilot |
| Settings | read, search, change, save and compare the settings of the flight controller |
| Calibration | gyroscope, accelerometer, level, compass |

Drag a window by its title, change its size at the corner. With the keyboard: select the title, then arrow keys, with Shift for the size.

**Live values glide:** by radio the measurements arrive a few to 25 times a second, in small bursts. Numbers, curves, map and 3D view therefore run evenly from one measurement to the next, a fraction of a second behind, for slow values up to a second. Nothing is made up: if no data arrives they stop, and after 3 s the number turns grey. Recordings keep exactly what arrived.

**Data quality** is always in view above the windows, whatever you have arranged:

| Shown | Means |
|---|---|
| good | at least 95 % of the messages arrive |
| with gaps | 80 to 95 % |
| poor | less than 80 %, or the rocket does not hear you |
| no signal | nothing for 3 s, in flight for 1.5 s. The time of the last message is next to it |

The share comes from the numbers the flight controller gives its messages. In a recording the display shows the quality at the moment you are looking at. "Data that arrived", "Messages per second" and "Longest pause of the radio" can also be chosen as numbers and curves, for example to see after a range test where the link got worse. A recording from the memory card has no radio in between, and HopLab says so.

**Yours and the team's:** changes to an arrangement are only yours and stay in your browser. **Share with the team** hands it to everybody in the project under a name, for example "Launch director". Whoever changes it then changes their own copy.

## Recordings

Every flight is recorded by itself, simulated or real, with everything the rocket sent. The format is `.tlog`, which Mission Planner and QGroundControl read too.

- **Play:** open **Recorded flights** and choose one. All windows show the same moment. Drag across a curve to enlarge a section.
- **Open files** from elsewhere: `.tlog` and the `.bin` files ArduPilot writes on the memory card. The latter have far more data and also the settings of that flight.
- **Load from the memory card** of a connected rocket. By radio this takes minutes, over USB it is faster.
- The last 20 simulated flights are kept. Those with a note, and all real ones, stay until somebody deletes them. They are in the folder `flights` next to the projects.

Recordings contain the position of the launch site. Think of that before you publish one.

## Settings and calibration

Both work with ArduPilot on USB or Wi-Fi, need launch control in the project, and **are locked while the motors are armed**. HopLab cannot arm, launch or turn a motor from here. Still: propellers off, solid motor out.

**Compare with the HopLab plan** shows where the flight controller differs from the [wiring plan](build-plan.md) of this project and takes over the values if you want. Some settings only appear after others were changed and the flight controller was restarted: compare again then. Save the settings as a file before you change many.

The explanations of the settings come from ArduPilot and are in English.

## Street map

The map works without internet. **Street map** puts pictures of [OpenStreetMap](https://www.openstreetmap.org/copyright) under it. They are loaded only when you switch it on, because the request tells their server where the launch site is. HopLab keeps them for 30 days and uses old ones when there is no internet, so look at the launch site at home before you go.

## Motor check

**Set-up**, window **Motor check**. Turns each motor for 2 seconds at 5 % throttle, one at a time or all four in a row. You look, and tell HopLab whether the right motor turned the right way.

| Motor | Arm | Direction, seen from above |
|---|---|---|
| 1 | right | counter-clockwise |
| 2 | left | counter-clockwise |
| 3 | front, the side with the USB socket | clockwise |
| 4 | back | clockwise |

- **All propellers off, always.** HopLab cannot see them. With propellers, motors only turn on the [thrust stand](thrust-stand.md).
- Wrong way round: battery off, swap any two of the three wires of this motor.
- Nothing moves at 5 %: take 7 or 10 %. More is not possible here.
- A motor beeps although nothing runs: many motor controllers do that after about ten minutes without use, so that you find a lost model. Unplug the battery.
- It needs the flight battery and the HopLab settings on the flight controller. Only the computer that connected the rocket can start it, everybody can stop it.
- Tried on one real rocket (30 December 2026, over Wi-Fi): all four motors turned at 5 %, and the last one stopped by itself when the page went away.
- It stops by itself when the page is closed or hidden, when the flight controller no longer answers, or when a motor draws 3 A more than at rest. If HopLab dies, the flight controller stops the motor within a second.

## Pressures and valves

With the throttled engine the windows also show thrust, tank and chamber pressure, valve and nozzle. For now these values come from the simulation. A real test stand can send the same names as MAVLink `NAMED_VALUE_FLOAT`:

| Name | Unit | | Name | Unit |
|---|---|---|---|---|
| `ENG_THRUST` | N | | `ENG_VALVE` | % open |
| `ENG_TANK` | bar | | `ENG_SWING` | degrees |
| `ENG_CHAMBR` | bar | | `ENG_X`, `ENG_Y` | degrees, nozzle about both axes |

HopLab only shows them. It does not switch valves.

## Not there yet

Missions and joystick control are left out on purpose. Motors only turn on the [thrust stand](thrust-stand.md) and in the motor check above. Signal strength of the radio is open. [Tell us](https://github.com/JonathanHuettmann/hoplab/issues/new/choose) what your team misses.

The ideas for this page came from ground stations such as Mission Planner, QGroundControl and [nadir](https://github.com/tudsat-rocket/nadir). The code is our own.
