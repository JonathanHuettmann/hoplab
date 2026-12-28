# HopLab part format 0.1 (draft)

An open format to share rocket parts. One part is one folder, or a `.zip` of it. Any program may read and write it.

**Goals:** a useful part fits on one screen, existing formats are reused, and importing a part from a stranger is safe because **a part contains data, never programs**.

## Quick start

Save this as `part.json` and drop it into HopLab (Build, "Import parts"). That is a complete part.

```json
{
  "format": "hoplab-part/0.1",
  "kind": "payload",
  "id": "light-sensor",
  "version": "1",
  "name": "Light sensor",
  "license": "CERN-OHL-S-2.0",
  "mass": 18,
  "height": 16
}
```

For a solid motor you need no `part.json`: drop a `.eng` file from [thrustcurve.org](https://www.thrustcurve.org) and HopLab creates the part.

Check a part on the command line: `hoplab part my-part/` or `hoplab part my-part.zip`.

## Folder

```
light-sensor/
  part.json        required
  case.stl         3D model, shown in HopLab and ready to print
  case.step        editable CAD file, recommended
  motor.eng        thrust curve, solid motors only
  README.md        how to build it
  LICENSE
```

Allowed files: json, eng, stl, step, stp, 3mf, glb, pdf, md, txt, csv, png, jpg, svg and `LICENSE`. An archive may contain several part folders, for example a complete kit.
The limit is 30 MB per file to import. Importing the same `id` again replaces the old version.

## Fields for every part

| Field | Required | Meaning |
|---|---|---|
| `format` | yes | `hoplab-part/0.1` |
| `kind` | yes | `payload`, `solid-motor`, `battery`, `propeller-drive` or `legs` |
| `id` | yes | lower-case letters, digits, hyphens, up to 40 characters. Start with your team to stay unique: `tu-berlin-light-sensor` |
| `version` | yes | any text |
| `name`, `about` | name | English text, or translations: `{"en": "Light sensor", "de": "Lichtsensor"}` |
| `author`, `source` | no | who made it, and an `https://` link to the project |
| `price` | no | what it cost at `source` on a day: `{"amount": 14.95, "currency": "USD", "date": "2026-12-24"}` |
| `license` | recommended | [SPDX identifier](https://spdx.org/licenses/), for example `CERN-OHL-S-2.0` |
| `color` | no | `#2f7f86` |
| `model` | no | name of an `.stl` file in mm. The z axis points to the nose. HopLab centres it and puts it on its base. Shown for payloads |

Units are always g, mm, s and N. Readers ignore fields they do not know, so you can add your own. Prefix them with `x-`.

## `payload`

A part in the payload bay (70 mm tube, 85 mm high, 100 g in total). The [tall bay](satellites.md) for can satellites has 118 mm and takes 350 g, the bay of the [kilometre rocket](kilometre-rocket.md) 160 mm and 450 g.

| Field | Meaning |
|---|---|
| `mass`, `height` | required, g and mm |
| `connection` | `none`, `switch` or `serial` |
| `category` | where Build lists it: `air`, `motion`, `light`, `position`, `measure`, `camera`, `signal`, `experiment` or `satellite` (goes into the tall bay as it is, without a carrier plate; the kilometre rocket lets it out at the top) |
| `outputs` | up to 4 switched outputs, only 1 next to moving tail flaps (PWM 1000 / 2000 µs): `{"id": "led", "name": "LED"}` |
| `signals` | up to 8 values: `{"id": "lux", "name": "Light", "unit": "lx", "sim": {"base": 800, "perMetre": 2, "noise": 10}}` |
| `driver` | the sensor board of HopLab reads this sensor, see [sensor-board.md](sensor-board.md) |
| `settings` | up to 8 things a team can choose: `{"id": "interval", "name": "Measure every", "type": "number", "unit": "s", "min": 0.1, "max": 60, "step": 0.1, "default": 1}` |

A setting has the `type` `number` (with `min` and `max`), `switch` (default `true` or `false`) or `choice` (with `options`: `[{"value": "low", "name": "Indoors"}]`). Settings need `connection: serial`. They appear in Build when the part is selected.
The rocket sends them to the part as text lines, for example `interval=0.5` or `range=low`, switches as `1` and `0`. It repeats them every 5 s until launch, so the part may start or restart at any time.

Is it a sensor that the [sensor board](sensor-board.md) knows? Then add its `driver`, for example `"driver": "sht4x"`, use the names of its values for `signals`, and you need no program at all. HopLab puts the driver in front of names and settings: `sht4x.temp=21.35`, `sht4x.interval=0.5`.

A camera (`category: camera`) goes into the camera ring behind the nose if it states its size in mm: `"camera": {"width": 17.8, "height": 21, "depth": 15}`, with `depth` along the view. See [cameras](cameras.md).

Outputs and signals appear in Program. The part sends signals as text lines with 115200 baud, for example `lux=812.5`. `sim` replaces the sensor in simulated flights.

## `solid-motor`

`curve` names a file in the RASP `.eng` format that most rocket programs use. Diameter, length, mass, propellant and thrust come from this file, so do not repeat them.
HopLab checks whether the motor fits the mount (80 mm long, 64 mm wide in total) and whether the rocket stays controllable.

## `battery`

```json
{"format": "hoplab-part/0.1", "kind": "battery", "id": "my-battery", "version": "1", "name": "Battery 4S 1500 mAh",
 "mass": 174, "height": 76, "battery": {"cells": 4, "capacity": 1500, "maxCurrent": 195, "width": 36, "depth": 33}}
```

`height` is the longest side, which points along the rocket. `cells` are in series, `capacity` is in mAh, `maxCurrent` is the continuous current in A (capacity in Ah times the C rating), `width` and `depth` are in mm.
The compartment takes 110 mm of length and 64 mm across the diagonal.

## `propeller-drive`

One motor with its propeller. The rocket carries four of them. The interesting part is the thrust test: motor makers publish such tables, and a [thrust stand](thrust-stand.md) gives better ones.

```json
{"format": "hoplab-part/0.1", "kind": "propeller-drive", "id": "my-drive", "version": "1", "name": "Motor 2207 with 5.1 inch propeller",
 "mass": 37.5, "drive": {"diameter": 129, "pitch": 91.4, "kv": 2450, "estimate": false,
  "tests": [{"cells": 4, "rows": [[50, 530, 15.96, 9.0], [75, 939, 15.39, 21.6], [100, 1264, 14.61, 37.3]]}]}}
```

| Field | Meaning |
|---|---|
| `mass` | g, one motor with cable, propeller and nut |
| `diameter`, `pitch` | propeller in mm. A 5.1 x 3.6 inch propeller has 129 and 91.4 |
| `kv` | turns per minute and volt |
| `tests` | one table for each number of battery cells. Rows: throttle in %, thrust in g, voltage in V, current in A. The last row is full throttle |
| `estimate` | `true` if the table is not measured. HopLab says so |

HopLab calculates thrust reserve, hover time, arm length, top speed and the control settings from this. It refuses a battery for which there is no test.

## `legs`

```json
{"format": "hoplab-part/0.1", "kind": "legs", "id": "my-legs", "version": "1", "name": "Wide landing legs",
 "mass": 165, "legs": {"radius": 340, "clearance": 180, "stiffness": 900, "damping": 14}}
```

`mass` is for all four legs. `radius` goes from the centre line to a foot, `clearance` from the ground to the nozzle, both in mm. `stiffness` (N/m) and `damping` (N s/m) are per leg.

Legs that fold along the body have `folds`, the time in seconds they take to open. They only work with the [throttled engine](../engines/hybrid-80n), because the propellers of the standard rocket are in their way. The numbers always describe the size for the standard rocket. For the engine HopLab scales the same design up: 1.6 times wider, 2.9 times heavier.

## Not covered yet

| Next | Idea |
|---|---|
| Electronics, parachutes | mass, size, connections |
| Body tubes, nose cones, fins | dimensions, so other airframes than ours can be built |
| Component databases of [OpenRocket](https://openrocket.info) | designs can be [imported](openrocket.md) already, tubes and nose cones not yet |
| Bill of materials, printing notes | reuse [Open Know-How](https://www.internetofproduction.org/openknowhow) instead of inventing fields |
| Public part library | a repository where teams share parts through pull requests |

These parts are still fixed in the program. The format may change until 1.0. A changed `format` value marks incompatible versions.

Machine-readable: [part.schema.json](part.schema.json). Example: [examples/light-sensor](../examples/light-sensor).
