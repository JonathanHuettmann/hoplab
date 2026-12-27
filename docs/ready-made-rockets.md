# Ready-made rockets

"Ready-made rockets" in Build lists rockets that have been flown in simulation. After "Use" you decide: replace rocket, payload and blueprint in the open project, or start a new project. If you replace, the present state is saved as a version first, see "Projects", "Versions". The same list opens with "Projects", "New project". Choose what you want to do and how high you want to go. Every one can be changed afterwards.

![The list of ready-made rockets with filters for purpose and flight height](images/ready-made.png)

The table shows what came out of the simulated flights with random wind up to 4 m/s, weight, thrust and sensor errors: how many landed by themselves, and the lowest, middle and highest peak. None of these rockets has flown for real yet.

## Add your own

A ready-made rocket is one file in the folder `rockets/`:

1. Build and check it in HopLab, then "Projects", "Save as a file".
2. Copy an existing file in `rockets/`, give it an `id`, a name, one sentence about it and a `purpose` (`learn`, `film`, `measure`, `satellite` or `research`), and put your file in under `project`. Set `tested` to `null`.
3. Fly it 40 times. The result is written into the file:

```bash
HOPLAB_ROCKETS=40 HOPLAB_ONLY=your-id go test -timeout 0 -v -run TestFlyReadyMade ./internal/server
```

`go test ./internal/server` then checks that it is complete, has no errors and that at least 9 of 10 flights landed. Never type in the figures by hand.

The files are free to use for anything (CC0).
