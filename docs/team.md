# Several computers, one HopLab

HopLab normally answers only the computer it runs on. For a team, start it on the computer that is connected to the rocket:

```bash
hoplab -lan
```

It prints its addresses, for example `http://192.168.178.24:8711`. Every computer in the same network opens that address in a browser, nothing has to be installed there.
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
| **Projects** | stay in each browser. Pass them on with "Save" and "Open". |
| **Imported parts** | shared, everybody can add and remove them. |

## Safety

**There is no password and no encryption.** Everybody in the same network can use HopLab, so do not use `-lan` in a public or campus-wide Wi-Fi. A router of your own for the team is the simple solution.

- HopLab answers only private addresses, VPN addresses such as Tailscale, and networks the computer itself is part of.
- It opens only through its IP address or computer name. This keeps other websites from reaching it through your browser.
- HopLab sends no launch commands to real rockets. Before that changes, it needs a login.
