# HopLab

Control centre for a model rocket that lifts off on a solid motor and lands on four propellers.
Build it, wire its payload, check it in simulated wind, and fly it, all in the browser. Working title, early prototype.

**Real launches are disabled.** The program flies simulated rockets. A real flight controller can be connected over Wi-Fi, USB or radio to [show its data](docs/live-data.md).

## Start

```bash
hoplab                     # opens http://localhost:8711
hoplab -lan                # also for other computers in the local network, see docs/team.md
hoplab sim -n 100          # 100 test flights with random wind, sensor errors and manufacturing spread
hoplab sim -n 20 -faults   # 20 flights for every failure case
hoplab sim -count 2 -stages 2   # two pairs of solid motors, one after the other
hoplab sim -h              # all options
hoplab esp32               # pretend to be a rocket with Wi-Fi, to test the live data
hoplab wind                # pretend to be a wind sensor
hoplab sensors             # show and record the values of a sensor board on USB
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

Build, Wire and the live data display work without the simulator. `HOPLAB_SITL` can point to a simulator elsewhere.

## Parts

More than 160 motors, propeller drives, batteries, sensors and cameras from common shops are [included](docs/part-library.md). To add your own, drop a file into Build, "Import parts":

- **Payload:** a `.zip` or a single `part.json` in the open [part format](docs/part-format.md). An [example](examples/light-sensor) takes a few lines
- **Solid motor:** a `.eng` file from [thrustcurve.org](https://www.thrustcurve.org)

The [sensor board](docs/sensor-board.md) reads all 50 sensors of the library. Its program is finished: copy one file, plug in the sensors. It also works as a data logger without a rocket: see [Measure](docs/measure.md).

`hoplab part <file or folder>` checks a part. Parts contain data only, never programs.

A [wind sensor](docs/wind-sensor.md) at the launch site takes one line of text a second: `wind=3.4 dir=270`.

## Solid motors

One to three motors that fire together, or **2 + 2**: two pairs, one after the other. The second pair ignites after the first has burnt out, and only if the rocket is upright, not spinning, above 8 m and still climbing. If anything is wrong it stays unlit and the rocket lands with it. HopLab picks the pause between the pairs so that the rocket stays slow enough for its propellers to steer.

How a real launch would work, and what is still missing for it: [docs/launch.md](docs/launch.md).

## From the screen to the workshop

**Make** turns the project into a [build plan](docs/build-plan.md): STL files for all printed parts, a shopping list with prices and shops, a drill template and the building steps. Everything follows the project, so another battery or motor changes the parts too.

## How it is built

| Folder | Content |
|---|---|
| `internal/rocket` | parts, mass, balance, estimates and build checks |
| `internal/sim` | flight model, ArduPilot simulator, batch flights, failure cases |
| `internal/onboard` | flight script and parameters that run on the flight controller |
| `web/src/make` | printed parts, shopping list and building steps |
| `internal/wiring` | turns the wiring diagram into a Lua program for the payload |
| `internal/measure` | sensor board without a rocket: live values, recordings, export |
| `internal/wind` | wind sensor at the launch site |
| `internal/link` | MAVLink connection: simulator, serial, Wi-Fi |
| `internal/server` | local web server, reachable from this computer only |
| `firmware` | program of the sensor board, with its tests in a chip emulator |
| `parts` | the part format, import and the built-in parts |
| `web` | user interface: React, three.js, React Flow |

**Safety boundary:** wiring can read values, switch payload outputs, record and report. It cannot reach propulsion, ignition or the parachute.

Interface development: run `hoplab -no-browser`, then `npm run dev` in `web`. `go test ./...` runs the tests, `HOPLAB_FLY=1 go test ./...` includes
simulated flights. `web/flows/complete.json` is a click-through of the whole workflow, `measure.json` one of Measure (server on port 8799).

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
