# Staying upright: flight dynamics

What keeps the rocket straight on the way up, where it fails, and what we changed after flying it a few thousand times in the simulator. **Everything here is simulated.** The simulator treats the rocket as a stiff body, see [what it leaves out](#what-the-simulator-cannot-show).

## Three ways to steer

- **Propellers** push air down. The faster the rocket already moves through the air, the less they can add. The standard drive loses its grip at about 26 m/s, faster drives at 32 to 40 m/s.
- **Fins** do nothing on the pad and get stronger with the square of the speed.
- **Flaps on the fins** turn that strength into steering. They are an option for fast rockets, see [moving fins or tilting arms](#moving-fins-or-tilting-arms).

So the propellers have to rule at the start and the fins at high speed. In between, both have to want the same thing.

## Why fast rockets tipped over

With two E20 motors the standard rocket reaches 40 m/s. Only 2 of 12 flights landed. The rockets tipped over right after burnout, for two reasons:

1. The flight program kept steering back to the launch point. It leaned the rocket against the wind while the fins turned it into the wind. At that speed the fins won, with a swing.
2. The propellers were almost idle after burnout, so they could not damp the swing.

What did not help: more propeller thrust on the way up (6 of 12 landed instead of 9 with three D9), and faster propellers alone at 40 m/s (6 of 12). Up to about 35 m/s faster propellers are enough: three D9 with a Velox 2550 drive landed 20 of 20.

What helped, both together:

- **Larger fins:** 100 instead of 60 cm² for each pair. With 140 cm² it got worse again (8 of 12), the wind pushes too hard on them.
- **Let the fins lead:** above about 70 % of the speed the propellers can handle, the rocket follows its flight path (up to 25 degrees) instead of a place on the ground, and the propellers run at 60 % thrust only to damp. Below that speed it steers back to the launch point.

30 flights each with random wind up to 6 m/s, gusts, weight, thrust and sensor errors:

| Motors, large fins | Top speed | Peak height | Landed |
|---|---|---|---|
| 1 x F44 | 31 m/s | 77 m | 30 of 30 |
| 1 x F27 | 29 m/s | 95 m | 30 of 30 |
| 2 x E20 | 40 m/s | 124 m | 30 of 30 |
| 3 x D20 | 41 m/s | 118 m | 29 of 30 |
| 2 + 2 x E31 | 41 m/s | 197 m | 30 of 30 |
| 2 + 2 x E20 | 45 m/s | 254 m | 28 of 30 |

With failures, two E20 and 10 flights each: no ignition, late ignition, one dud motor, stuck range sensor, GPS loss and a lost propeller all end safely, some under the parachute. A weak battery was the exception, see [falling gently](#falling-gently).

Beyond 45 m/s it fails more often: three E20 at 56 m/s landed 14 of 20. Hard acceleration is a problem of its own: one F67 at 41 m/s landed 23 of 30, so we left that motor out of the library. HopLab therefore reports a problem above that speed and offers rockets that work instead, each with its height and speed. In **Build**, click a fin to change its size, or use one of the proposals.

## What the legs do to it

Until version 0.10.0 the simulator forgot the drag of the legs. Now every strut, damper, foot, arm and motor brakes at its own place, with textbook values for round and square rods. Nobody has measured it yet. Two things came out:

- **On the way up legs are harmless.** They sit at the tail and help to keep the nose up, like fins. They cost height: 12 to 20 % less, the most for the fastest rocket.
- **On the way down they lead.** Falling tail first, legs and fins want to turn the rocket around. The heavy CanSat trial tipped over in 6 of 40 flights with wind up to 6 m/s and came down under the parachute.

The rocket was leaning against the wind to stay above the launch point, so the air hit it from the side, and one propeller was already idling. Now it falls almost upright, starts to push at 7 m/s instead of 12, and flies back to the launch point while it brakes. 60 of 60 flights landed, tilted 38° at most.

It also measures while it falls: if less thrust arrives than it asked for, it brakes earlier and more gently, and flies back only when it is slow. With a battery that gives 25 % less thrust the CanSat trial landed 20 of 20. In 0.10.0 it was 9 of 20, even without the drag of the legs.

**Still weak: losing GPS.** If that happens in the fall, the rocket can no longer see that it drifts sideways. Of 20 CanSat trials 15 landed well, 2 landed more than 3 m away, 2 were rough and 1 crashed.

## Falling gently

*The numbers of this section are from before the legs had drag.* While falling tail first, large fins want to turn the rocket around. Above about 17 m/s propellers at low thrust could not always prevent that, and with a weak battery some rockets hit the ground at up to 12 m/s. Then the propellers pushed a little more from 12 m/s on. With a battery that gives 25 % less thrust, two E20 and 40 flights each:

| | Before | After |
|---|---|---|
| Large fixed fins | 25 landed | 36 landed, 4 under the parachute |
| With flaps | 35 landed, 4 hard | 39 landed, 1 hard |

## Moving fins or tilting arms

Can the rocket steer better if something moves? We compared large fixed fins with two ideas, 20 flights each with the same wind up to 6 m/s:

| Motors | Top speed | Fixed fins | Whole fins turn 15° | Propeller arms tilt 15° |
|---|---|---|---|---|
| 1 x D9 | 13 m/s | 20 | 20 | 20 |
| 2 x E20 | 40 m/s | 18 | 20 | 19 |
| 2 + 2 x E20 | 45 m/s | 19 | 18 | 19 |
| 3 x E31 | 49 m/s | 18 | 20 | 20 |
| 3 x E20 | 55 m/s | 17 | 20 | 18 |
| 3 x E30 | 59 m/s | 13 | 18 | 14 |
| 3 x F44 | 75 m/s | 9 | 15 | 9 |

**Tilting arms: dropped.** They turn the thrust of propellers that hardly push any more at high speed, so they help little where help is needed. In wind up to 13 m/s they landed 19 of 20 instead of 18, which can be chance. And they are dangerous: with one arm servo stuck at full tilt only 5 of 10 slow flights landed and one crashed.

**Moving fins: built in, but smaller.** A whole fin that jams at 15° tipped every fast rocket over. A flap on the lower edge that turns only 10° steers almost as well and forgives more. In **Build**, choose tail fins "With flaps". 30 flights each with the program that ships with HopLab:

| Motors | Top speed | Large fixed fins | With flaps |
|---|---|---|---|
| 1 x D9 | 13 m/s | not flown | 30 of 30 |
| 2 x E20 | 40 m/s | 30 of 30 | 30 of 30 |
| 2 + 2 x E20 | 42 m/s | 29 of 30 | **26 of 30**: keep the fixed fins |
| 3 x E31 | 49 m/s | 22 of 30 | 30 of 30 |
| 3 x E20 | 51 m/s, 56 without flaps | 21 of 30 | 30 of 30 |
| 2 x F44 | 52 m/s | not flown | 29 of 30 |
| 3 x E30 | 56 m/s | not flown | 29 of 30 |
| 3 x F44 | 72 m/s | not flown | 22 of 30 |

HopLab therefore allows 55 m/s with flaps instead of 46.5 m/s. Nearly all others came down under the parachute. Two pairs in a row do better without flaps. We do not know why yet, so HopLab advises against that combination.

**If one flap jams at full turn**, 20 flights each: with two E20 15 landed and 5 came down under the parachute, with three E31 5 and 15, with three E20 1 and 19. None crashed. The printed forks at the fin tips stop each flap at 10 degrees, so never file them away.

What it costs: 120 g, about 10 m of height, four small servos with their own 5 V supply, and three of the four switched outputs of the payload. The flaps work only while the rocket climbs faster than 6 m/s. On the pad they answer when you lean the rocket by hand, so you can check their direction. Nobody has built them yet.

## Never trust one number

The flight controller calculates the climb rate from acceleration sensors, barometer and GPS. If one of them misleads it, the result can be wrong while everything looks healthy. Two rockets by Joe Barnard of BPS.space came apart that way: the program believed the rocket had reached the top and fired the parachute at hundreds of metres per second ([one](https://www.youtube.com/watch?v=JXr4-GoCWsw), [two](https://www.youtube.com/watch?v=zZ4T26qbpiE)).

We checked whether that could happen to our [kilometre rocket](kilometre-rocket.md). It could. With acceleration sensors that exaggerate the braking for two seconds, it opened its hatch 220 to 260 m too early in 5 of 6 flights, at roughly 70 m/s.

Now the barometer has a say. The hatch and the arms open only if

- the calculated climb rate is below 14 m/s, **and** the barometer alone does not show a climb of more than 29 m/s, or
- the barometer alone shows that the rocket is already falling.

If the two disagree, the rocket waits up to 8 seconds: a little too late is safer than too fast. The same failure now opens the hatch near the top in 6 of 6 flights. It is part of the failure tests (`hoplab sim -high -fault false-speed`).

The standard rocket is not affected in the same way: nothing opens at its top, and the parachute only comes out in an emergency.

## Rules for your own rocket

- **Keep the weight high and the fins low.** Less than one body diameter between centre of gravity and centre of pressure is too little. Far too much is not good either: the rocket turns into the wind.
- **Keep it symmetrical.** A camera hood on one side makes a fast rocket roll. Ours sit opposite each other.
- **Leave the rail fast.** Fins need air. See the [launch tower](launch-tower.md).
- **Stop learning while the solid motor burns.** Vibration and hard acceleration disturb GPS and barometer most at that moment.
- **Vent the barometer** with several small holes around the tube, smooth and away from edges. Put open foam over the sensor itself. An error of 5 m was enough to crash the simulated rocket, until it learned to [compare two heights](safety.md#wrong-height).
- **Calibrate after every hard landing.** A shifted acceleration sensor makes the rocket believe that leaning is upright.
- **Measure your antennas**, even the ones that came with the radio. See [antenna](antenna.md).
- **Everything that separates needs its own way to be found.** Protect cords where they run over the edge of a tube.

## What the simulator cannot show

- **Bending.** Long thin rockets swing like a ruler. If the control loop reacts to that swing it feeds it. BPS.space saw it at about 4 Hz. Ours is short and thick, but nobody has measured it: hang the rocket on two strings, tap it and record the sensors.
- **Vibration** of the solid motor on the sensors
- **Flutter** of printed fins. Print large fins with more walls and check by hand that they are stiff
- Air pressure errors at the vent holes
- A swirl or a crooked nozzle beyond the spread we assume

## Ideas worth trying

- **Landing with a lost propeller.** Tilting arms could cancel the spin of the remaining three. ArduPilot's own control cannot do that, it needs a program of its own.
- Different control gains by air speed, measured with a small pitot tube
- A second, independent flight computer that only watches

Tell us in an [issue](https://github.com/JonathanHuettmann/hoplab/issues) if you want to work on one of them.

## Sources

Videos by Joe Barnard, BPS.space. We took the lessons, not code or drawings.

- [I Launched My Selfie Camera Payload to 30,000ft](https://www.youtube.com/watch?v=zZ4T26qbpiE): false attitude, false trigger at high speed, control loop and bending
- [One Bad Line of Code at Mach 1.8](https://www.youtube.com/watch?v=JXr4-GoCWsw): false climb rate, one-sided camera hood, measuring antennas
- [Designing a Selfie Camera to Eject at Apogee](https://www.youtube.com/watch?v=G61T-5d9jiA): springs, friction and doors, see [the bay with its hatch](kilometre-rocket.md#the-bay-with-its-hatch)
- [I Broke 100 Epoxy Bonds to Find the Strongest](https://www.youtube.com/watch?v=YA1ME6kN2gI): see [glued joints](build-plan.md#glued-joints)
