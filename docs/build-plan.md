# Build plan

**Make** in HopLab creates everything you need to build the rocket of the open project, in four tabs: building guide, 3D printing, shopping list, soldering and electronics.

- **3D printing:** one STL file per part, already turned the right way for the print bed, with number, size and weight
- **Shopping list:** everything that is not printed, with shop and price where we know them. Tick what you already have and the sum follows. Also as a CSV table
- **Drill template** for the body tube, 1:1, and the same positions as numbers
- **[Test board](test-board.md):** a printed grid that holds all electronics on the desk before they go into the rocket
- **Building guide:** about 50 steps, each with a 3D picture you can turn or a close-up of the board you are soldering, the parts it needs and where they go. The page remembers your step
- **Soldering:** tools, wire sizes, how much to strip, iron temperatures, and what to do when a joint goes wrong
- **Wiring plan:** every wire from pad to pad, as a drawing, with a settings file for ArduPilot

"Download everything" puts all of it into one ZIP file, together with the project.

## Draft

**Version 0.1. Nobody has printed or loaded these parts yet.** A test checks for a dozen different rockets that every part is a closed body in one piece, fits on a print bed of 250 mm, and that no two parts sit in the same place. It cannot tell whether a part is strong enough. Another test cuts every part into layers of 0.2 mm, the way it lies on the bed: nothing may start in the air, no wall may be thinner than one line, overhangs without supports end after 1.25 mm unless a bridge carries them, and tall parts on a small foot get a brim. Print the test ring first, then the rest. Test arms, motor plates and legs under load before anything flies.

Please report what fits and what breaks.

## Building guide

The guide is made from the same shapes as the printed parts, so it follows your rocket: other legs, motors, cameras or modules change the steps. New parts are orange and move to their place, grey ones are already mounted. Bought parts are drawn as simple shapes. "As PDF or on paper" makes a booklet, the ZIP contains it as `building-guide.html`.

`npm test` checks that every printed part is used exactly once, that the screws add up to the shopping list and that the parts of a leg fit together. It checks that the cables in the pictures run through openings and not through parts. It also moves every part along its way into the body and stops when something is in the way, and it pushes the battery plug, the 8-pin plug and the loose plug through every hole they have to pass. An earlier version had no opening for the battery plug. It cannot tell whether a hand and a screwdriver fit in. If a step does not work, open an issue.

Of the 1 km rocket only the [bay with its hatch](kilometre-rocket.md#the-bay-with-its-hatch) can be printed so far, with its own guide. The rocket with the throttled engine has no printed parts yet.

## What switches what

A table in **Make** and **Program** lists everything the software sets off on your rocket: propellers, solid motor, parachute, hatch, [tail flaps](flight-dynamics.md#moving-fins-or-tilting-arms), payload. For each it names the moment, the hardware behind it and the output, and says whether that hardware is designed, missing or locked.

## Cables

- **A tower instead of loose boards:** three printed posts join the deck of the flight controller and the servo deck. Solder, test and tidy up on the desk, then put it into the rocket as one piece
- **Cut everything first:** one step lists every wire with its length. A test measures the cables in the 3D model and fails if a length would be too short
- **Tick every wire:** before the first power, the guide lists each wire from pad to pad, on screen and on paper
- **Arms hold from outside:** the screw of each arm sits in the arm ring, so a broken arm comes out without opening the rocket
- **Slits for cable ties** sit beside every opening for cables. At the servo deck and the bay floor they take the pull when the parachute tears the plug apart
- **One way for each cable:** battery cable on one side of the battery, 8-pin cable and range sensor on the other, GPS and payload straight up along the front of the bay. The guide draws them in colour

## Range sensor

It sits in a small housing on the body tube, right below the arm ring, between arm 1 (right) and arm 3 (front). From there it sees the ground between leg and fin, its cable goes straight into the tube, and nothing moves when a leg springs in. A test checks that no leg, foot or fin gets into the beam.

- Glue the housing over the 6 mm hole, screw the sensor in from below
- Its lenses are 27 cm above the ground while the rocket stands. The settings file tells the flight controller (`RNGFND1_GNDCLR`), for wide or high legs with their own number. So load the settings file of **your** rocket
- With tail flaps their servos need that place. Then the sensor hangs on a leg, 10 cm above the ground

## Cameras

[Where they sit, which one looks where and how they are wired](cameras.md). The guide has a drawing of both boards.

## Wiring plan

Drawn for the boards of the shopping list. The names of the pads were read from product photos and manuals. **Nobody has built it yet.** Compare every pad with your board, makers change them.

- **Plus and minus are swapped** between the 8-pin plugs of the OddityRC H743 (`+ - 1 2 3 4 C R`) and the GEPRC Taker E55 (`- + 1 2 3 4 C T`). A straight cable destroys the flight controller. Some cables from the bag also run in mirror image, the first wire ends at the last pin: then all eight are wrong. Measure every wire before the first power
- **The boards in the guide** are our own drawings to scale, with every pad where the maker's plan shows it. Only the pads of the current step are coloured. Boards of another revision can differ: what is printed on yours is right
- **Two hole patterns:** the motor controller has 25.5 x 25.5 mm, the flight controller 30.5 x 30.5 mm. They do not stack
- **The payload plug** comes apart when the parachute opens. GPS, sensors and cameras run through it
- **The igniter output stays open.** HopLab does not launch real rockets with a solid motor yet. The [igniter circuit](ignition.md) is a separate drawing, for review
- **`flight-controller.parm`** sets ports and outputs for the firmware MatekH743. One real board (OddityRC H743, ArduPilot 4.7.3) has taken all of them, with no devices connected yet. Some settings only appear after a restart, so load the file, restart and load it again. Read every line, and calibrate voltage, current, compass and accelerometers yourself

Sources: [flight controller](https://www.fpv24.com/de/oddityrc/oddityrc-h743-fc-flight-controller), [its manual with all pads](https://www.rotorama.de/assets/docs/9b6e51a195624311d0241c071e52e47e/54379-1/manual-oddityrc-h743-de.pdf), [dimensions of the motor controller](https://geprc.com/product/geprc-taker-f722-bl32-e55a-se-stack/), [GPS](https://www.fpv24.com/de/hglrc/hglrc-m100-pro-gps-qmc5883l-compass-fpv), [XIAO ESP32S3](https://wiki.seeedstudio.com/xiao_esp32s3_getting_started/), [QT Py RP2040](https://github.com/adafruit/Adafruit-QT-Py-RP2040-PCB), [its pins in ArduPilot](https://ardupilot.org/copter/docs/common-matekh743-wing.html), [motor controller](https://www.fpv24.com/en/geprc/geprc-taker-e55-96k-bl32-4-in-1-55a-36s-esc), [range sensor in ArduPilot](https://ardupilot.org/copter/docs/common-mtf-01.html), [live data](https://dronebridge.gitbook.io/docs/dronebridge-for-esp32/hardware-and-wiring).

## Your tube

We found no shop that lists a cardboard tube of exactly 70 x 1 x 540 mm. Measure the one you get and enter outside diameter and wall. All parts follow, from 68 to 76 mm. Or print the tube in three pieces; that adds roughly 100 g.

**Soldering:** the first step on the desk shows how a wire goes on a pad: strip only as much as the pad is long, 2 mm on the flight controller, so that the insulation reaches up to the pad. Pads there are only 0.7 mm apart. Before the first power from the battery one step shows the way of the 8-pin cable from the motor controller to the flight controller.

**Start with the test ring.** It is a slice of the tube, 26 mm high. Together with the lower coupler and the ring of the heat shield it shows after about half an hour of printing (32 minutes and 20 g according to Bambu Studio) whether decks slide, couplers fit and screws hold on your printer. If not, change the play before you print the rest. On 29 December 2026 it was printed for the first time, on a Bambu Lab P3C: with the usual play of 0.2 mm the parts slide, and the three screws hold.

**A printed tube has a rib inside, and every deck a groove for it.** That idea came from this first print: it was hard to turn a deck until its holes met those of the tube. Now a deck fits at one angle only. A small funnel at every hole leads the screw in. A bought tube has no rib, there the decks have no groove either.

**Of a printed tube only the lower joint is glued.** The upper piece slides 41 mm into its coupler, and the three screws of the servo deck hold it. So the electronics go in while the body is open, and three screws open it again later. These screws carry the pull of the parachute, as they do in a tube of one piece. Nobody has loaded this joint yet: pull on it with ten times the weight of the rocket before you trust it.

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

## Print plates

**Make** lays all parts out on the bed of your printer. Choose one of more than 50 printers or type in the size of your own, choose the slicer, and download one 3MF file per plate. The parts keep their places, small ones lie inside the rings of large ones. The standard rocket with cameras needs 3 to 4 plates on a bed of 256 x 256 mm.

**The test fit comes first and has a plate of its own:** test ring, lower coupler and heat shield ring, or the controller deck if you buy the tube. Print it, see whether everything slides, change the play if not, and only then start the large plates.

![All parts of the standard rocket on four plates](images/print-plates.png)

- **Heat:** the solid motor tube gets a plate of its own, because it must not be PETG. Printing everything in ASA, ABS or PC? Then one switch puts it with the others.
- **Parts with a star** need more walls, supports or a brim. PrusaSlicer reads these settings from the file, elsewhere you set them by hand.
- **Several colours:** Build has three colours for body, accents and inside. Make gives each one its own plates. With mixed colours the printer changes filament in nearly every layer: five parts in three colours took 1,100 changes and 11.3 hours in Bambu Studio 2.9.2. If you want it anyway, choose "Mixed": a corner of 60 x 60 mm stays free for the prime tower.
- **One failed print costs the whole plate.** Use fewer parts per plate if your printer is not reliable yet: a larger spacing does that.
- Models that come with imported parts are not on the plates. Download them from the list of parts.

Checked on 26 and 27 December 2026 by slicing plates with PrusaSlicer 2.7 (CORE One), OrcaSlicer 2.5 (Bambu Lab P2S) and Bambu Studio 2.9.2 (Bambu Lab P3C). We have not tried Cura. For the 65 parts of the standard rocket with cameras, Bambu Studio estimates 6.1 + 4.0 + 0.3 + 1.0 hours on the P3C, before the extra walls and supports of the parts with a star. The slicing found three parts that would have printed badly: the camera hoods, the heat shield ring and the leg brackets of the arm ring. They are corrected. **If you downloaded files before version 0.6, download them again.** With the body tube printed as well, Bambu Studio estimated 5.7 + 5.9 + 5.0 + 1.0 hours for 74 parts and 586 g on 28 December. Its only remarks were supports for the parts that have a star for it. Nobody has printed a plate yet.

The printers are listed in [`printers.ts`](../web/src/make/printers.ts). Yours is missing? Add one line.

## Glued joints

The legs hold on epoxy: carbon rods in printed ends. Joe Barnard of BPS.space broke about 100 epoxy joints on glass fibre ([video](https://www.youtube.com/watch?v=YA1ME6kN2gI)). His own caveat: few samples each, not a laboratory. What he found:

- **Cleaning decides whether joints are alike.** Acetone for 10 seconds, then isopropyl alcohol on a lint-free cloth gave the most even results, with or without sanding before.
- Sanding alone gave the strongest single joints, but also some of the weakest. Use fresh sandpaper for every part.
- Air bubbles weaken the glue. Stir slowly.
- What counts is the strength you reach every time, not the best one.

For our parts that means: roughen and clean the carbon rods this way. **Keep acetone away from printed parts**, it dissolves ASA and ABS and attacks PETG; roughen them and use the alcohol only. Then pull hard on every joint after 24 hours. We have not tested any of these joints ourselves.

## Licence

The printed parts, the drill template, the building guide and the wiring plan are open hardware under [CERN-OHL-S-2.0](../LICENSES/CERN-OHL-S-2.0.txt). You may build and sell them. If you pass on changed parts, share the changed files too. The ZIP contains a note about this.

## Change the parts

The parts are described in [`web/src/make/cad.ts`](../web/src/make/cad.ts), with dimensions in millimetres above the ground, the steps in `assembly.ts` and the wiring in `wiring.ts` beside it. After a change run `npm test` in `web`.

## If the flight controller does not show up on USB

- **It stays dark on a USB-C to USB-C cable:** use a cable with USB-A on the computer side. Ours only got power that way.
- **Linux, port busy right after plugging in:** ModemManager looks at every new serial port first. Wait half a minute.
- **Memory card:** at most 32 GB, FAT32. Put it in and take it out only without power.

## Which side of the flight controller is the front?

On the OddityRC H743 with ArduPilot for MatekH743 it is **the side with the USB socket**, with the big processor on top. **The printed arrow points 90° to the side.** We measured it on a real board: raise the USB side and the pitch goes up. If you mount it along the arrow, the rocket steers in the wrong direction.

Test every board like this before the first flight, other makes may differ: raise the front, the pitch has to go up. Raise the left side, the roll has to go up. If not, turn the board or set `AHRS_ORIENTATION`.
