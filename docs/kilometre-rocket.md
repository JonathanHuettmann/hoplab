# The kilometre rocket

A design that takes a can satellite to about 1 km, lets it out there and comes back to the launch point by itself. In **Build** choose "Kilometre".

**Simulated only.** Nobody has built this rocket. Masses are estimates, the air is a simplified model. HopLab refuses to launch it on real hardware. Motors of this size need a licence in many countries, and every flight needs a permit.

![The kilometre rocket on its launch tower in HopLab, the landing point beside it](images/launch-tower.png)

## How it flies

| Phase | What happens |
|---|---|
| **Climb** | The bought solid motor burns for about 2 s. Arms, propellers and legs lie along the body, a [launch tower](launch-tower.md) guides the rocket for the first metres, then four fins keep it straight. The propellers cannot turn yet |
| **Release** | Just before the top, at 14 m/s, and only if the barometer agrees ([why](flight-dynamics.md#never-trust-one-number)), a spring pushes the satellite out through a **hatch in the side**. The rocket is still steady on its fins and the propellers are folded, so there is nothing the satellite could hit |
| **Unfold** | Half a second later the arms open. The propellers turn the rocket upright, the air stops its sideways speed |
| **Guided fall** | The rocket lies down across the air and falls at about 11 m/s in the median flight. Its long side is the brake, so the propellers need little energy: they hold the angle and push towards the landing point |
| **Standing up** | At 130 m the rocket turns upright and opens its legs |
| **Landing** | It comes down at 7 m/s, brakes a few metres above the ground and lands at about 0.5 m/s, 10 m beside the tower |

**Does the nose come off?** No. It stays on the rocket, and so does the hatch, on its hinge. The satellite lands separately under its own parachute, often several hundred metres away, wherever the wind takes it. If the hatch jams, the rocket comes down under its emergency parachute with the satellite on board.

The emergency parachute sits between arms and bay. It opens by itself if an arm or a leg does not open, if the rocket spins, falls too fast or loses its position. Nobody steers under the parachute: the wind decides where the rocket lands, and in still air it can come down on the tower.

## The design

| | |
|---|---|
| Size | 1.90 m high, body 98 mm |
| Lift-off mass | 3.7 kg with a satellite of 330 g |
| Motor | Cesaroni J453, 38 mm. More 38 mm motors are in the library, most of them for lower flights |
| Propellers | four 5 inch drives on folding arms, thrust 2.5 times the weight when landing |
| Battery | 6S, 1480 mAh, 33 Wh |
| Payload bay | 160 mm high, up to 450 g, one satellite |
| Launch tower | guides it for 2.2 m. The rocket leaves it at about 25 m/s |
| Cameras | [two behind the nose](cameras.md), one looks down and films the release |

## The bay with its hatch

The only part of this rocket you can build today. **Make** has the files to print, a shopping list and a guide in 9 steps. Nobody has printed it yet.

- **Release:** the flight program moves output S7 from 1000 to 2000 µs. A small servo below the floor pulls a steel pin down by 13 mm. It holds the free edge of the hatch.
- **Push:** two springs with about 50 N together push the satellite against the hatch. It swings open by up to 97° and stays on its hinge.
- **Speed:** we calculate with 1.5 m/s, as if 40 % of the energy of the springs were lost. Nobody has measured it.
- **Mass:** 185 g with servo, springs and pins, 149 g of it printed in PETG. ASA saves about 20 g.

**Grams at the top matter.** The first version of this bay weighed 235 g. With it 11 of 60 flights ended under the parachute: the rocket tipped nose down in the fall. The bay became lighter, and the battery moved 6 cm down, to right above the motor. How fast the satellite leaves made no difference, 1.5 or 2.2 m/s.

**Grams in the tail help.** The empty motor keeps the tail down in the fall. We flew 8 times each with 24 motors: with cases above 240 g 95 of 104 flights landed, with light ones (127 to 212 g) 39 of 64, with the lightest 2 of 8. HopLab warns when the centre of gravity of the empty rocket lies above 912 mm.

**Before you trust it,** lessons from a [camera ejector by BPS.space](https://www.youtube.com/watch?v=G61T-5d9jiA) that jammed many times:

1. The springs have to push through the centre of gravity of the satellite. Balance the satellite on an edge and mark the point. More than a few millimetres beside it, and it turns while leaving.
2. Few, smooth contacts. The last thing the satellite touches gives it a spin. A little dry lubricant on the ribs, no grease.
3. Test with a dummy of the same mass and balance, not with the satellite. Film it in slow motion, and repeat it lying, standing and upside down.
4. A door is one more thing that can fail. That is why the hatch failing to open has its own failure test: the rocket then comes down under its parachute with the satellite on board.

`npm test` checks that nothing collides, that the pin holds and frees the hatch, and that the satellite gets out past every edge. It knows nothing about friction, bending, vibration and wind.

## Results, 26 December 2026, simulated

60 flights with random wind up to 6 m/s at the ground, stronger higher up, gusts, sensor errors and manufacturing spread:

| | Median | Range |
|---|---|---|
| **Landed by itself** | **59 of 60** | one came down on its launch tower |
| Peak height | 1003 m | 867 to 1210 m |
| Touchdown | 0.53 m/s | 0.49 to 0.56 m/s |
| Distance to the landing point | 0.2 m | up to 1.3 m |
| Energy | 19 Wh | up to 26 Wh |
| Satellite touches down | 7.7 m/s, 460 m away | 32 to 957 m away |
| Closest distance between satellite and rocket | 6.8 m | from 4.7 m |

The three [ready-made kilometre rockets](ready-made-rockets.md) carry cameras too. With wind up to 4 m/s, 116 of their 120 flights landed, 4 ended under the parachute.

**This depends on a straight motor.** We assume that the thrust points 0.25° away from the axis (standard deviation in each direction), and nobody has measured it. With 0.5° only 32 of 40 flights landed, the other 8 came down under the parachute. The reason: a crooked motor tilts the climb, the rocket is then fast sideways at the top, and above roughly 20 m/s its fins hold it like an arrow. The propellers are too weak to turn it upright against that. More in [launch tower](launch-tower.md#does-the-tower-make-launches-cleaner).

Failures, 8 flights each:

| Failure | Result |
|---|---|
| Solid motor does not ignite | stays on the rail, 8 of 8 |
| Motor ignites 3 s late | landed 8 of 8 |
| Range sensor stuck | landed 8 of 8 |
| Battery with 25 % less thrust | landed 6 of 8, 2 under the parachute |
| Hatch jams, the satellite stays on board | parachute 8 of 8 |
| An arm or a leg does not unfold, a propeller fails, GPS is lost during the fall | parachute 8 of 8 each |

With the satellite still on board the rocket is too heavy at the top to fall across the air and tumbles, so the parachute comes out. The same happens with other payload that stays on board: from about 60 g it often ended under the parachute.

Repeat it: `hoplab sim -high -n 60` and `hoplab sim -high -n 8 -faults`.

## What the simulation leaves out

- The wake of the rocket, and what the satellite does in the first moments after the hatch
- Flutter and bending of arms and fins at more than 200 m/s
- Icing, clouds, thermals
- The real drag of a body with folded arms and legs. Wrong by 20 %, the peak height moves by many tens of metres
- Radio: live data over a kilometre need better antennas than the Wi-Fi of today

## Where help is welcome

- A look at the numbers with OpenRocket or RASAero: drag, stability, flutter
- Folding arms: hinge, latch and a switch that reports "open"
- The [bay with its hatch](#the-bay-with-its-hatch): print it, load it, open it 20 times on the ground, and tell us how fast the satellite comes out. Does it open reliably in the slipstream?
- A wind tunnel, or a car with a long pole, for a body lying across the air
