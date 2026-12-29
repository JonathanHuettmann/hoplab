<picture><source media="(prefers-color-scheme: dark)" srcset="design/logo-on-dark.svg"><img src="design/logo.svg" alt="HopLab" height="76"></picture>

**The open system for model rockets that land.** Design one, program its payload, fly it with ArduPilot in the loop, print it, wire it and run the ground station. One program, in your browser, for labs, clubs and makers.

[Test drive](https://hoplab.space/demo/) · [Website](https://hoplab.space) · [Join in](CONTRIBUTING.md)

From a [30 m hop to a CanSat drop near 1 km](docs/ready-made-rockets.md), all in simulation today. **Next up:** thrust stand, first airframe, first hover on a tether. Bring your own sensors, parts, airframes or student projects.

**Real launches are disabled.** The program flies simulated rockets. A real flight controller can be connected over Wi-Fi, USB or radio to [show its data](docs/live-data.md).

![Computer rendering: the rocket lifts off from a salt flat](site/static/launch-1920.webp)

*Computer rendering. The real rocket has not been built yet.*

![The Build page: a rocket in 3D with its parts, weight and expected height](docs/images/build.png)

What is inside:

- **[Measure](docs/measure.md):** a small sensor board and one sensor become a data logger with live curves, recordings and open files. No rocket needed. With a load cell it becomes a [thrust stand](docs/thrust-stand.md) that measures a propeller and feeds the result into the simulation.
- **Rocket:** choose parts, simulate flights in wind and with failures, and get STL files, a shopping list, a step-by-step building guide in 3D and a wiring plan.
- **[Ground station](docs/ground-station.md):** live values, map, curves, recordings and the settings of an ArduPilot flight controller, in windows that everybody arranges for themselves.

![The Measure page: live curves of a simulated sensor board](docs/images/measure.png)

## Try it

The [test drive](https://hoplab.space/demo/) runs HopLab in your browser, with nothing to install. A simplified flight controller flies the rockets there. For real results install it, then the original ArduPilot software flies.

## Install

HopLab is an early preview, so expect rough edges. These commands install the newest version for your user only, without administrator rights, and update it when you run them again.

**Linux and macOS**

```bash
curl -fsSL https://raw.githubusercontent.com/JonathanHuettmann/hoplab/main/install.sh | sh
```

**Windows** (PowerShell)

```powershell
irm https://raw.githubusercontent.com/JonathanHuettmann/hoplab/main/install.ps1 | iex
```

**With your agent:** copy the prompt from [hoplab.space](https://hoplab.space/#install). It installs HopLab, checks it and opens it.

Or download a package for your system from the releases: `.tar.gz`, `.zip`, `.deb` or `.rpm`.

**From source**, with Go 1.21 or newer (it fetches the version it needs) and Node 20 or newer:

```bash
cd web && npm ci && npm run build && cd .. && go build -o hoplab .
```

## Start

```bash
hoplab                     # opens http://localhost:8711
hoplab -lan                # also for other computers in the local network, see docs/team.md
hoplab -verbose            # write down what happens: pages, requests, events, what the rockets send
hoplab sensors             # show and record the values of a sensor board on USB
hoplab sim -n 100          # 100 test flights with random wind, sensor errors and manufacturing spread
hoplab sim -n 20 -faults   # 20 flights for every failure case
hoplab sim -count 2 -stages 2   # two pairs of solid motors, one after the other
hoplab sim -high -n 20     # the kilometre rocket with a can satellite
hoplab esp32               # pretend to be a rocket with Wi-Fi, to test the live data
hoplab wind                # pretend to be a wind sensor
hoplab -h                  # all commands and options
```

## Simulator

The flight software runs in the original ArduPilot 4.7.3 simulator, connected to our own flight model.

| System | Simulator |
|---|---|
| Linux on Intel/AMD | downloaded on first use (7 MB, checksum verified) |
| macOS on Apple silicon | included in the package. From source: `./build-sitl.sh`, about 5 minutes, then put `arducopter` next to the `hoplab` program |
| Linux on ARM | the same, untested |
| macOS on Intel | with the same script, untested |
| Windows on Intel/AMD | included in the package from version 0.7. Windows may ask whether `arducopter` may use the network: it only talks to this computer, so you can refuse |
| Windows on ARM | not included |

Build, Program, Make and the ground station work without the simulator. `HOPLAB_SITL` can point to a simulator elsewhere.

## Parts

Start from a [ready-made rocket](docs/ready-made-rockets.md), chosen by purpose and flight height. More than 180 motors, propeller drives, batteries, sensors and cameras from common shops are [included](docs/part-library.md). Got a design from OpenRocket? [Bring the `.ork` file along](docs/openrocket.md), and HopLab finds a rocket that does the same job and lands. To add your own parts, drop a file into Build, "Import parts":

- **Payload:** a `.zip` or a single `part.json` in the open [part format](docs/part-format.md). An [example](examples/light-sensor) takes a few lines
- **Solid motor:** a `.eng` file from [thrustcurve.org](https://www.thrustcurve.org)

A [student satellite](docs/satellites.md) the size of a can fits into the tall payload bay. The [kilometre rocket](docs/kilometre-rocket.md) takes it to about 1 km and lets it out there, launched from a [tower of stage truss](docs/launch-tower.md). Simulated only.

**Make** lays all printed parts out on the bed of [your 3D printer](docs/build-plan.md#print-plates), as few plates as possible, for Bambu Studio, OrcaSlicer, PrusaSlicer or Cura.

Strong motors need large tail fins and a different way of steering: [flight dynamics](docs/flight-dynamics.md) explains what we learned from thousands of simulated flights.

Two [cameras](docs/cameras.md) in a ring behind the nose film every flight: one looks to the horizon, one through a mirror down along the body. Two strips of copper foil on the body tube make the rocket its own [antenna](docs/antenna.md). [Telemetry](docs/telemetry.md) explains how to protect the radio link with a key and how to find the rocket when it goes silent.

The [sensor board](docs/sensor-board.md) reads all 50 sensors of the library. Its program is finished: copy one file, plug in the sensors. It also works as a data logger without a rocket: see [Measure](docs/measure.md).

`hoplab part <file or folder>` checks a part. Parts contain data only, never programs.

A [wind sensor](docs/wind-sensor.md) at the launch site takes one line of text a second: `wind=3.4 dir=270`.

## Solid motors

One to three motors that fire together, or **2 + 2**: two pairs, one after the other. The second pair ignites after the first has burnt out, and only if the rocket is upright, not spinning, above 8 m and still climbing. If anything is wrong it stays unlit and the rocket lands with it. HopLab picks the pause between the pairs so that the rocket stays slow enough for its propellers to steer.

How a real launch would work, and what is still missing for it: [docs/launch.md](docs/launch.md). What can go wrong and what we do against it: the [safety concept](docs/safety.md). The first step is a [hover on a tether](docs/hover.md) without a solid motor. You can already practise it in the simulator. How the igniter gets its current, and what keeps it from getting any: [docs/ignition.md](docs/ignition.md).

## Where this is going

The common goal: **an open, scalable rocket that takes payloads high, lands by itself and flies again.** The [roadmap](ROADMAP.md#our-common-goal) shows the steps on the way, what comes next and where help is wanted. One line of research: a [throttled, steerable engine](engines/hybrid-80n) that lands the rocket without propellers. You can fly it in the simulation: from version 0.2, choose **Throttled** in Build, with fixed or folding legs, and compare both rockets in Check.

## From the screen to the workshop

**Make** turns the project into a [build plan](docs/build-plan.md): STL files for all printed parts, a shopping list with prices and shops, a drill template, a building guide with a moving 3D picture for every step, and a wiring plan with settings for ArduPilot. Everything follows the project, so another battery or motor changes the parts too.

## How it is built

| Folder | Content |
|---|---|
| `internal/rocket` | parts, mass, balance, estimates and build checks |
| `internal/sim` | flight model, ArduPilot simulator, batch flights, failure cases |
| `internal/onboard` | flight script and parameters that run on the flight controller |
| `web/src/make` | printed parts, shopping list, building guide and wiring plan |
| `internal/hybrid`, `engines` | experiment with a [throttled, steerable engine](engines/hybrid-80n), simulation only |
| `internal/wiring` | turns the wiring diagram into a Lua program for the payload |
| `internal/measure` | sensor board without a rocket: live values, recordings, export |
| `internal/wind` | wind sensor at the launch site |
| `internal/link` | MAVLink connection: simulator, serial, Wi-Fi. Settings and calibration of the flight controller |
| `internal/flightlog` | records flights and reads `.tlog` and `.bin` files |
| `web/src/station` | windows of the ground station |
| `internal/server` | local web server, reachable from this computer only |
| `firmware` | program of the sensor board, with its tests in a chip emulator |
| `demo`, `internal/pilot` | the test drive in the browser and its simplified flight controller |
| `parts` | the part format, import and the built-in parts |
| `web` | user interface: React, three.js, React Flow |

**Program** decides what the payload does: triggers, modules with functions, filters and formulas, connected on a canvas. A trial flight plays back what started what, and a flight in real time shows it live, with the values every step and filter got. [Blueprints](docs/blueprint.md) save it as XML, and an AI agent can write one: HopLab makes the prompt, `hoplab blueprint` checks and flies the result.

**Safety boundary:** wiring can read values, switch payload outputs, record and report. It cannot reach propulsion, ignition or the parachute.

Interface development: run `hoplab -no-browser`, then `npm run dev` in `web`. `go test ./...` runs the tests, `HOPLAB_FLY=1 go test ./...` includes
simulated flights. `web/flows/complete.json` is a click-through of the whole workflow, `measure.json` one of Measure (server on port 8799).

## Results, 29 December 2026 (after 0.10.0: the legs now have drag, and the rocket falls slower)

A flight counts as landed below 1.5 m/s vertical and 1 m/s sideways speed, within 3 m of the launch point and upright. Standard rocket: one Klima D9-P,
100 g payload, fins, mean wind 0-6 m/s plus gusts.

| | Landed or handled safely | Touchdown |
|---|---|---|
| Normal flights | 100 of 100 landed | 0.5 m/s |
| Solid motor does not ignite | 20 of 20 stay on the ground | - |
| Solid motor ignites 3 s late | 20 of 20 landed | 0.5 m/s |
| Flight controller mounted 8° askew | 20 of 20 refuse to launch | - |
| Range sensor stuck | 20 of 20 landed | 0.5 m/s |
| Barometer 8 m too high, or drifting | 40 of 40 landed | up to 0.9 m/s |
| Radio fails after the ignition | lands, in the simulator and 5 of 5 times over a real Wi-Fi link that we cut | - |
| Battery with 25 % less thrust | 20 of 20 landed | 0.5 m/s |
| One of two motors does not ignite | 20 of 20 landed | 0.5 m/s |
| GPS lost while falling | 18 of 20 landed, 1 rough, 1 more than 3 m away | up to 1.1 m/s |
| One propeller lost | 20 of 20 under the parachute | 5.5 m/s |

**This shows that the control works under these assumptions, not that the real rocket lands.** Propeller thrust, spool-up, thrust loss while falling, drag and
the parachute are assumptions until the test bench has run. Simulated GPS is more accurate than real GPS.

- Without fins one of 24 rockets tipped over, even at low thrust and light payload. Use fins.
- Three D9 or E20 motors are too fast for the propellers with standard fins, and HopLab rejects this setup. With [moving flaps on large fins](docs/flight-dynamics.md#moving-fins-or-tilting-arms) three E20 landed in 30 of 30 flights, with large fixed fins in 21.
- Rockets suggested for 16 [OpenRocket designs](docs/openrocket.md) landed in 313 of 320 flights, 7 came down under the parachute.
- Commands [signed with a key](docs/telemetry.md#whom-the-rocket-obeys) arrived over a real ESP32, with a wrong key none did. The flight controller was simulated.
- ArduPilot 4.7.3 ignores the range sensor of external flight models. `internal/sim/sitl.go` works around it.
- On a busy computer the onboard scripts could stand still for seconds while the simulated rocket flew on. The simulation now waits for them (`internal/sim/pulse.go`): slowed down on purpose, 12 of 12 flights land instead of 6.

## Take part

Parts you measured, printed pieces that did not fit, sensors you tried: all of it helps. [How to contribute](CONTRIBUTING.md), with a [prompt for your agent](CONTRIBUTING.md#start-with-your-agent) that sets everything up. Please report security and safety problems [privately](SECURITY.md).

Using HopLab in research or teaching? [CITATION.cff](CITATION.cff) says how to cite it.

## Licence

| What | Licence |
|---|---|
| Programs: everything that is code, including the code that shapes the printed parts | [GPL-3.0-or-later](LICENSE) |
| Hardware: printed parts, drill templates, building guides, wiring plans and other designs HopLab produces from it | [CERN-OHL-S-2.0](LICENSES/CERN-OHL-S-2.0.txt) |
| Documents in `docs`, including the part format | [CC-BY-4.0](LICENSES/CC-BY-4.0.txt) |
| Parts | the `license` in their `part.json`; the library is CC0 |
| Name and logo ([`design`](design)) | use them to point to this project. Changed versions and kits of others need their own name |
| Work of others inside the programs | [THIRD-PARTY.txt](THIRD-PARTY.txt), [firmware/THIRD-PARTY.txt](firmware/THIRD-PARTY.txt), or `hoplab -licence` |

Apart from the name and the logo you may use, change, build and sell all of it. Whoever passes on a changed version shares the changes under the same terms (not needed for documents and CC0 parts). Your own projects, measurements and recordings belong to you.

`internal/onboard/copter.parm` and the explanations of the settings in `internal/onboard/params` come from [ArduPilot](https://github.com/ArduPilot/ardupilot/tree/Copter-4.7.3) (GPL-3.0). The optional street map comes from [OpenStreetMap](https://www.openstreetmap.org/copyright) (ODbL). Some packages contain its simulator, built from the unchanged version 4.7.3 with `build-sitl.sh`, except for one linker option on macOS.
Motor curves come from [ThrustCurve](https://www.thrustcurve.org), where they are marked as public domain. The curve of the AeroTech E20W is our own rough one. HopLab is not affiliated with any of the projects and manufacturers it names.

**No warranty.** This is an experiment. You are responsible for safety, permission and insurance wherever you fly.
