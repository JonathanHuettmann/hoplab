# Engines

Research into engines lives here, one folder per engine: idea, drawing, figures and, one day, measurements. The parts library in [`parts`](../parts) is different: it holds only things you can really mount. An engine moves there when it has been measured on a test stand.

| Engine | Status |
|---|---|
| [hybrid-80n](hybrid-80n) | **Concept.** Throttled, steerable hybrid, simulated only |

## A folder

| File | Content |
|---|---|
| `README.md` | How it works, status, results, open questions, sources, credits |
| `engine.json` | All figures. The simulation and the drawing read this file, so they cannot drift apart |
| `drawings/` | The script and the drawing it makes |
| `tests/` | One folder per test, see below. Failed tests belong here too |

**Status:** `concept` (calculated) → `cold flow` (tested with water or CO2, nothing burns) → `hot fire` (fired on a test stand) → `flown`. State the highest step that was really reached.

## engine.json

| Field | Unit | Meaning |
|---|---|---|
| `measured` | | `false` as long as any figure is calculated |
| `tank` | l, g, °C | volume, filling, temperature |
| `valve` | mm², s | `cda` flow area when fully open, `delay` dead time, `lag` time constant, `shape`: area = position^shape |
| `injector` | mm² | `cda` flow area, `twoPhase` flow compared with a liquid that does not boil |
| `gimbal` | °, s, °/s | largest swing, time constant, rate |
| `roll` | N m, s, g/s | jets against rotation |
| `grain` | mm, kg/m³ | fuel geometry, burn rate in mm/s = `a` · G^`n`, G in kg/(m² s) |
| `chamber` | s, bar | `lag` until the flame follows the flow, `efficiency`, `gamma`, `least` pressure below which the flame goes out |
| `nozzle` | mm | `throat` diameter, `expansion` area ratio, `efficiency` |
| `cstar` | m/s | pairs of oxidiser-to-fuel ratio and characteristic velocity |

Try your own: `hoplab hybrid -engine my-engine.json -n 30`

## A test

`tests/2027-03-14-cold-flow/` with

- `README.md`: what was tested, where, by whom, with which setup, what happened, what you would change
- `data.csv`: first column `t_s`, then one column per sensor with its unit in the name, for example `tank_bar`, `thrust_n`. HopLab's [Measure](../docs/measure.md) records such files
- sensor types, range and calibration

Raw data stays as it is. Say what was filtered or cut.

## Limits

- **No recipes.** No propellant or fuel mixtures, casting instructions or filling and ignition procedures. This folder is about control, measurement and design
- **Drawings are concepts** until somebody qualified has checked them. They leave out wall thickness, materials and seals on purpose
- Nitrous oxide is under about 50 bar and can decompose explosively. **Tests need a university or club with a proper test stand, trained people, remote operation and the permits of your country**

Texts: CC BY 4.0. Drawings: CERN-OHL-S 2.0. Simulation: GPL 3.0 or later.
