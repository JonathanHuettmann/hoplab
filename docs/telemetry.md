# Telemetry you can rely on

The rocket lands without radio. Telemetry has three other jobs: tell you before the launch that everything is fine, tell everybody on the field what is happening, and tell you afterwards where the rocket is and what it did.

One radio cannot do all three. The usual answer in high power rocketry is several simple ways that do not depend on each other.

## Four ways

| | What | If it fails |
|---|---|---|
| 1 | **Memory card** of the flight controller: everything, many times a second | The radio has a copy with gaps |
| 2 | **Live data** by Wi-Fi or ExpressLRS into HopLab | The rocket lands anyway. The card has the flight |
| 3 | **Tracker** with its own GPS, its own radio, its own battery | You have the last position from 2 |
| 4 | **Eyes.** Whoever sees it land points there and stays put | |

The tracker is what HopLab's rockets were missing. A dead battery or a crashed flight controller silences 1 and 2 at the same moment, and that is exactly when you have to search.

- **Which one:** for example the [Seeed T1000-E](https://wiki.seeedstudio.com/t1000_e_intro/): 32 g, 700 mAh, LoRa, about 40 dollars, needs a second LoRa device on the ground. It is in the part library, choose it in **Build**. We have not flown it yet.
- **Set the region** (EU 868 in Europe) and a channel with your own key in the Meshtastic app. The default channel is readable for everybody.
- **Where:** in the payload bay, away from battery, carbon and copper foil.
- **When:** for every flight you may lose sight of. For the kilometre rocket always, and one more in everything that separates from it.

## Before the launch

**Ground station**, "Connect a real rocket" shows it under **Radio**:

| Line | Means |
|---|---|
| Data arrives | how many messages of the rocket get through |
| **The rocket hears you** | HopLab sends a number every second and the rocket has to send it back. Good reception alone does not prove this direction |
| It obeys only you | see below |
| GPS | satellites and how exact it thinks it is |
| Recording on board | the flight controller says that its card works |

Then the range test from the checklist: carry the rocket 50 steps away and turn it in every direction. Both directions have to stay green.

**Say aloud** makes the computer call out "signal lost", "signal back" and the flight phases, so nobody has to look at a screen. If the signal is lost, HopLab shows the last height, direction and coordinates.

## Whom the rocket obeys

By default ArduPilot does what anybody in its radio network says: change settings, switch modes. The Wi-Fi password is the only lock.

HopLab can add a second one. Every command then carries a signature (MAVLink 2 signing), and the rocket ignores all others:

1. Connect the flight controller with a **USB cable** and press **Protect with a key** in the ground station. By radio HopLab refuses this, because listeners could read the key.
2. From now on it obeys only this HopLab. The key is in `radio-key.txt` in the settings folder. Copy the file to use a second computer, or enter the phrase in Mission Planner.
3. Key lost? USB always works. Connect the cable and replace it.

**What it does not do:** it does not hide the data, everybody in the network can still read along. It does not protect the remote control either. The binding phrase of ExpressLRS [is no security feature](https://www.nccgroup.com/research-blog/technical-advisory-expresslrs-vulnerabilities-allow-for-hijack-of-control-link/), says the project itself.

**A trap we found:** ArduPilot sets its clock for signatures one minute ahead with every start. In our test it ignored correctly signed commands after two quick restarts. HopLab reads the clock of the rocket and follows it. Other ground stations may need a few minutes of patience.

Tested with the original ArduPilot 4.7.3 on a computer: commands without a key and with a wrong key are ignored, ours arrive, also after four restarts in a row. The same over a real ESP32 with DroneBridge: with the right key the rocket answered every time after about 40 ms, with a wrong key never. Not yet tested on a real flight controller.

## Antennas

Most telemetry problems are antenna problems. [BPS.space](https://www.youtube.com/watch?v=JXr4-GoCWsw) blamed radios and GPS chips for years and then measured the antennas: the one sold with the radio had an SWR of 1.6, others 2.5 and worse, a good one 1.07. Several GPS antennas were bad too.

- **Measure every antenna** with an analyser before it goes into the rocket, in its final place. Below 1.5 is good, above 2.5 take another one. Which device: [antenna](antenna.md#build-it).
- **Never switch on a radio without its antenna.** It can destroy the transmitter.
- **Keep metal and carbon away from the GPS.** Plastic screws next to it cost nothing.
- **Wait for GPS.** At least 6 satellites and an accuracy of about a metre, not just "position found".

## Which radio for the live data

| Flight | Radio |
|---|---|
| Up to 160 m, open field | ESP32 with Wi-Fi, see [live data](live-data.md) |
| Higher | [ExpressLRS in MAVLink mode](https://www.expresslrs.org/software/mavlink/) with 2.4 GHz or dual-band hardware (LR1121). ExpressLRS itself warns that older 900 MHz hardware (SX127x) is slow for this. Not tested with HopLab yet |

## How others do it

- **[EuRoC](https://euroc.pt/wp-content/uploads/2025/03/PTS_EDU_EuRoC_ST_001928_SRD_v01-1.pdf)**, the European student competition, wants the same tracking flight computer ([CATS Vega](https://catsystems.io/)) in every stage and in every payload that leaves the rocket, and recovery electronics twice with separate batteries (requirements 0430 and 0240 of 2025).
- **[BPS.space](https://www.youtube.com/watch?v=zZ4T26qbpiE)** flew four radios on one rocket. In the climb almost all of them went silent, single packets still gave the position. The booster tore off, had no tracker and was hard to find. One computer believed a wrong speed and opened everything too early: never let a single source decide.

## Still open

- A second, independent computer that opens the parachute, with its own battery.
- Flights with a real flight controller, ExpressLRS and the tracker.
- Reading the tracker in HopLab.
