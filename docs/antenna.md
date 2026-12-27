# The rocket as an antenna

The body tube is 540 mm of free space in the best place: high up, away from the propellers. Two strips of copper foil on the outside turn it into the antenna. They weigh about a gram and do not stick out into the wind.

**Status: computed, not built.** The numbers below come from the antenna simulator NEC2 ([script](../tools/antenna/antenna.py)). Nobody has measured them on a real rocket yet.

## Why two

A normal antenna standing upright sends to the horizon and almost nothing along its own axis. For a rocket that is the worst case: at the top of the flight the ground station is almost straight below. So one antenna runs **along** the tube and one **around** it on the other side. The receiver always uses the better one.

Gain at 868 MHz in dBi, worst direction over a full roll. More is better, 6 dB is twice the range:

| Ground station seen from the rocket | Along the tube only | Both |
|---|---|---|
| straight down | -19 | **-5** |
| 10 degrees beside that | -15 | **-7** |
| 30 degrees | -8 | -8 |
| 60 degrees | 0 | 0 |
| at the horizon | -1 | -1 |

The simulation includes propeller arms, struts, battery and the cable to the nose. The second antenna closes the hole straight down, which matters most for the kilometre rocket.

## How far

Rocket 1 km high, ground station 100 m from the pad, simple ground antenna (2 dBi), worst roll angle:

| Radio | Along only | Both |
|---|---|---|
| 25 mW at 868 MHz | -93 dBm | -81 dBm |
| 100 mW at 2.4 GHz | -104 dBm | -81 dBm |

Radios with LoRa, such as ExpressLRS, still receive far weaker signals than that. Ordinary Wi-Fi has little or no reserve left. Plan with 10 to 20 dB less than computed: polarisation, a body in the way and other transmitters all cost signal.

We measured what Wi-Fi does between houses: a small ESP32 board with its antenna on the circuit board lost no packets up to 20 m, and more than half of them at 30 m, probably because of other networks nearby. So:

- **Standard rocket, up to 160 m:** Wi-Fi can work on an open field. Test the range on the ground first.
- **Kilometre rocket:** use [ExpressLRS in MAVLink mode](https://www.expresslrs.org/software/mavlink/) at 868 MHz with dual-band hardware (LR1121), older 868 MHz hardware is slow for this. One radio then carries both the live data and the switch that stops the rocket.

Power and channels are regulated and differ between countries. In Europe use a radio in its EU setting.

## Build it

In **Make**, "Antennas on the tube", choose the band. You get a template to wrap around the tube, the extra items in the shopping list and the steps.

| | 868 MHz | 2.4 GHz |
|---|---|---|
| Foil | 6 mm wide | 6 mm wide |
| Computed length, along / around | 159 / 163 mm | 55 / 55 mm |
| Length in the template (5 % longer, to trim) | 167 / 171 mm | 58 / 58 mm |
| Impedance | about 60 / 70 ohms | about 80 / 65 ohms |

1. **The tube must be cardboard, printed plastic or glass fibre.** Carbon fibre and metallic paint block the radio.
2. Stick on the foil, 450 mm above the bottom of the tube, with a gap of 2 mm in the middle of each antenna. Solder the core of the coax cable to one half and the shield to the other.
3. **Trim.** The tube slows the waves a little, so the antennas start too long. Shorten both ends evenly until an antenna analyser shows the best match at your frequency. It has to reach that frequency: a NanoVNA-H4 (about 70 euros) ends at 1.5 GHz and is enough for 868 MHz, 2.4 GHz needs something like a LiteVNA 64 (up to 6.3 GHz, 140 to 200 euros). An SWR below 2 is good.
4. Paint over it with ordinary paint and measure again.
5. Use a receiver with two antenna sockets, for example the [Radiomaster XR3 Nano](https://www.rotorama.com/product/radiomaster-xr3-nano). An ESP32 with one socket gets the antenna along the tube, or the one around it for flights above about 300 m.

The parachute lies behind the antennas. Keep its cords away from the solder joints.

## On the ground

Do not point the tip of a rod antenna at the rocket, that is its blind spot too. A flat antenna (patch) lying on its back below the flight path works well, and a circularly polarised one hears both antennas of the rocket equally.

## What would help

- Measure the match on a real tube, and tell us the length you ended up with
- Fly it: signal strength against height, along only and both
