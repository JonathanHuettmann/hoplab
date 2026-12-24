# HopLab

Control centre for a model rocket that lifts off on a solid motor and lands on four propellers.
Build it, wire its payload, check it in simulated wind, and fly it, all in the browser. Working title, early prototype.

**Real launches are disabled.** The program flies simulated rockets. A real flight controller can be connected over USB or radio to show its data.

## Start

```bash
hoplab                     # opens http://localhost:8711
hoplab sim -n 100          # 100 test flights with random wind, sensor errors and manufacturing spread
hoplab sim -n 20 -faults   # 20 flights for every failure case
hoplab sim -h              # all options
```

Build it yourself with Go 1.21 or newer (it fetches the version it needs) and Node 20 or newer:

```bash
cd web && npm ci && npm run build && cd .. && go build -o hoplab .
```

## Simulator

The flight software runs in the original ArduPilot 4.7.3 simulator, connected to our own flight model.

| System | Simulator |
|---|---|
| Linux on Intel/AMD | downloaded on first use (7 MB, checksum verified) |
| macOS on Apple silicon | build it once: `./build-sitl.sh`, about 5 minutes, then put `arducopter` next to the `hoplab` program |
| Linux on ARM | same script, untested |
| Windows | not yet |

Build, Wire and the USB display work without the simulator. `HOPLAB_SITL` can point to a simulator elsewhere.

## Your own payload module

Create a folder with a `module.json`. HopLab shows where your module folder is (Build, "Create your own module").

```json
{
  "id": "my-sensor", "version": "1", "color": "#2f7f86", "mass": 18, "height": 16, "connection": "serial",
  "name": {"de": "Mein Sensor", "en": "My sensor"},
  "about": {"de": "Misst Licht.", "en": "Measures light."},
  "outputs": [{"id": "led", "name": {"de": "LED", "en": "LED"}}],
  "signals": [{"id": "lux", "name": {"de": "Licht", "en": "Light"}, "unit": "lx", "sim": {"base": 800, "perMetre": 2, "noise": 10}}]
}
```

`mass` in g, `height` in mm. A module with signals sends them to the rocket as text lines at 115200 baud, for example `lux=812.5`.
`sim` replaces the sensor in simulated flights. Outputs switch between 1000 and 2000 µs PWM.

## How it is built

| Folder | Content |
|---|---|
| `internal/rocket` | parts, mass, balance, estimates and build checks |
| `internal/sim` | flight model, ArduPilot simulator, batch flights, failure cases |
| `internal/onboard` | flight script and parameters that run on the flight controller |
| `internal/wiring` | turns the wiring diagram into a Lua program for the payload |
| `internal/link` | MAVLink connection |
| `internal/server` | local web server, reachable from this computer only |
| `modules` | built-in payload modules |
| `web` | user interface: React, three.js, React Flow |

**Safety boundary:** wiring can read values, switch payload outputs, record and report. It cannot reach propulsion, ignition or the parachute.

Interface development: run `hoplab -no-browser`, then `npm run dev` in `web`. `go test ./...` runs the tests, `HOPLAB_FLY=1 go test ./...` includes
simulated flights. `web/flows/complete.json` is a click-through of the whole workflow (server on port 8799).

## Results, 24 December 2026

A flight counts as landed below 1.5 m/s vertical and 1 m/s sideways speed, within 3 m of the launch point and upright. Standard rocket: one Klima D9-P,
100 g payload, fins, mean wind 0-6 m/s plus gusts.

| | Landed or handled safely | Touchdown |
|---|---|---|
| Normal flights | 100 of 100 landed | about 0.5 m/s |
| Solid motor does not ignite | 24 of 24 stay on the ground | - |
| Solid motor ignites 3 s late | 24 of 24 landed | 0.5 m/s |
| Range sensor stuck | 24 of 24 landed | 0.5 m/s |
| Battery with 25 % less thrust | 24 of 24 landed | 0.5 m/s |
| One of two motors does not ignite | 18 of 18 landed | 0.5 m/s |
| GPS lost while falling | 22 of 24 landed, 2 rough | up to 1.6 m/s |
| One propeller lost | 40 of 40 under the parachute | 5.4 m/s |

**This shows that the control works under these assumptions, not that the real rocket lands.** Propeller thrust, spool-up, thrust loss while falling, drag and
the parachute are assumptions until the test bench has run. Simulated GPS is more accurate than real GPS.

- Without fins one of 24 rockets tipped over, even at low thrust and light payload. Use fins.
- Three solid motors make the rocket too fast for the propellers to control. HopLab rejects this setup.
- ArduPilot 4.7.3 ignores the range sensor of external flight models. `internal/sim/sitl.go` works around it.

## Licence

GPL-3.0-or-later. `internal/onboard/copter.parm` comes from [ArduPilot](https://github.com/ArduPilot/ardupilot/tree/Copter-4.7.3) (GPL-3.0). HopLab is not affiliated with ArduPilot.
Motor curves: [ThrustCurve](https://www.thrustcurve.org).
