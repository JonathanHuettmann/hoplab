# Security and safety

Please **do not open a public issue** for a problem that could hurt people or let strangers into a computer. Use "Report a vulnerability" in the Security tab of this repository. Only the maintainers see it.

This includes:

- a way to launch, ignite or switch off a real rocket that should not exist
- a payload program or an imported part that reaches propulsion, ignition or the parachute
- access to HopLab without the team code, or from outside the local network

Known limits: `hoplab -lan` has a team code but no encryption. Use it in a network you trust, see [docs/team.md](docs/team.md). Only the newest version gets fixes.
