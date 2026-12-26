# Part library

HopLab comes with parts you can buy, so a team can start without measuring anything. They are in `parts/library`, one folder per part in the [open part format](part-format.md), data under CC0.

| Kind | Parts | Where the data comes from |
|---|---|---|
| Solid motors | 28: Klima, Estes, Quest, AeroTech, Cesaroni, TSP. 18 to 29 mm for the standard rocket, 38 mm for the kilometre rocket | Thrust curves from thrustcurve.org that are marked as public domain |
| Propeller drives | 65: T-Motor from F1408 to V2306.5 with 3.5 to 5.1 inch propellers | Thrust tests by the manufacturer |
| Batteries | 25: CNHL, Tattu, Gaoneng, BosLipo, SLS, Dogcom, BetaFPV. 3, 4 and 6 cells | Pages of the shop FPV24 |
| Sensors | 50 boards by Adafruit | Shop pages. Mass and size are estimated where the shop does not give them |
| Cameras, video, beepers | RunCam, Insta360, DJI, Seeed, VIFLY | Manufacturers, shops and reviews |

Every battery, drive and solid motor is checked in `go test`: there has to be at least one rocket that can use it. Only a few combinations have been flown in the simulator, so use Check before you buy.

**Good to know**

- **Prices** are from 24 December 2026 and change quickly. The link leads to the page they come from.
- **Sensors need a small computer.** The rocket reads text lines (see `signals` in the format). One [sensor board](sensor-board.md) reads all of them, and its program comes with HopLab. The mass of a sensor part includes such a board (2.2 g) and a holder (5 g), so several sensors are a little lighter than HopLab says.
- **Cameras** sit in the [camera ring](cameras.md) behind the nose. Two models fit so far, the Seeed XIAO ESP32S3 Sense and the RunCam Thumb Pro; other cameras travel in the payload bay.
- **Cameras without a wire** (RunCam, Insta360, DJI) have to be started by hand before launch.
- **Strong motors** make the standard rocket too fast for its propellers. It then needs [large tail fins](flight-dynamics.md) or faster propellers; HopLab proposes what works. Motors of 29 mm fit only one at a time.
- **Solid motors:** some need an age check, a licence or are not sold in every country. Ask the shop.

Missing something? Import it in Build or add a folder to `parts/library`.
