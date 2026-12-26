# Build plan

**Make** in HopLab creates everything you need to build the rocket of the open project:

- **3D printing:** one STL file per part, already turned the right way for the print bed, with number, size and weight
- **Shopping list:** everything that is not printed, with shop and price where we know them. Tick what you already have and the sum follows. Also as a CSV table
- **Drill template** for the body tube, 1:1, and the same positions as numbers
- **Building guide:** about 30 steps, each with a 3D picture you can turn, the parts it needs and where they go
- **Wiring plan:** every wire from pad to pad, as a drawing, with a settings file for ArduPilot

"Download everything" puts all of it into one ZIP file, together with the project.

## Draft

**Version 0.1. Nobody has printed or loaded these parts yet.** A test checks for a dozen different rockets that every part is a closed body in one piece, fits on a print bed of 250 mm, and that no two parts sit in the same place. It cannot tell whether a part is strong enough. Print one deck first, check the fit, then the rest. Test arms, motor plates and legs under load before anything flies.

Please report what fits and what breaks.

## Building guide

The guide is made from the same shapes as the printed parts, so it follows your rocket: other legs, motors, cameras or modules change the steps. New parts are orange and move to their place, grey ones are already mounted. Bought parts are drawn as simple shapes. "As PDF or on paper" makes a booklet, the ZIP contains it as `building-guide.html`.

`npm test` checks that every printed part is used exactly once, that the screws add up to the shopping list and that the parts of a leg fit together. It cannot tell whether a hand and a screwdriver fit in. If a step does not work, open an issue.

Of the 1 km rocket only the [bay with its hatch](kilometre-rocket.md#the-bay-with-its-hatch) can be printed so far, with its own guide. The rocket with the throttled engine has no printed parts yet.

## What switches what

A table in **Make** and **Wire** lists everything the software sets off on your rocket: propellers, solid motor, parachute, hatch, payload. For each it names the moment, the hardware behind it and the output, and says whether that hardware is designed, missing or locked.

## Wiring plan

Drawn for the boards of the shopping list. The names of the pads were read from product photos and manuals. **Nobody has built it yet.** Compare every pad with your board, makers change them.

- **Plus and minus are swapped** between the 8-pin plugs of the OddityRC H743 (`+ - 1 2 3 4 C R`) and the GEPRC Taker E55 (`- + 1 2 3 4 C T`). A straight cable destroys the flight controller
- **The payload plug** comes apart when the parachute opens. GPS, sensors and cameras run through it
- **The igniter output stays open.** HopLab does not launch real rockets with a solid motor yet. The [igniter circuit](ignition.md) is a separate drawing, for review
- **`flight-controller.parm`** sets ports and outputs for the firmware MatekH743. Untested on a real board: read every line, and calibrate voltage, current, compass and accelerometers yourself

Sources: [flight controller](https://www.fpv24.com/de/oddityrc/oddityrc-h743-fc-flight-controller), [its pins in ArduPilot](https://ardupilot.org/copter/docs/common-matekh743-wing.html), [motor controller](https://www.fpv24.com/en/geprc/geprc-taker-e55-96k-bl32-4-in-1-55a-36s-esc), [range sensor in ArduPilot](https://ardupilot.org/copter/docs/common-mtf-01.html), [live data](https://dronebridge.gitbook.io/docs/dronebridge-for-esp32/hardware-and-wiring).

## Your tube

We found no shop that lists a cardboard tube of exactly 70 x 1 x 540 mm. Measure the one you get and enter outside diameter and wall. All parts follow, from 68 to 76 mm. Or print the tube in three pieces; that adds roughly 100 g.

| Setting | Meaning |
|---|---|
| Outside, Wall | the body tube |
| Play | gap between parts that slide into each other, on each side. 0.2 mm suits most printers |

## Payload bay with windows

A printer cannot make a clear wall: even transparent PETG turns milky, because light scatters at every layer. So the bay can be printed as a frame with three struts, and a rolled sheet of clear film closes it from inside. Switch it on in Build, "Payload bay". The film springs outwards against the struts, floor and nose hold it, and it can be replaced without glue.

- **Film:** PETG or polycarbonate, 0.3 mm. The shopping list gives the size to cut. Acrylic splinters in a hard landing
- **Print:** supports below the upper ring, slowly
- **Sun:** a clear bay warms up. Do not trust a temperature sensor in it, and keep the rocket in the shade before launch
- **Radio:** film and frame let radio through, carbon and metallic coatings do not

Drawn and checked for fit on the computer, not printed yet. The kilometre rocket does not have this option.

## Material

- **PETG** for most parts, 0.2 mm layers, 3 walls, 25 % infill
- **Arm hub and arm ring:** 5 walls, 50 % infill
- **Solid motor tube:** ASA, ABS or PC, lined with a paper motor tube
- **Heat shield:** never print it. Use aluminium or glass fibre

The weights assume solid parts, so real ones come out a little lighter. Weigh the finished rocket and compare it with Build.

## Licence

The printed parts, the drill template, the building guide and the wiring plan are open hardware under [CERN-OHL-S-2.0](../LICENSES/CERN-OHL-S-2.0.txt). You may build and sell them. If you pass on changed parts, share the changed files too. The ZIP contains a note about this.

## Change the parts

The parts are described in [`web/src/make/cad.ts`](../web/src/make/cad.ts), with dimensions in millimetres above the ground, the steps in `assembly.ts` and the wiring in `wiring.ts` beside it. After a change run `npm test` in `web`.
