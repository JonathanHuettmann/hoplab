# Launch tower

A tower made of stage truss for the [kilometre rocket](kilometre-rocket.md). Truss is strong, straight, quick to set up, and every company for events rents it out.

**A concept. Not built, not tested.** Have somebody who is qualified for truss and ballast check it before you set it up, and somebody qualified for rockets before you launch from it.

![Drawing of the launch tower with sizes, seen from the side and from above](launch-tower/tower.svg)

The small rocket needs no tower: its propellers run before the solid motor fires and steer it from the first centimetre. In 30 simulated launches on one Klima D9-P it was 13 cm beside its line without a rail and 3 cm with a rail of 1 m. All 30 landed either way.

## Why a carriage

A rail right at the body, as usual for model rockets, does not work here: folded legs and arms lie along the body and would hit it. So the rail stands 200 mm away from the axis of the rocket. A **carriage** of about 0.5 kg holds the body with two rings, at 815 and 1390 mm, slides up with it, opens at the end of the rail and stays on the tower.

This is the part that needs the most work: it has to open at 25 m/s, always, and on both rings at once.

## Does the tower make launches cleaner?

Yes, but a straight motor does more. 300 calculated climbs per row with a can satellite, wind and manufacturing spread as in the test flights. Medians, in brackets the range of 80 % of the climbs:

| | Leaves the rail at | Largest tilt in the first 2.5 s | Sideways at the top |
|---|---|---|---|
| Guided for 1 m | 17 m/s | 9° (4-16) | 8 m/s |
| **Guided for 2.2 m, our tower** | **25 m/s** | **7° (3-14)** | **6 m/s** |
| Guided for 3 m | 29 m/s | 7° (3-12) | 6 m/s |
| Guided for 4 m | 33 m/s | 6° (3-12) | 5 m/s |
| Guided for 6 m | 40 m/s | 6° (2-10) | 5 m/s |
| 2.2 m, no wind | 25 m/s | 7° (3-13) | 6 m/s |
| 2.2 m, wind up to 8 m/s | 25 m/s | 9° (4-16) | 6 m/s |
| 2.2 m, tower exactly plumb | 25 m/s | 8° (3-14) | 7 m/s |
| **2.2 m, motor twice as crooked** | 25 m/s | **14° (6-25)** | **13 m/s** |
| 2.2 m, motor perfectly straight | 25 m/s | 3° (1-5) | 1 m/s |

The model assumes that the thrust points 0.25° away from the axis and 1 mm beside it (standard deviation, each in two directions). **That is an assumption, nobody has measured it**, and it decides more than wind and tower together. For the small rocket we assume 0.5°, but its motor is only 7 cm long. The motor of the kilometre rocket is more than five times as long and held at both ends. So its mount deserves the care: long, stiff, and checked on a flat table before every flight.

Sideways speed at the top matters because the rocket has to lose it before it can fall in a controlled way. Most flights that end under the parachute were too fast sideways.

Repeat it: `HOPLAB_TOWER=300 go test -run TowerStudy -v ./internal/sim`

## Parts

| | |
|---|---|
| Truss | 2 x 2 m square truss, 290 mm, such as Prolyte [H30V](https://prolyte.com/products/aluminium-truss/square-truss/h30v-l100-square-30-length-100-cm): 12.9 kg each, with couplers |
| Base | steel plate 800 x 800 mm with couplers, about 36 kg |
| Ballast | at least 100 kg on the plate, sandbags or concrete |
| Guys | 3 ropes from 3.2 m height to ground anchors, 120° apart |
| Rail | aluminium profile 40 x 40 mm, 3.5 m, on four brackets |
| Carriage | see above, still to be designed |
| Flame deflector | steel sheet, 3 mm, slanted. It turns the exhaust away from the truss |
| End stop | rubber buffer and a steel stop that can take the carriage |

The rocket stands beside the tower, not on it: the plate must not be in the exhaust.

## How firmly it stands

How many times stronger the weight is than the wind that tips the tower over its plate, without guys:

| Tower | Ballast | 8 m/s | 15 m/s | 20 m/s |
|---|---|---|---|---|
| 3 m | none | 3.6 | 1.0 | 0.6 |
| 3 m | 100 kg | 10.3 | 2.9 | 1.6 |
| 4 m | none | 2.3 | 0.6 | 0.4 |
| **4 m** | **100 kg** | **6.0** | **1.7** | **1.0** |
| 4 m | 200 kg | 9.7 | 2.8 | 1.6 |

Below 1 it falls over. So: at least 100 kg **and** guys, and lay it down when the wind goes beyond 8 m/s. We do not launch then anyway. The numbers come from [`draw.py`](launch-tower/draw.py), a rough calculation that does not replace a structural check.

## Launching from it

- Set it up with a spirit level, in both directions. In HopLab the tower may be 0.5° out of plumb
- **The rocket lands 10 m beside the tower**, so that it does not come down on it. In **Build**, "Launch tower" sets the direction. Choose the side where nobody stands, and keep the guys out of it
- Everybody stays away as far as the rules for the motor say, not as far as the tower is high
- The igniter cable runs along the tower and is plugged in last, see [launch](launch.md)

## The same truss for other tests

| Test | Setup |
|---|---|
| Thrust bench | One piece of truss, upright on the plate. The rocket hangs in it and pulls on a load cell, read by the [sensor lab](measure.md) |
| Hover on a tether | A gate of two uprights and a crossbar. A rope from the crossbar catches the rocket. The feet stay in the air, so it cannot tip over |

Both come before any launch, and both need the propellers behind a net or a sheet of polycarbonate.

## Where the idea comes from

Student teams at EuRoC launch from much larger towers. The team of TU Graz uses four 3 m pieces of truss on three weighted feet, guyed, raised with a winch and leaning at 84° ([technical report, page 59](https://astg.at/documents/harpia_technical_report.pdf)). We are not connected with them.
