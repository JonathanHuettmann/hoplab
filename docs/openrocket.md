# Designs from OpenRocket

[OpenRocket](https://openrocket.info) designs rockets that come down on a parachute. HopLab builds rockets that land. Bring a design along and see what it takes.

## How to

1. Open a `.ork` file: **Projects → From a file**, **Ready-made rockets → From OpenRocket**, or drop it on **Build**
2. Pick the motors and tick what flies along as payload
3. Choose one of the rockets HopLab offers and press **Use**
4. Fly it in **Test flight**

It also works in the [test drive](https://hoplab.space/demo/). The file stays on your computer.

## What HopLab takes over

| From the design | In HopLab |
|---|---|
| Motors of the chosen configuration | the same motor from the library, the thrust curve inside the file, or one you add |
| Mass components you tick | modules called "Any payload", with name, mass and height |
| Height of the stored simulation | the target for the second suggestion |

Everything else stays behind: nose, tubes, fins, stages, boosters, parachutes. A rocket that lands needs room for propellers, battery and legs, so HopLab brings its own airframe. It weighs about 1.1 kg, the kilometre rocket about 3 kg. That is why a design of 70 g flies much higher on the same motor.

## What HopLab offers

- **With your motors**: as many of them as HopLab can take. Several motors have to fit side by side.
- **About the same height**: the motor from the library that comes closest.

Only rockets that pass all design rules are on the list. The heights are quick estimates: for 77 of 78 combinations of motors we tried, a test flight came within 25 percent.

## If something is missing

- **No thrust curve:** only OpenRocket 26.11 (a beta in December 2026) stores curves in its files, 24.12 does not. HopLab knows [common motors](part-library.md). For any other, get the `.eng` file from [thrustcurve.org](https://www.thrustcurve.org) and press **Add thrust curve**.
- **No height:** run a simulation in OpenRocket and save again.
- **Payload too heavy:** the standard rocket carries 350 g in the tall bay. The kilometre rocket carries more only as a satellite that leaves near the top. Drop the payload here and add the satellite in **Build**.

## For developers

The reader is [internal/openrocket](../internal/openrocket). It accepts zipped, gzipped and plain files. `POST /api/openrocket` takes the file as the body and answers with the design and the options, `take=motor` or `take=height` returns a finished project.

```
curl -H "X-HopLab: 1" --data-binary @rocket.ork "http://localhost:8711/api/openrocket"
```

To fly every suggestion for a folder of designs:

```
HOPLAB_ORK='/path/to/designs/*.ork' HOPLAB_FLIGHTS=10 go test -timeout 0 -v -run TestFlyOpenRocket ./internal/server
```

Ideas for next steps: the way back, a HopLab rocket as `.ork` file, and component databases.
