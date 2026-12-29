# Cameras

Two cameras sit in a ring of their own **right behind the nose**, not in the payload bay. So every rocket can film, the bay stays free, and the release of a satellite is in the picture.

| Camera | View |
|---|---|
| Hood with window | straight to the horizon |
| Hood with mirror | down along the body: hatch, propellers, ground, landing |

The camera at the window looks between arm 1 (right) and arm 3 (front), the one at the mirror between arm 2 (left) and arm 4 (back).

Both cameras stand in the ring and look out to opposite sides. A small mirror at 45 degrees turns one view downwards, so no camera has to stick out into the wind. The two hoods have the same shape, so they brake the rocket evenly on both sides.

**Status: nobody has built the ring yet.** The parts fit on the computer. The program compiles for the real board, and its video files were checked on a PC with test pictures, also after a cut in the middle. It has not run on a camera.

## Choose cameras

Select **Cameras** in Build. The ring always holds two of the same kind. Below the list you decide when they record, for example "Engine burning: video on". The same rules appear in Program.

What fits: 21.5 mm high at most, and small enough to stand back to back in the tube. That is 18 x 21 x 15 mm for the Seeed XIAO in the standard rocket. The kilometre rocket is wide enough for a RunCam Thumb Pro. Add your own camera as a [part](part-format.md) with its size, and HopLab tells you whether it fits.

## What it costs

| | Standard | Kilometre |
|---|---|---|
| Length | 34 mm | 34 mm |
| Mass with two XIAO cameras | 54 g | 84 g, estimated |
| Drag area of the hoods | 5 cm², estimated | 5 cm², estimated |

HopLab counts all of this in height, balance and test flights. Take the cameras out in Build and compare.

## Build it

**Make** has the printed parts (ring, tray, two hoods), the shopping list and the steps. Two things to know:

- Use a **first surface mirror**, 25 x 25 x 1 mm. An ordinary mirror shows a faint second image.
- A mirror picture is reversed. Set `MIRROR = true` for that camera, or flip the video afterwards: `ffmpeg -i V0001.AVI -vf hflip down.mp4`

## Program for the Seeed XIAO ESP32S3 Sense

[`examples/camera/camera`](../examples/camera/camera/camera.ino) records video (1280 x 720, motion JPEG) and photos on a memory card. It listens to the two outputs of the rocket:

| Flight controller | XIAO |
|---|---|
| output "Video" | D0 |
| output "Shutter" | D1 |
| 5V, GND | 5V, GND |

Both cameras share these four wires, they branch in the payload bay. Make shows the numbers of the outputs and a drawing of every wire.

Solder on the back of the XIAO: the camera board covers its front. 5V is printed there as VUSB. In the ring the USB sockets point up, because the lens sits at that end.

1. In the Arduino IDE choose the board `XIAO_ESP32S3` and PSRAM `OPI PSRAM`, then upload.
2. Put in a memory card of up to 32 GB, formatted as FAT32.
3. The lamp is on while it records. Fast blinking means: no camera or no memory card.

The program saves the state of the file every two seconds, so a hard landing costs little.
