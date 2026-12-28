# Safety concept

What can go wrong with a rocket that lands by itself, what we do against it, and how sure we are that it works. For everybody who builds, tests or approves one.

**Nothing here has been proven on a real rocket.** "Simulated" means: flown with the original ArduPilot program and a flight model on a computer. HopLab does not launch real rockets, see [launch](launch.md). This document does not replace the rules of your country or your launch site. If they are stricter, they apply.

## Three principles

1. **The rocket decides on its own.** After the ignition it needs no radio, no computer and no person to come down safely. The radio can only stop it.
2. **No single mistake may hurt somebody.** People stay far enough away that even a crash is only expensive. Everything else on this page protects the rocket and the area.
3. **One step at a time.** Every stage in [launch](launch.md#what-has-to-happen-before) has to work many times before the next one begins. Solid motors come last.

## Distance and area

The numbers come from the safety codes of the American National Association of Rocketry for [model rockets](https://nar.org/ModelRocketSafetyCode) and [high power rockets](https://nar.org/HighPowerSafetyCode), rounded up to metres.

| Rocket | Distance for everybody | Open area, long and wide |
|---|---|---|
| Hover on a tether, no solid motor | 10 m, our own choice | - |
| Solid motors up to 20 Ns | 30 m | 155 m |
| up to 160 Ns | 30 m | 305 m |
| Two pairs one after the other, throttled engine | 60 m | by impulse, up to 460 m |
| Kilometre rocket | 60 m | set by the launch organisation |

The model rocket code allows 5 to 10 m. It means light rockets that do not steer. Ours carries a large battery, four propellers and a program that nobody has flown yet, so we use the 100 feet of the high power code, and its 200 feet where a lot has to happen in the air. The code limits model rockets to 1500 g. Many of our rockets are heavier: then the rules for high power rockets apply, in many countries with a licence.

No launch above 9 m/s of wind (20 miles per hour), and never in more wind than your own test flights have passed. No dry grass around the pad.

## What can go wrong

| Danger | What we do against it | How sure is that? |
|---|---|---|
| **Motor ignites while somebody is near** | Current comes from the ground. Five independent conditions, two of them plugs pulled by hand. [Igniter circuit](ignition.md) | Drawn, not built. The [lamp test](ignition.md) runs in the simulator |
| **Motor ignites late** | Propellers keep running for 6 s, then everything stops. Pull the key, wait at least 60 s | Simulated |
| **Rocket tips over in flight** | More than 50° or fast spinning: propellers off, parachute 0.1 s later | Simulated. The parachute has never been ejected |
| **A propeller breaks** | The same. Propellers are checked before every flight | Simulated. Below about 10 m the parachute is too late |
| **A tail flap jams** | Forks at the fin tips stop it at 10°. If the rocket still tips over: parachute | Simulated: 60 of 60 ended safely, 39 of them under the [parachute](flight-dynamics.md#moving-fins-or-tilting-arms) |
| **Wrong height** | Barometer, GPS and range sensor check each other. If they disagree, the lowest height counts | Simulated, see below |
| **GPS fails** | Standard rocket: lands on barometer and range sensor, parachute if it is above 40 m. The others: parachute | Simulated |
| **Radio fails** | Nothing changes, the rocket lands. HopLab says it aloud and shows the last position | Simulated |
| **Remote control fails** | The same. The settings file switches off that ArduPilot flies home by itself | Simulated at six moments of the flight |
| **A stranger sends commands** | Own Wi-Fi password, and a [key](telemetry.md#whom-the-rocket-obeys) without which the rocket ignores commands | Tested with the ArduPilot program on a computer |
| **Rocket cannot be found** | Tracker with its own GPS, radio and battery. See [telemetry](telemetry.md) | Chosen, not flown |
| **Battery is empty or weak** | Self-test refuses below 3.7 V per cell. Lands with 25 % less thrust | Simulated. The real reserve is unknown until the [thrust](thrust-stand.md) is measured |
| **Program or flight controller stops** | Nothing. The parachute needs both | **Open.** A second, independent trigger is missing |
| **Battery burns** | Fixed in its bay, fuse, no flight with a dented one. Fire extinguisher, water and sand at the site | Rule only |
| **Propellers injure somebody** | They turn only after the launch command. Battery is unplugged before anybody touches the rocket | Rule only |
| **Rocket drifts to people** | Area and wind limit above. The parachute drifts with the wind | Rule only |
| **A part falls off** | Everything hangs on a shock cord, screws are checked | Rule only |
| **Somebody else switches something** | Team code, one person has launch control, everybody can stop | Tested in the browser |

## Wrong height

On 27 December 2026 we found out that a barometer that reads 5 m too high made every rocket brake too late: all simulated flights ended in a crash. Real barometers do that. Wind on the air hole is enough, at 25 m/s it can press like 30 m of height.

Now a second height is added up from the vertical speed of GPS, and near the ground the range sensor counts. If barometer and GPS disagree by more than 3 m (kilometre rocket: 15 m and more), the rocket uses the lower one and goes on sinking slowly until the range sensor sees the ground. Braking too early only costs battery.

| Rocket | Error of the barometer | Before | Now |
|---|---|---|---|
| Standard | reads up to 20 m too high or too low, or drifts by 1 to 2 m/s | crash, or it never landed | 96 of 96 landed |
| Throttled engine | the same | crash or hard landing | most landed, single hard ones: see below |
| Kilometre rocket | the same | crash, or it never landed | 30 of 30 landed |

In a longer series the rocket with the throttled engine landed 18 of 20 times and hit the ground too hard twice, once with 3 and once with 6 m/s. It does the same now and then with a good barometer, so this is a weakness of its landing and not only of the height.

**Still do this:** put the flight controller where no wind blows on its air hole, and cover the hole with open foam.

## Before and after every flight

HopLab shows a checklist for every rocket: in **Test flight** for practice, in **Ground station** for a real one. It fits the rocket on the pad, everybody in the project sees the same ticks, and it starts empty for every flight. It is stored with the recording of the flight.

- **With a real rocket it is required.** HopLab always shows how many points are left, and the points for the igniter stay locked until everything before them is ticked. HopLab does not launch real rockets, so stopping a launch with open points is up to you.
- **For test flights it is optional.** It holds nothing back. Use it to practise the routine.

The list is folded at first. Click on it to open or close it, the browser remembers which.

The [self-test](hover.md#self-test) of the rocket covers what a computer can check. The list is for what only people can see.

## Who does what

- **Safety:** one person. Watches people and the area, touches no computer, may stop at any time.
- **Launch control:** one person at HopLab. Launches only after the safety person has said "clear".
- **At the pad:** one person. Connects the igniter last and has the key in their pocket.
- **Everybody** may call "Stop". Nobody has to explain it.

## Open points

1. An independent trigger for the parachute, for example a second small computer with its own battery
2. Test the ejection: 20 times on the ground, then from a height
3. Measure the thrust and the real reserve of the battery
4. Have the igniter circuit checked and built
5. Bending and vibration of the real rocket, the simulation calculates it as rigid
6. A review of this page by somebody with launch experience. If that is you: [open an issue](https://github.com/JonathanHuettmann/hoplab/issues)
