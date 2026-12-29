# Hover on a tether

The first time a real rocket leaves the ground it should do as little as possible: rise to 1 m on its propellers, stay there for 20 seconds, land. No solid motor, no igniter, and a tether that holds it if something goes wrong. HopLab has a program of its own for this. **So far it only runs in the simulator.** On a real flight controller it carries out the self-test and refuses to start.

## Try it in the simulator

Open **Test flight**, choose **Hover on a tether**, set height and duration, put the rocket on the pad and press **Hover**. Afterwards HopLab shows how long it held the height and how far it drifted. You can also practise failures. In the terminal:

```
hoplab sim -hover 1 -n 40 -wind 4
hoplab sim -hover 1 -n 10 -wind 4 -faults
```

The simulated rocket carries no solid motors. It is lighter then and balances higher than in a real flight.

## What the program does

1. **Self-test**, see below. It repeats every second until everything is right.
2. **Spool up** for 2.5 s without lifting off.
3. **Lift off** with slowly rising thrust. The log says at how much of the calculated thrust that happened. 100 % means that your [thrust measurement](thrust-stand.md) and the weight are right. Far more means: something is heavier or weaker than you think.
4. **Hover** at the chosen height above the starting point.
5. **Land** and switch the motors off.

It lands early if it gets too high or drifts more than 1.2 m, and when you press **Abort and land**. If it tilts by more than 25° or spins, it switches the motors off at once: falling from 1 m is better than flying on. Without GPS it comes down using the range sensor.

The program contains no command for igniters or the parachute. A test makes sure that this stays so.

## Self-test

All flight programs and the hover program check this before they get ready. HopLab shows in plain words what is wrong.

| Check | Limit |
|---|---|
| Acceleration sensor shows gravity | 9.3 to 10.3 m/s² |
| Rocket and flight controller stand straight | 5° |
| Rocket stands still | 3° per second |
| Range sensor sees the ground | as far away as the settings of this rocket say, 12 cm more or less |
| No speed while standing | 1 m/s |
| GPS | 3D position, 6 satellites |
| Battery | 3.7 V per cell |
| Switches of folding arms and legs | may not report "open" while folded (kilometre rocket and throttled engine) |

ArduPilot's own checks come on top. The self-test does not see everything: a range sensor that is stuck at a plausible value passes, and nothing tests the propellers, the parachute servo or the igniter circuit yet. What only people can see is on the [checklist](safety.md#before-and-after-every-flight).

## The tether

- **From the ground to the lower end of the rocket**, 0.6 m longer than the hover height. It should stay slack. A tight tether pulls at the bottom and tips the rocket over.
- **Not elastic**, so that it does not pull the rocket back, and kept clear of the propellers.
- **Anchor it to something heavy.** The propellers of the standard rocket lift about four times its weight.
- The simulated tether is a simple elastic pull. It does not know that a real cord can get caught.

## Results

26 December 2026, standard rocket, simulated wind up to 4 m/s, every flight with different mass, thrust and sensor errors:

| Case | As expected | What happened |
|---|---|---|
| Hover at 1 m for 20 s | 40 of 40 | largest drift 41 cm, tether never tight |
| Hover at 3 m, wind up to 6 m/s | 20 of 20 | largest drift 98 cm |
| Range sensor stuck | 10 of 10 | landed |
| GPS lost (29 December) | 39 of 40 | landed. With wind up to 6 m/s only 35 of 40, so hover in calm air |
| Weak battery, 25 % less thrust | 10 of 10 | landed |
| One propeller fails | 10 of 10 | motors off, falls over at about 4 m/s. Expect damage |
| Flight controller mounted 8° askew | 10 of 10 | self-test refuses |

## Before a real rocket may do this

1. [Measure the thrust](thrust-stand.md) of all four motors, at least 900 g each.
2. Send program and settings to a real flight controller and look at the self-test, propellers off.
3. Check the direction of all four motors and how the rocket reacts when you tilt it by hand, propellers off.
4. Only then unlock the start in the program, together, with a tether, outside, nobody within 10 m, eye protection, and somebody whose only job is to stop it.
