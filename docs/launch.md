# Launching a real rocket

**Not possible yet, on purpose.** The flight program refuses to launch on real hardware, and HopLab never sends a launch command to a real rocket. The [ground station](ground-station.md) can change settings and calibrate sensors on the bench, but it cannot launch. The only page that turns a motor is the [thrust stand](thrust-stand.md): one motor, while somebody holds a button, without a solid motor. Everything below is the plan. It only becomes reality step by step, after each test has passed.

What can go wrong and what we do against it is in the [safety concept](safety.md).

## The sequence on launch day

HopLab shows this as a checklist in the **Ground station** that everybody in the project ticks off together. [More about it](safety.md#before-and-after-every-flight).

1. **Clear the area.** Permission, insurance, wind, distance and a fire extinguisher are checked first. One person is responsible for safety and can stop everything.
2. **Set up without the igniter.** Rocket on the pad, battery in, live data in HopLab: position, battery, sensors, wind.
3. **Self-test.** The rocket checks sensors, parachute servo and position. HopLab shows what is missing.
4. **Connect the igniter last.** One person, with the safety key of the launch box in their pocket. The igniter circuit has a plug that physically interrupts it.
5. **Everybody back.** Insert the key, count down.
6. **Launch.** The launch box gives the release. The rocket starts its propellers, checks them for 2.5 s and only then ignites the solid motor.
7. **No ignition?** The rocket keeps its propellers running for 6 s in case the motor fires late, then switches off. Pull the key and wait before anyone walks up to it.
8. **After landing** pull the plug first, then the battery.

From ignition on the rocket works on its own. It has to land safely without any radio link. The radio can only stop it.

## From the pad or from a tower

The small rocket launches from its legs, its propellers steer it from the first centimetre. The [kilometre rocket](kilometre-rocket.md) climbs without propellers and needs a [launch tower](launch-tower.md) that guides it for the first metres.

## Two pairs

The second pair is ignited in the air by the rocket itself. That adds risks a single firing does not have:

- An unlit pair can come back down with the rocket. Treat it as live until the plug is out.
- The exhaust of the first pair can light the second too early. Cover its nozzles.
- Its igniter needs its own interrupt plug, its own output on the flight controller, and a power source on board. None of that is [designed yet](ignition.md#two-pairs-of-motors).

Fly the first pair alone, many times, before you connect the second.

## What has to happen before

| Step | Goal | Solid motor |
|---|---|---|
| 1. [Thrust stand](thrust-stand.md) | measure propeller thrust, compare with the simulation | none |
| 2. [Hover on a tether](hover.md) | the control works | none |
| 3. Free hover, then drop from height | the landing works, 20 times in a row | none |
| 4. Parachute | opens reliably, tested on the ground and in the air | none |
| 5. Motor on the ground | rocket tied down, igniter and launch box work | one |
| 6. First flight | one motor, calm wind | one |
| 7. More motors | pair, later two pairs | two, four |

Still missing in the software: sending the programs to a real rocket, the [self-test](hover.md#self-test) proven on real hardware, support for the launch box, and the release in the flight program. The [igniter circuit](ignition.md) with launch box and safety plugs is drawn, but nobody has built it.

## Rules

Laws differ between countries, and rockets that steer themselves often fall between the rules for model rockets and drones. Ask your aviation authority before step 6, and early: permits take time. Amount of propellant, height and place usually decide which one you need.
