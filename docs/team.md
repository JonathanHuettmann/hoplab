# Several computers, one HopLab

HopLab normally answers only the computer it runs on. For a team, start it on the computer that is connected to the rocket:

```bash
hoplab -lan
```

It prints its addresses, for example `http://192.168.178.24:8711`. Every computer in the same network opens that address in a browser and enters the **team code**, nothing has to be installed there.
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

## What is shared and what is not

| | |
|---|---|
| **Real rocket** | shared. One computer connects it, the others press "Watch live". It stays connected until the last one stops watching. Nobody can swap it for another rocket while others watch. |
| **Simulated flights** | separate for every browser. At most half as many at the same time as the HopLab computer has processor cores (at least 2). |
| **Test flights (Check)** | separate, but one after the other, because each check uses all processor cores. |
| **Sensor board (Measure)** | shared. Everybody sees the same board and recordings, and can start and stop them. A running recording cannot be disconnected. |
| **Projects** | "Save" puts them on the HopLab computer, "Open" lists those of the whole team. What you change stays in your browser until you save. |
| **Imported parts** | shared, everybody can add and remove them. |

## Working on the same project

- Every "Save" adds a version with name and time. The last 30 are kept, "Older" in the list opens them.
- If somebody else saves the project you have open, a yellow bar tells you.
- If both of you changed it, HopLab asks before saving: keep yours as a separate project, make it the newest version, or take the other one.
- Removed projects move to the folder `removed-projects` and can be brought back by hand.
- "Save" also offers a download as a file, for a backup or another HopLab.

Everything is in the settings folder of the HopLab computer, on Linux `~/.config/hoplab`.

## Safety

The team code keeps others out who happen to be in the same network. **The connection is not encrypted**, so somebody who records the traffic of the network can read the code. In a public or campus-wide Wi-Fi use a router of your own or a VPN such as Tailscale.

- After 8 wrong codes a computer has to wait a minute.

- HopLab answers only private addresses, VPN addresses such as Tailscale, and networks the computer itself is part of.
- It opens only through its IP address or computer name. This keeps other websites from reaching it through your browser.
- HopLab sends no launch commands to real rockets. Before that changes, it needs an encrypted connection and separate rights for the launch.
