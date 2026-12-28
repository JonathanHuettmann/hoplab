# Igniter circuit

How the flight controller gets a bought solid motor to burn, and how five independent conditions keep it from burning at any other time.

**A design. Nobody has built it. HopLab gives no ignition signal on a real rocket**, the output is switched off in the settings file and the flight program refuses to launch outside the simulation. Before you buy or build anything, have the circuit checked by somebody with experience: a rocketry club, a university team, your launch site.

HopLab draws the circuit in **Make**, section "Igniter circuit".

## The idea

**The current comes from the ground, not from the rocket.** A bought launch box with its own battery stands at a safe distance, with a cable to the rocket. The rocket itself only closes a contact in that line. When the rocket lifts off, the cable pulls out, and nothing on board can ignite a motor any more.

The current flows only if all five are true at the same moment:

| | What | Who decides |
|---|---|---|
| 1 | Safety plug of the launch box is in | the person responsible, once everybody is back |
| 2 | Button of the launch box is held | the same person, during the whole final check |
| 3 | The cable is still plugged in | the rocket is on the ground |
| 4 | Relay switch in the rocket is closed | the flight program, after its own check |
| 5 | Safety plug of the rocket is in | the person at the pad, last thing before leaving |

Whoever lets go of the button stops the ignition. So does "Stop" in HopLab.

## Parts

| Part | Example | Why |
|---|---|---|
| Launch box | [Klima 7511](https://www.raketenmodellbau-klima.de/Raketenmodellbau/Zubehoer/Startzubehoer/Zuendgeraet-f-pyrotechn-E-Zuender-Klima-.htm?a=article&ProdNr=7511&p=80) | Bought, made for this. Safety plug, 9 V battery, 5 m of cable, shows a closed circuit |
| Relay switch | [Pololu 2804](https://www.pololu.com/product/2804) | Reads the servo signal of output S9 and closes a relay above about 1700 µs. Its contact is separated from the electronics of the rocket. Its safe-start feature is there to avoid switching on by accident |
| Safety plug | pair of XT30, one half bridged, red ribbon | Interrupts the line by hand, whatever the software does |
| Pull-off plug | pair of XT30, made easy to pull | Comes apart at lift-off |
| Igniter | the one that comes with the motor | Never a home-made one |

**Never connect an igniter to S9 directly.** The output carries a weak signal of short pulses, not a switched current.

5 m of cable are not enough for larger motors. Your launch site or club has rules for the distance, they come first.

## What the flight program does

1. Start in HopLab. The propellers of the standard rocket run for 2.5 s and are checked, the kilometre rocket waits 1 s.
2. If nobody has stopped it, output S9 goes from 1000 to 2000 µs and the relay closes.
3. The acceleration sensor notices the thrust: the output goes back to 1000 µs.
4. No thrust after 1.5 s: the output goes back as well. The propellers keep running for 6 s in case the motor fires late, then everything stops.

Every simulated flight measures how long the output was on, and a test fails above 1.7 s.

**No ignition?** Let go of the button, pull the safety plug of the launch box, wait as long as your rules say, then pull the safety plug of the rocket before anything else.

## Test plan

Without a solid motor until step 4. Propellers off.

1. **Relay alone.** Relay switch at a servo tester: clicks on above about 1700 µs, off below. Pull the signal wire while it is on: it has to open. Switch the power on with the signal already at 2000 µs: it has to stay open.
2. **Lamp instead of the igniter.** A small 12 V lamp in the line. Go through all 32 combinations of the five conditions. The lamp may light in one of them.
3. **Everything that switches on and off.** Power up and restart the flight controller, plug and unplug USB, load settings, 20 times each, all other four conditions closed. The lamp must never flash.
4. **Igniter alone**, without a motor, outdoors, with distance and safety glasses. 10 times.
5. **Motor on the ground**, see [launch](launch.md#what-has-to-happen-before).

### Try the lamp test in HopLab first

**Test flight > Igniter circuit** runs steps 2 and 3 in the simulator: the original ArduPilot program switches output S9, and HopLab calculates the relay, the contacts and the lamp around it.

- **By hand:** open and close the four contacts, send the signal, see when the lamp lights.
- **Whole test, 118 attempts:** all 32 combinations, the signal ending by itself (16), "Stop" (5), restarts (20, and 5 more in the middle of a signal), unplugging the data connection (20) and loading settings (20). The record can be saved as a file.
- **Built-in mistakes:** a relay that sticks, a bridged safety plug, a signal wire that is off. The test has to find each of them. This shows what to look for on the bench.

The program for this test, [`lamp.lua`](../internal/onboard/lamp.lua), can do one thing: close the relay for up to 1.5 s. It never arms, has no command for motors or the parachute, and refuses to switch on a real flight controller. **What it does not cover:** a real relay, its behaviour while the voltage comes up, interference and wiring. That needs the real lamp.

## Two pairs of motors

The second pair is lit in flight, when the cable is gone. That needs a power source on board, and with it the best safeguard of this circuit is lost. It is not designed yet. Until then the second pair exists in the simulation only.

## Where help is welcome

- A look at the whole idea by somebody who launches rockets regularly
- A pull-off plug that lets go reliably and never earlier
- What the launch box shows while the relay is open: the circuit cannot be checked before the relay closes
