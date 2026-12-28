# Several computers, one HopLab

HopLab normally answers only the computer it runs on. For a team, start it on the computer that is connected to the rocket:

```bash
hoplab -lan
```

It prints its addresses, for example `http://192.168.1.24:8711`. Every computer in the same network opens that address in a browser and enters the **team code**, nothing has to be installed there.
The code is printed at the start and shown under "Team". A computer has to enter it only once. The HopLab computer itself needs no code.

| | |
|---|---|
| `hoplab -lan` | makes a code at the first start and keeps it |
| `hoplab -lan -code ROCKET-2027` | sets your own code (at least 6 characters). Everybody has to enter the new one. |
| `hoplab -lan -code none` | no code, everybody in the network gets in |

If the page does not open, allow TCP port 8711 in the firewall of the HopLab computer. On Fedora:

```bash
sudo firewall-cmd --permanent --add-port=8711/tcp && sudo firewall-cmd --reload
```

## Everybody works in a project

A project is a common room for one rocket. Whoever has it open sees the same thing at the same moment:

| | |
|---|---|
| **Build and wiring** | Changes appear on all computers at once and are stored at once. Two people can change different things at the same time, both changes stay. If both change the very same value, the later one counts. |
| **Launch pad** | One rocket stands on it, simulated or real. All see the same countdown, flight and result. |
| **Series of test flights** | Anybody can start or stop them, all see the result. It counts until somebody changes the rocket. Several projects check one after the other, because a check uses all processor cores. |
| **Who is here** | The initials at the top. The orange one has launch control. |

Across all projects:

| | |
|---|---|
| **Real rocket** | There is one. It belongs to the project that connected it, the others get a note. It stays connected, even when everybody closes the browser, until somebody disconnects it. |
| **Sensor board (Measure), wind sensor, imported parts** | Shared by everybody. A running recording cannot be disconnected. |

Private to every browser: the page you are on, the camera, the replay of a flight, the language.

## Launch control

Whoever puts the rocket on the pad has launch control: only this person can launch it, clear the pad or disconnect it. Others can take it over, everybody sees who has it. It is free again 20 seconds after that person closes HopLab.
**Everybody can hold the countdown and abort the flight.**

Simulated flights work the same way on purpose. This way a team practises with the same roles, countdown and displays it needs with a real rocket.

## Projects and versions

- "Projects" lists those of the whole team, starts a new one and reads or writes files. The address of the page contains the project, so you can send it to others in the team.
- "Save version" keeps the present state with name and time. The last 30 are kept. Restoring one keeps the present state as a version first.
- Removed projects move to the folder `removed-projects` and can be brought back by hand. A project somebody else has open cannot be removed.

Everything is in the settings folder of the HopLab computer, on Linux `~/.config/hoplab`.

## Safety

The team code keeps others out who happen to be in the same network. **The connection is not encrypted**, so somebody who records the traffic of the network can read the code. In a public or campus-wide Wi-Fi use a router of your own or a VPN such as Tailscale.

- After 8 wrong codes a computer has to wait a minute.

- HopLab answers only private addresses, VPN addresses such as Tailscale, and networks the computer itself is part of.
- It opens only through its IP address or computer name. This keeps other websites from reaching it through your browser.
- HopLab sends no launch commands to real rockets. Before that changes, it needs an encrypted connection and separate rights for the launch.
