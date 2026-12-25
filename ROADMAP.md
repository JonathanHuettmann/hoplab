# Roadmap

What exists, what comes next and where help is most useful. Four words matter here: **simulated, printed, measured, flown**. Until now HopLab has been simulated only.

## Works today, simulated

- Flight program, simulator, failure tests, and the way from the 3D model to printed parts, shopping list and building steps
- Live data over USB and Wi-Fi, wind sensor, team access
- Sensor board for 50 sensors, tested in a chip emulator
- Tall payload bay for can satellites (CanSat)
- Two drives to choose from in Build: solid motor with propellers, or the throttled engine of the research below. Check compares them

## Next: from the screen to the workshop

| Step | Help wanted |
|---|---|
| Print one set of parts and check the fit | 3D printer |
| Measure one motor with propeller on a scale | motor, ESC, load cell |
| Read real sensors with the sensor board | QT Py RP2040 and any sensor of the library |
| Range of the Wi-Fi link in an open field | ESP32 with external antenna |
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

- [Small satellites](docs/satellites.md): a wider bay for PocketQubes, release at the top, folding propeller arms, radio messages in the live view
- Catching the rocket with arms instead of landing on legs
- Folding propellers and legs for the standard rocket
- Shared flights: publish and compare flight logs

Something missing? [Open an issue](https://github.com/JonathanHuettmann/hoplab/issues/new/choose).
