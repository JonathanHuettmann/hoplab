# The kilometre rocket

A design that takes a can satellite to about 1 km, lets it out there and comes back to the launch point by itself. In **Build** choose "Kilometre".

**Simulated only.** Nobody has built this rocket. Masses are estimates, the air is a simplified model. HopLab refuses to launch it on real hardware. Motors of this size need a licence in many countries, and every flight needs a permit.

## How it flies

| Phase | What happens |
|---|---|
| **Climb** | The bought solid motor burns for about 2 s. Arms, propellers and legs lie along the body, four fins keep the rocket straight. The propellers cannot turn yet |
| **Release** | Just before the top, at 14 m/s, a spring pushes the satellite out through a **hatch in the side**. The rocket is still steady on its fins and the propellers are folded, so there is nothing the satellite could hit |
| **Unfold** | Half a second later the arms open. The propellers turn the rocket upright, the air stops its sideways speed |
| **Guided fall** | The rocket lies down across the air and falls at about 11 m/s in the median flight. Its long side is the brake, so the propellers need little energy: they hold the angle and push towards the launch point |
| **Standing up** | At 130 m the rocket turns upright and opens its legs |
| **Landing** | It comes down at 7 m/s, brakes a few metres above the ground and lands at about 0.5 m/s |

**Does the nose come off?** No. It stays on the rocket, and so does the hatch, on its hinge. The satellite lands separately under its own parachute, often several hundred metres away, wherever the wind takes it. If the hatch jams, the rocket lands with the satellite on board.

The emergency parachute sits between arms and bay. It opens by itself if an arm or a leg does not open, if the rocket spins, falls too fast or loses its position.

## The design

| | |
|---|---|
| Size | 1.90 m high, body 98 mm |
| Lift-off mass | 3.7 kg with a satellite of 330 g |
| Motor | Cesaroni J453, 38 mm. Four weaker 38 mm motors are in the library, for lower flights |
| Propellers | four 5 inch drives on folding arms, thrust 2.5 times the weight when landing |
| Battery | 6S, 1480 mAh, 33 Wh |
| Payload bay | 160 mm high, up to 450 g, one satellite |
| Launch rail | 3 m. The rocket leaves it at about 30 m/s |

## Results, 25 December 2026, simulated

60 flights with random wind up to 6 m/s at the ground, stronger higher up, gusts, sensor errors and manufacturing spread:

| | Median | Range |
|---|---|---|
| **Landed by itself** | **59 of 60** | 1 under the parachute |
| Peak height | 985 m | 713 to 1174 m |
| Touchdown | 0.54 m/s | from 0.49 m/s |
| Distance to the launch point | 0.2 m | the one under the parachute: 441 m |
| Energy | 18 Wh | 13 to 25 Wh |
| Satellite touches down | 7.6 m/s, 590 m away | 66 to 1124 m away |
| Closest distance between satellite and rocket | 10 m | from 6 m |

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
- The hatch: does it open reliably in the slipstream?
- A wind tunnel, or a car with a long pole, for a body lying across the air
