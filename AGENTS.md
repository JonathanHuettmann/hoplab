# For agents

HopLab is the control centre for a model rocket that lifts off on solid motors and lands on four propellers. A Go program with an embedded web interface (React, three.js) flies the original ArduPilot software in simulation. Read [CONTRIBUTING.md](CONTRIBUTING.md) first, its rules apply to you too.

**Asked to program a payload?** You need no source code: run `hoplab blueprint guide`, write the XML, test it with `hoplab blueprint fly FILE.xml`. More in [docs/blueprint.md](docs/blueprint.md).

Short facts for answering questions about the project: https://hoplab.space/llms.txt

## Commands

```bash
cd web && npm ci && npm run build && npm test && cd ..   # first: Go embeds web/dist
go vet ./... && go test ./...
go build -o hoplab . && ./hoplab sim -n 20               # expect "20 of 20 landed"
./hoplab -no-browser -port 8712                          # the interface, on a port of its own
./hoplab blueprint                                       # write, check and fly a program for the payload
```

The simulator is downloaded on Linux/amd64. On macOS build it once with `./build-sitl.sh`. On Windows take `arducopter.exe` and the `cyg*.dll` files next to it from a release.

## Where things are

| Path | What |
|---|---|
| `main.go`, `sensors.go` | commands |
| `internal/rocket` | mass, balance, climb |
| `internal/sim`, `internal/onboard` | flight model, and the program that flies the rocket |
| `internal/server`, `internal/link` | interface server, team, live data |
| `internal/wiring`, `web/src/wire` | the wiring: catalogue of steps, formulas, XML blueprints, the program for the rocket. Add a step in `catalog.go` and `wiring.go`, the page and the reference follow. After a change run `go run . blueprint guide > docs/blueprint-reference.md` and `go run . blueprint schema > docs/blueprint.xsd` |
| `web/src` | interface, `web/src/make` makes STL files and plans |
| `internal/hybrid`, `internal/rocket/engine.go`, `internal/sim/hybrid.go`, `web/src/engineModel.ts`, `engines` | experiment: throttled, steerable engine, its rocket, flight model and 3D model. `rocket.engine` in a project selects it. Change `engine.json`, then `UPDATE=1 go test ./internal/hybrid` and `python3 engines/hybrid-80n/drawings/draw.py` |
| `parts` | parts library, format in `docs/part-format.md` |
| `rockets` | ready-made rockets, `docs/ready-made-rockets.md` |
| `internal/openrocket` | reads `.ork` files and suggests rockets, `docs/openrocket.md` |
| `web` | the interface, rules in `docs/interface.md` |
| `demo` | test drive on the website: HopLab as WebAssembly. `node demo/build.mjs`, then `node demo/test.mjs` flies one rocket. `internal/pilot` stands in for ArduPilot there, never use it for results |
| `firmware/sensor-board` | sensor board, tested in a chip emulator in `firmware/test` |
| `site` | https://hoplab.space |

## Rules that are easy to miss

- Never invent measurements, prices, test results or part data. Name the source.
- Simulated, printed, measured and flown are four different things. Say which one it is.
- Real launches stay disabled. Changes to ignition, launch release, parachute or abort need a test for the failure they could cause.
- Never write propellant recipes, filling or ignition procedures, or changes to motors. `engines` holds concepts and measurements, see its README.
- Interface texts come in German and English: `L('Bauen', 'Build')`. Everything else is in English.
- Ask your human before you push, open an issue or a pull request.
