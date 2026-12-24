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
| `kind` | yes | `payload` or `solid-motor` |
| `id` | yes | lower-case letters, digits, hyphens, up to 40 characters. Start with your team to stay unique: `tu-berlin-light-sensor` |
| `version` | yes | any text |
| `name`, `about` | name | English text, or translations: `{"en": "Light sensor", "de": "Lichtsensor"}` |
| `author`, `source` | no | who made it, and an `https://` link to the project |
| `license` | recommended | [SPDX identifier](https://spdx.org/licenses/), for example `CERN-OHL-S-2.0` |
| `color` | no | `#2f7f86` |
| `model` | no | name of an `.stl` file in mm. The z axis points to the nose. HopLab centres it and puts it on its base. Shown for payloads |

Units are always g, mm, s and N. Readers ignore fields they do not know, so you can add your own. Prefix them with `x-`.

## `payload`

A part in the payload bay (70 mm tube, 85 mm high, 100 g in total).

| Field | Meaning |
|---|---|
| `mass`, `height` | required, g and mm |
| `connection` | `none`, `switch` or `serial` |
| `outputs` | up to 4 switched outputs (PWM 1000 / 2000 µs): `{"id": "led", "name": "LED"}` |
| `signals` | up to 8 values: `{"id": "lux", "name": "Light", "unit": "lx", "sim": {"base": 800, "perMetre": 2, "noise": 10}}` |
| `settings` | up to 8 things a team can choose: `{"id": "interval", "name": "Measure every", "type": "number", "unit": "s", "min": 0.1, "max": 60, "step": 0.1, "default": 1}` |

A setting has the `type` `number` (with `min` and `max`), `switch` (default `true` or `false`) or `choice` (with `options`: `[{"value": "low", "name": "Indoors"}]`). Settings need `connection: serial`. They appear in Build when the part is selected.
The rocket sends them to the part as text lines, for example `interval=0.5` or `range=low`, switches as `1` and `0`. It repeats them every 5 s until launch, so the part may start or restart at any time.

Outputs and signals appear in Wire. The part sends signals as text lines with 115200 baud, for example `lux=812.5`. `sim` replaces the sensor in simulated flights.

## `solid-motor`

`curve` names a file in the RASP `.eng` format that most rocket programs use. Diameter, length, mass, propellant and thrust come from this file, so do not repeat them.
HopLab checks whether the motor fits the mount (80 mm long, 64 mm wide in total) and whether the rocket stays controllable.

## Not covered yet

| Next | Idea |
|---|---|
| Batteries, propeller drives, electronics | mass, capacity, measured thrust table |
| Body tubes, nose cones, fins, legs | dimensions, so other airframes than ours can be built |
| Import from [OpenRocket](https://openrocket.info) | read `.ork` designs and component databases |
| Bill of materials, printing notes | reuse [Open Know-How](https://www.internetofproduction.org/openknowhow) instead of inventing fields |
| Public part library | a repository where teams share parts through pull requests |

These parts are still fixed in the program. The format may change until 1.0. A changed `format` value marks incompatible versions.

Machine-readable: [part.schema.json](part.schema.json). Example: [examples/light-sensor](../examples/light-sensor).
