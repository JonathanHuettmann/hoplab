# Throttled, steerable hybrid engine, 80 N

**Status: concept.** Calculated and simulated. Nothing has been built, fired or measured.

Can a small rocket land on its engine alone, without propellers? A solid motor cannot do it: once lit, it burns as it likes. In a hybrid the fuel is solid and the oxidiser is liquid nitrous oxide. A valve sets the flow and with it the thrust. The whole chamber swings by up to 8° and steers.

[![Concept drawing: section, flow diagram and test vehicle](drawings/concept.svg)](drawings/concept.svg)

## How it works

1. The tank needs no pump: nitrous oxide pushes itself out with its own vapour pressure, about 50 bar at 20 °C
2. Behind the shut-off valve a servo valve throttles the flow. A flexible hose leads into the swinging chamber
3. The flight controller swings the chamber in two directions. Two small vapour jets stop the rocket from turning around its long axis
4. The engine lights once and burns until touchdown. Relighting in the air would be another risk

If the flame goes out or a valve sticks, the shut-off valve closes and the parachute opens.

## Try it

In HopLab choose **Throttled** in Build, then hop height, speed and legs. Check and Fly use this rocket, and Check compares it with the one on solid motor and propellers. Valve, tank temperature and more failures are under **Check → Experiment: landing on a throttled engine**. Or on the command line:

```bash
hoplab hybrid -csv flight.csv        # one hop in calm air
hoplab hybrid -n 30 -wind 6          # 30 hops with wind and spread
hoplab hybrid -n 10 -faults          # failures
hoplab hybrid -n 30 -lag 0.2         # a slower valve
hoplab sim -engine hybrid-80n -legs legs-folding -n 30   # with payload and folding legs
```

## Results, 25 December 2026, simulated

A 5.2 kg rocket hops to 50 m at 8 m/s and lands. Valve, flow, burn rate, efficiency, tank temperature, mass and wind vary from flight to flight. Landed means below 1.5 m/s vertical and 1 m/s sideways speed, within 3 m and upright.

| Test | Result |
|---|---|
| Normal hops, mean wind up to 4 m/s | **60 of 60 landed.** Touchdown 0.65 m/s and 21 cm from the target (medians) |
| With payload bay and 100 g, fixed legs | 59 of 60 landed |
| With payload bay and 100 g, folding legs | 59 of 60 landed |
| Can satellite of 350 g, folding legs | 29 of 30 landed, 1 under the parachute |
| Wind up to 6 m/s | 29 of 30 landed |
| Valve five times slower (0.3 s) | 30 of 30 landed |
| Tank at 5 °C instead of 20 °C | 28 of 30 landed, 1 hard, 1 stayed on the ground |
| Engine does not light | 32 of 32 stay on the ground |
| Flame goes out or valve sticks | 80 of 80 under the parachute (27 December) |
| Nozzle sticks | fixed legs 20 of 20 under the parachute, folding legs 16 of 20, **4 crashed** (27 December) |
| Barometer 8 m too high, or drifting | 76 of 80 landed, **4 hit hard** with up to 6 m/s (27 December) |
| One folding leg stays shut | 12 of 12 under the parachute |
| Roll jets fail | 18 of 20 safe, **2 crashed** |

Thrust in flight ran from 23 to 70 N.

### Higher and faster

100 g of payload, wind up to 4 m/s, 20 flights each. The tank sets the limit, not the control:

| Hop | Fixed legs | Folding legs |
|---|---|---|
| 60 m at 10 m/s | 19 landed | 19 landed |
| 70 m at 12 m/s | 19 landed | 18 landed |
| 80 m at 15 m/s | 18 landed | 14 landed |
| 100 m at 15 m/s | **3 landed** | **0 landed** |

HopLab warns when the propellant gets short and refuses hops that need too much of it.

What we learned:

- **The end is the hard part.** The tank cools while it empties and its pressure drops by about a third, just when the rocket has to brake. The flight program therefore keeps estimating how much thrust is left and brakes earlier when it is little
- **Thrust reserve beats fast control.** With an engine about 10 N weaker and a smaller tank, 4 of 60 flights came down hard
- **Folding legs do not pay off yet.** They halve the drag along the body, but at 15 m/s that is only about 2 N, and hinges, springs and latches add about 130 g. This engine is too small for the speeds where they win. They do look good, and the flight program now knows how to handle them
- **A soft control loop swings.** With a payload on top the first settings made the rocket swing by up to 20°. Steering 2.5 times harder halved the typical tilt
- **Propellers were not needed.** An earlier version carried four of them, their small moment hardly helped a 5 kg rocket

**This shows that the control works under these assumptions, not that the engine works.** Combustion is modelled as smooth. Real small hybrids can cough, oscillate and go out, above all at low thrust.

## The model

| Part | How | Source |
|---|---|---|
| Nitrous oxide | Vapour pressure, densities, heat of evaporation; tank in equilibrium | ESDU 91022, compared with CoolProp, within 2 % |
| Flow | Valve and injector in series, fixed factor for boiling | assumption |
| Burn rate | HTPB with nitrous oxide, 0.1876 · G^0.347 mm/s | [published fits](https://en.wikipedia.org/wiki/Hybrid_rocket_fuel_regression), they differ a lot |
| Combustion | Chemical equilibrium at 10 to 30 bar, 83 % efficiency | calculated with Cantera; efficiency assumed |
| Vehicle | Masses, inertia, drag | estimated |

The code is in [`internal/hybrid`](../../internal/hybrid), the vehicle in [`internal/sim/hybrid.go`](../../internal/sim/hybrid.go), the flight program in [`internal/onboard/hybrid.lua`](../../internal/onboard/hybrid.lua). It refuses to run on a real flight controller.

## Open questions, help welcome

1. **How deep can it throttle?** The hop needs about a third of full thrust. Does a small chamber burn steadily there?
2. **How fast does thrust follow the valve?** A cold flow test with CO2 answers half of it, without any fire
3. **Which valve?** A ball valve with a servo is cheap but reacts strongly in the first few degrees
4. **Can the hose swing along** without pushing the gimbal?
5. **One engine or several?** Three or four fixed engines could steer by throttling differently and survive the loss of one. They need more valves and must light together
6. **Roll:** are two vapour jets enough, or do vanes in the exhaust work better?
7. **Folding legs:** simulated, not designed. Legs open at the top, high enough for the parachute if one stays shut, and each has a switch. Open: hinge, spring and latch, and how lightly they can be built. The rocket also needs a **stand for the start that gets out of the way**, because it lands where it took off. The simulation simply makes it disappear
8. **Better model:** two-phase flow through the injector, combustion instability, nozzle erosion

Take one, or bring your own, in the [discussion on GitHub](https://github.com/JonathanHuettmann/hoplab/issues/1).

## Credits and sources

- **Colibri** by the [Gruyère Space Program](https://gruyerespaceprogram.ch), students from Switzerland, is our inspiration: 2.45 m tall, 100 kg, on [nitrous oxide and isopropanol](https://www.kistler.com/gruyere-space-program-masters-vibration-and-thrust-testing-for-its-vtvl-rocket-hopper-with-kistler/C00000818). In October 2024 it [flew freely to 105 m and landed on its pad](https://europeanspaceflight.com/student-led-group-performs-europes-first-reusable-rocket-hop/). The team counts 53 flights. HopLab is not connected with the project
- Velthuysen et al. 2021: [closed-loop throttle control of a hybrid](https://scielo.br/j/jatm/a/vwC47BzmwMv5gs5ChHYLbBS/?lang=en) with a ball valve, thrust held within about 2.4 %
- Peterson 2012: [throttled hybrid](https://digitalcommons.usu.edu/etd/1400), down to less than 10 % of full thrust, Utah State University
