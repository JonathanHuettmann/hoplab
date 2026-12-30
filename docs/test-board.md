# Test board

A printed board with a grid of M3 holes. All electronics of the rocket lie flat on the desk, screwed down and easy to reach. Solder, measure and test here. When everything answers, it goes into the rocket.

Print files: HopLab lays all parts out for your printer, one 3MF file per plate, under **Make > 3D printing**. The test piece has a plate of its own. Single parts as STL: [test-board.zip](../web/public/test-board.zip), with a drawing of where everything goes.

**Status:** the test piece was printed on a Bambu Lab P3C on 29 December 2026, and M3 fits as designed. The board and the holders were printed the same day, and motors, motor controller, flight controller and GPS sit on it. Nothing is soldered yet. A test puts every screw and nut into its place and checks that nothing overlaps.

## Parts

| Count | File | |
|---|---|---|
| 1 | `test-piece` | the place of the motor controller, 40 x 40 mm. Print it first, try a nut and the board |
| 1 | `test-board` | 200 x 200 x 5 mm, 400 holes every 10 mm, a pocket for an ordinary M3 nut below each |
| 6 | `test-board-holder` | for everything without holes: GPS, receiver, live data, sensors, XT60. Two cable ties or a sticky pad hold it |
| 4 | `test-board-motor` | propeller motors, screwed on from below with M3 x 8 |
| as needed | `test-board-link` | joins several boards, the grid goes on |

**Print:** PETG, no supports. No filament with carbon, it can conduct. The board needs only 2 walls and 15 % infill.

## Build

1. Put the motor controller on the test piece. All four screws have to go through, and a nut has to stay in its pocket. Too loose or too tight? Change `NUT` in [testboard.ts](../web/src/make/testboard.ts).
2. Print the board. Put nuts only where something goes. The screw pulls them in. Lock nuts are too high.
3. Motor controller and flight controller have fixed places: their hole spacing is 25.5 and 30.5 mm, and four holes of the grid sit exactly there. Use nylon spacers.
4. Everything else goes on the holders. Keep the GPS away from the motor controller, its currents disturb the compass. Its thick smooth side is the antenna and points up, the side with the socket lies below. It rests on its metal cap, socket and plug hang free beside the holder.
5. With M3 x 8 for the holders the underside stays flat.

## Rules

- **Never run a propeller on this board.** Use the [thrust stand](thrust-stand.md)
- The 8-pin plugs of motor controller and flight controller have [plus and minus swapped](build-plan.md#wiring-plan). Measure before the first power
- First power over USB, then the battery with a current limiter ("smoke stopper")
- The battery lies beside the board, not on it
