# Roadmap

What exists, what comes next and where help is most useful. Four words matter here: **simulated, printed, measured, flown**. Until now HopLab has been simulated only.

## Our common goal

**An open, scalable rocket that takes payloads high, releases them or measures on the way, lands by itself and flies again.** Sensors, satellites and software stay the same while the rocket grows. Each step has to be useful by itself, and the next one starts only when the one before has flown safely.

| Height | What it is good for | What it takes |
|---|---|---|
| 30 to 160 m | teaching, testing sensors and landing software | the rocket of today, simulated |
| 300 m to 1 km | air profiles, release of can satellites | a stronger ready-made solid motor, a hatch, a guided fall. [Simulated](docs/kilometre-rocket.md), not built |
| 3 km | student competitions such as [EuRoC](https://euroc.pt), which also allow ready-made motors | a new, larger rocket, a launch site, licences |
| 9 km and more | long term: weather, clouds, high-speed tests | drag brakes before the landing, more partners |

Nothing here has flown for real, and heights from 3 km on are not even simulated. Solid motors are always bought ready-made. This project does not mix propellant. Permits and licences come before every flight, and [real launches stay disabled](docs/launch.md) until a step is ready.

## Works today, simulated

- Flight program, simulator, failure tests, and the way from the 3D model to printed parts, shopping list and building steps
- Live data over USB and Wi-Fi, wind sensor, team access
- [Ground station](docs/ground-station.md) with recordings, map, settings and calibration, in windows everybody arranges
- Sensor board for 50 sensors, tested in a chip emulator
- Tall payload bay for can satellites (CanSat)
- One project for the whole team: design, launch pad, countdown and results are the same on every computer
- [Ready-made rockets](docs/ready-made-rockets.md) by purpose and height
- Two [cameras](docs/cameras.md) behind the nose, and the body as its own [antenna](docs/antenna.md)
- A [launch tower](docs/launch-tower.md) of stage truss for the kilometre rocket
- Three rockets to choose from in Build: the standard one, the [kilometre rocket](docs/kilometre-rocket.md) that releases a can satellite, and the throttled engine of the research below. Check compares them

## Next: from the screen to the workshop

| Step | Help wanted |
|---|---|
| Print one set of parts and check the fit | 3D printer |
| Measure one motor with propeller on a scale | motor, ESC, load cell |
| Connect a real flight controller to the [ground station](docs/ground-station.md): read settings, calibrate, load a recording | any board with ArduPilot Copter |
| Read real sensors with the sensor board | QT Py RP2040 and any sensor of the library |
| Range of the Wi-Fi link in an open field | ESP32 with external antenna |
| Measure the foil antenna on a printed or cardboard tube | antenna analyser for 868 MHz or 2.4 GHz |
| Design the carriage of the [launch tower](docs/launch-tower.md): two rings that open at 25 m/s | mechanics, 3D printer, a rail |
| Hover on a tether, then landings without a solid motor | experience with ArduPilot |
| First launch with a solid motor | a club with a launch site, permits. Until then [real launches stay disabled](docs/launch.md) |

## Research: an engine that throttles and steers

Could a small rocket land on its engine alone, without propellers? A first simulation of a [hybrid engine with 80 N](engines/hybrid-80n) says it is worth a closer look. The order is fixed, because each step makes the next one safer:

1. ✅ Simulate: model, flight program, failures, concept drawing, folding legs
2. Improve the model together with people who have fired hybrids
3. Cold flow: valve, hose and gimbal with water or CO2. Nothing burns
4. Hot fire on a proper test stand, only with a university or club
5. Hop on a tether
6. Higher and faster, with folding legs

Inspired by [Colibri](https://europeanspaceflight.com/student-led-group-performs-europes-first-reusable-rocket-hop/) of the Gruyère Space Program. [Join the discussion](https://github.com/JonathanHuettmann/hoplab/issues/1).

## Ideas

- [Small satellites](docs/satellites.md): a wider bay for PocketQubes, folding propeller arms, radio messages in the live view
- Catching the rocket with arms instead of landing on legs
- Folding propellers and legs for the standard rocket
- Shared flights: publish and compare flight logs

Something missing? [Open an issue](https://github.com/JonathanHuettmann/hoplab/issues/new/choose).
