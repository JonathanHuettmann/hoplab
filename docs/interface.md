# Rules for the interface

HopLab is a tool for people who build and test. These rules came out of a review of every page in December 2026. Please follow them when you add something.

## Words

- Say what is true, with a number and a unit. "Design rules met" and "Test flights: 38 of 40 passed", not "This rocket is ready to fly".
- Say where a number comes from: calculated, simulated or measured.
- Speeds in m/s, heights above the launch pad in m, lengths in mm, masses in g, wind in m/s. No km/h.
- One word for one thing: *series* (many test flights, fast, with failures), *single flight* (one, in real time), both in **Test flight**, *failure*, *apogee*, *launch point*.
- Buttons name the action: "Start test flights", "Put on the pad", "Remove from the pad".
- English and German, every time: `L('Deutsch', 'English')`.

## Layout

- The left side of **Build** shows the structure of the rocket and nothing else. Whatever belongs to a part, including the list to choose from, is on the right and appears when the part is selected.
- Show what will happen before it happens. An empty **Series with failures** page is the test plan: deviations, failures and what counts as passed.
- **Program** shows modules, not forms: one tile per step with its module, what it does and, for triggers, the sensors behind it. Settings are on the right, conditions belong to the connections.
- Say which sensor an event or value comes from, and by which rule.
- After a flight, show the measured value beside the limit, and let people walk from any step back to what started it.
- Square corners, thin lines, one accent colour (`--accent`). Colour carries meaning: orange for the main action and the selection, green, amber and red for results, always with a sign beside them.
- Digits that change use `tabular-nums`.
- Drawings and 3D views carry scale: a ruler, a grid with a known spacing, distance rings.
- It has to work on a phone (390 px wide) and with several people in the same project.

## Before a pull request

Run `npm run build` and `npm test` in `web/`, then click through the steps listed in `web/flows/complete.json` once.
