# Contributing

Thank you for helping. You do not have to write code: a part you measured, a printed piece that did not fit or a sentence nobody understands are all useful.

## Good first contributions

| What | How |
|---|---|
| **A part** you own | Weigh and measure it, write a [`part.json`](docs/part-format.md), check it with `hoplab part <folder>`, add it to `parts/library`. Say where the numbers come from. No photos or files from shops |
| **A test report** | Printed parts, real sensors, Windows, Linux on ARM: nobody has tested these yet. Open an issue and say what worked and what did not |
| **A sensor** the board cannot read | Add it to `firmware/sensor-board`, with an entry in `firmware/test/devices.mjs` that pretends to be the sensor |
| **Engine research** | See the open questions of the [throttled hybrid](engines/hybrid-80n#open-questions-help-welcome). Knowledge from real tests is worth most |
| **An error** | Open an issue with the version (`hoplab -version`), the system and the steps |

For anything larger please open an issue first, so nobody builds something twice.

## Start with your agent

Paste this into Claude Code, Codex, Gemini CLI or any other agent that can run commands on your computer. It sets everything up and finds a first task with you. You stay responsible for what you send in.

```text
Help me contribute to HopLab, an open-source control centre for a model rocket that lands itself: https://github.com/JonathanHuettmann/hoplab

1. Clone the repository into a new folder. Read README.md, CONTRIBUTING.md and AGENTS.md and follow their rules.
2. Check that git, Go 1.21 or newer and Node 22 are there. If one is missing, tell me how you would install it and wait for my yes.
3. Build and test it with the commands in CONTRIBUTING.md. Start it with "./hoplab" in the background and check that http://localhost:8711 answers. If that port is taken, use "./hoplab -port 8712".
4. Tell me in a few sentences how the project is structured and whether everything works on this computer.
5. Ask me what I know and enjoy: code, electronics, 3D printing, rockets, writing or testing. Then look at the open issues, at ROADMAP.md and at "Good first contributions" and suggest three small tasks that fit.
6. Do the one I choose on a new branch. Keep it small, add a test where it makes sense, and run all checks again.
7. Show me the changes and explain them, so that I understand and can defend every line. Fork, push and open a pull request only after my yes. Say in it what was tested and how: simulated, printed, measured or flown.

Never invent measurements, test results or part data. Real launches stay disabled.
```

Rules for the agent itself are in [AGENTS.md](AGENTS.md).

## Build and test

You need Go, Node 22 and git.

```bash
cd web && npm ci && npm run build && npm test && cd ..
go vet ./... && go test ./...
go build -o hoplab . && ./hoplab sim -n 20      # 20 flights in the simulator
```

If you change `go.mod` or `web/package.json`, run `./notices.sh`. If you change the sensor board, run `firmware/build.sh`. GitHub checks both, flies 40 landings and tries every failure case.

## Rules

- **Language:** English for code, comments, documents and commits. The interface has English and German text side by side: `L('Bauen', 'Build')`. If you do not speak German, write the English text twice and say so.
- **Be honest about what was tested.** Simulated, printed, measured and flown are four different things. Write which one it is.
- **Safety:** changes that touch ignition, launch release, the parachute or the abort logic need a test for the failure they could cause, and a second person who agrees. Real launches stay disabled, see [launch.md](docs/launch.md).
- **Never propellant recipes** or changes to motors. The rocket uses finished motors only. Research into engines has its own [folder and rules](engines/README.md): control, measurement and design, no mixtures, no filling or ignition procedures.
- **Small steps:** one topic per pull request.

## Licence of your contribution

You keep the copyright. By opening a pull request you agree that your contribution is published under the licence of that part of the project (see [Licence](README.md#licence)), and you confirm that you may publish it, in the sense of the [Developer Certificate of Origin](https://developercertificate.org). There is no other agreement to sign.

## How we treat each other

Be kind, assume good intent, criticise the work and not the person. Beginners are welcome. Harassment and insults get people removed from the project.
