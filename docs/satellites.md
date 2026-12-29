# Small satellites on board

Test your student satellite on a short flight before the big one: sensors, radio, power, vibration and landing. The satellite stays in the bay and comes back with the rocket, so you can fly it again on the same day. The [kilometre rocket](kilometre-rocket.md) goes further: it lets the satellite out near 1 km, and the satellite comes down under its own parachute.

**Simulated only.** Neither the bay nor a satellite has flown.

## What fits

| Type | Size and mass | Fits? |
|---|---|---|
| **CanSat** | [115 mm high, 66 mm wide](https://www.esa.int/SPECIALS/CanSat/SEMFTUCKP6G_2.html), [300 to 350 g](https://www.esa.int/Education/CanSat/What_is_a_CanSat) | Yes, in the tall bay. Antennas, parachute and anything outside the can need extra room |
| **PocketQube 1P** | [50 x 50 x 50 mm, back plate 58 x 64 mm, up to 250 g](https://static1.squarespace.com/static/53d7dcdce4b07a1cdbbc08a4/t/5b34c395352f5303fcec6f45/1530184648111/PocketQube+Standard+issue+1+-+Published.pdf) | **No.** Its corners are 71 mm apart, the bay has 68 mm. Its boards fit without the frame if they are smaller than 60 mm across |
| **CubeSat 1U** | 100 mm cube | No |

Sizes are from the sources above. Check the current rules of your competition.

## How

1. In **Build** add "Can satellite (CanSat)". HopLab switches to the tall bay: 118 mm high, up to 350 g
2. Click the satellite and enter the mass you weighed
3. **Test flight** flies it in wind and with failures, **Make** writes the longer bay as an STL file
4. Put 1 mm of foam around the can, the bay leaves 1 mm on each side

On the command line: `hoplab sim -n 30 -motor e20 -tall-bay -payload 350`

The satellite needs its own battery and stores its own data. To combine it with flight data, compare the times, or connect it like any [payload](part-format.md): one serial line in and out, 5 V.

## Results, 29 December 2026, simulated

350 g in the tall bay, mean wind up to 6 m/s plus gusts.

| Motors | Peak height, median | Landed |
|---|---|---|
| 1 x Klima D9-P | 25 m | 60 of 60 |
| 1 x AeroTech E20W | 47 m | 60 of 60 |
| 2 x D9-P together | 58 m | 59 of 60, 1 under the parachute |
| 2 + 2 x D9-P in series | 138 m | 60 of 60 |

Touchdown at about 0.5 m/s. With failures, E20W motor, 12 flights each: motor does not ignite, ignites late, range sensor stuck, battery with 25 % less thrust and one propeller lost all end safely (under the parachute at 6.2 m/s instead of 5.4). **GPS lost: 9 of 12 land gently, 3 touch down hard** at up to 1 m/s.

The heights are lower than in version 0.10: the simulation now includes the drag of legs, arms and motors. The rocket also falls slower and more upright, so two pairs in a row land as well, before that 12 of 60 ended under the parachute.

## Somebody who has done it by hand

[I Built a Self Landing Satellite](https://youtu.be/7yVFZn87TkY) by I Build Stuff shows a CanSat that turns into a small quadcopter. It was launched on a rocket to about 1 km. Four arms with propellers lie folded in the can and open when a tiny linear servo pulls the latch. What we take from it:

- **A pilot flew it down.** A landing on its own with ArduPilot and GPS was the first plan, but the team did not get a matching flight controller in time. That gap is where HopLab could help
- **The end is the hard part**, as with our rocket: the ground came too late into view and it hit hard. One arm bent, the rest was fine
- **Friction** almost kept the arms shut: screws rubbed on the walls. Test the latch in the closed can
- **Heat:** an hour in the closed rocket overheated the video transmitter, a small fan saved the flight

A can with folding arms as a vehicle of its own, first in simulation, would be a great project. It is on the list below.

## Open questions

- A wider bay for PocketQubes: needs a cone between bay and body, and its drag has to go into the simulation
- A satellite with folding propeller arms that lands by itself, see above
- A telemetry relay: the satellite's radio messages in HopLab's live view

Ideas and plans are welcome in the [discussion on GitHub](https://github.com/JonathanHuettmann/hoplab/issues/2).
