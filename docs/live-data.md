# Live data from the rocket

HopLab shows height, attitude, position, battery, flight phase and payload values while the rocket flies.
It reads MAVLink, the protocol of ArduPilot, so any link that carries MAVLink works. The [ground station](ground-station.md) shows and records all of it.

| Link | Range as stated by the project | Use it for |
|---|---|---|
| USB cable | - | setup on the bench |
| **ESP32 with Wi-Fi** | up to 150 m | **start here**: cheap, no receiver on the ground |
| ESP32 as receiver on the ground (ESP-NOW) | up to 1 km, about 250 kbit/s | longer range, connects over USB |
| Serial radio (SiK, ExpressLRS in MAVLink mode) | depends on the radio | connects over USB |

**Tested so far:** simulated flights through a real ESP32-S2 with DroneBridge 2.4.1 (serial port at 115200 baud, then Wi-Fi) into HopLab, on a desk, 98 % of the messages arrived.
With a stand-in for the ESP32 also 30 % lost packets, a restart of the flight controller and HopLab disconnecting in the middle of the flight; the rocket landed every time.
A real flight controller (OddityRC H743, ArduPilot 4.7.3) has been connected over USB: live values and the calibration of the accelerometer work. On 30 December 2026 it also sent over Wi-Fi, running on its flight battery, with the ESP32-S2 of a Flipper Wi-Fi board on RX1 and TX1: in 30 seconds on the desk 3 of 1087 messages were lost, 26 of 26 requests were answered. In the first seconds after switching on far more got lost. With the small antenna of a Flipper Wi-Fi board reception got worse from about 30 m. Untested: this link in flight, the XIAO ESP32S3 of our parts list, and serial radios.

For more range the body tube itself becomes the antenna: see [antenna](antenna.md). How to make it reliable, protect it and find the rocket again: [telemetry](telemetry.md).

## Set up the ESP32

1. **Board:** DroneBridge recommends the ESP32-C6 and sells tested boards. Other boards work too but are not supported by the project.
2. **Firmware:** open the [DroneBridge flasher](https://drone-bridge.com/flasher/) in Chrome or Edge, choose the latest stable version and flash the board over USB.
3. **Join its Wi-Fi:** the network is called "DroneBridge for ESP32" or similar, the password is `dronebridge`. Open `http://192.168.2.1`.
4. **Check these settings:**

| Setting | Value |
|---|---|
| Mode | Wi-Fi access point |
| Password | **your own**, anyone who knows it can send commands to the flight controller. A [key](telemetry.md#whom-the-rocket-obeys) is a second lock |
| UART protocol | MAVLink |
| UART baud | 115200 |
| UART TX / RX | the pins you use, see the [pin list](https://dronebridge.gitbook.io/docs/dronebridge-for-esp32/hardware-and-wiring) |
| UART RTS / CTS | 0 (not connected) |
| Disable radio when armed (`RADIO_DIS_ON_ARM`) | **off**, otherwise the Wi-Fi stops exactly when the rocket flies |

## Connect it to the flight controller

| Flight controller, second telemetry port | ESP32 |
|---|---|
| TX | RX |
| RX | TX |
| GND | GND |
| 5 V | 5 V |

The ESP32 needs 3.3 V signals. Do not use the pins labelled TX and RX on development boards, they belong to its USB port. Some boards do not like 5 V and USB at the same time.

ArduPilot settings: `SERIAL2_PROTOCOL 2`, `SERIAL2_BAUD 115`, `BRD_SER2_RTSCTS 0`. Payload boards need a different port.

## Connect HopLab

Join the Wi-Fi of the rocket, open **Ground station, "Connect a real rocket"**, keep `192.168.2.1` and press "Connect over Wi-Fi".

HopLab asks again after a restart of the flight controller, shows the share of messages that arrive and greys out old values. If QGroundControl or Mission Planner
already uses UDP port 14550 on the same computer, HopLab takes another port and both work.

## Rules

- **The rocket must land without the radio link.** The flight script runs on board. Never let the landing depend on data from the ground.
- **Record on board.** The log on the memory card of the flight controller is the complete record, the live data is a copy with gaps.
- HopLab does not launch or steer real rockets in this version. It only asks for data.

## Other ground stations

HopLab has [its own](ground-station.md). If you prefer another one:
HopLab speaks plain MAVLink, so other programs can show the same rocket. The ESP32 sends to everyone who has sent something to it.

[nadir](https://github.com/tudsat-rocket/nadir), the ground station of the student rocket team TUDSaT in Darmstadt, listens on port 14550. To try it with a simulated rocket on one computer:

```bash
hoplab esp32 -port 14560 -to 127.0.0.1:14550
```

Tested on 26 December 2026: nadir showed height, speed, attitude, battery, motors and flight mode of a simulated HopLab flight. The other way round, HopLab's receiver read height, attitude and battery from the simulator of [zenith](https://github.com/tudsat-rocket/zenith), their flight computer software. That was a test of the receiver only, not of the Fly page, and zenith's flight phases are not translated yet.

## Test without hardware

```bash
hoplab esp32             # flies simulated rockets and sends their data like an ESP32
hoplab esp32 -loss 20    # and loses 20 % of the packets
```

Run it on a second computer in the same network and enter the address it prints.

With a real ESP32 but no flight controller, send the simulated flights through its serial port. You need a USB-UART adapter with 3.3 V levels (TX to RX, RX to TX, GND to GND):

```bash
hoplab esp32 -serial /dev/ttyUSB0 -baud 115200
```

## Smooth picture

Set **Maximum packet size** in DroneBridge to **64** bytes (default 576). Otherwise the ESP32 collects data for almost 0.2 s before it sends, and the rocket seems to jump.
Measured with a real ESP32-S2 at 115200 baud: new values every 178 ms with 576 bytes, every 50 ms or faster with 64.

HopLab records every value with the clock of the rocket and plays them evenly, a moment behind the newest one (about 0.06 s on a good connection, more on a poor one).

Sources: [ArduPilot](https://ardupilot.org/copter/docs/common-esp32-telemetry.html), [DroneBridge for ESP32](https://github.com/DroneBridge/ESP32) (Apache-2.0, behaviour checked against version 2.4.1),
[ExpressLRS](https://www.expresslrs.org/software/mavlink/).
