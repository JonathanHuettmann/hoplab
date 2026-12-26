# Blueprints: program the payload

What the payload does in flight is set in **Wire**: start with a trigger, add steps, connect them. Everything on that page can be saved as a *blueprint*, a small XML file. Use it to share an experiment, to keep a version next to your lab notes, or to have an AI agent write it.

```xml
<blueprint format="hoplab-blueprint/0.1" name="Photos on the way down">
  <module id="cam" part="camera-xiao-sense"/>
  <step id="top" use="phase" event="FALL"/>
  <step id="five" use="repeat" count="5" value="0.5" name="i"/>
  <step id="photo" use="switch" output="cam.shutter" mode="pulse" value="0.2"/>
  <step id="tell" use="message" text="Photo {{var.i}} at {{round(height)}} m"/>
  <route from="top" to="five"/>
  <route from="five" to="photo" filter="height &gt; 5"/>
  <route from="photo" to="tell"/>
</blueprint>
```

- [Reference](blueprint-reference.md): every step, event, value and function. Made by the program, so it is complete.
- [blueprint.xsd](blueprint.xsd): schema for editors that complete XML.

## How a flight event is detected

Every trigger in Wire names its sensors and its rule. "Top of flight", for example, is not a sensor of its own: the flight controller blends accelerometer, barometer and GPS into a climb speed, and the event comes when that drops below 0. "Ignition" is only the order to ignite, nothing measures yet whether the motor burns. The texts are in `internal/wiring/origins.go`, and a test compares them with the flight programs.

## Calculate

Formulas work like in a spreadsheet, `round(height * 3.281; 0)` is the height in feet. They go into filters, conditions, messages, output levels and the three steps under **Calculate**: *Set variable* keeps a result, *Counter* counts, *Numeric aggregator* turns the last seconds of a value into its average, largest value, change per second and more.

**Wire**, **How to calculate** explains it, adds seven working examples with one click and lists all 26 functions with results. The same is in the [reference](blueprint-reference.md#formulas).

## Two programs on the rocket

The **flight program** comes with HopLab ([source](../internal/onboard)). It controls motors, ignition, landing and parachute. The **payload program** is made from the steps in Wire and only switches the payload, records and reports. Both run beside each other on the flight controller. The payload program listens to the phases of the flight program, but cannot order anything, so that a mistake in an experiment does not disturb the flight.

## In HopLab

1. **Wire**, **Trigger**: choose what it should start with.
2. The **+** beside a step adds the next one: first the module, then what it should do.
3. Click a connection to set a **filter**. With a **router** a route splits, each branch with its own filter, one of them for the rest.
4. **Trial flight** flies once in the simulator. Then every step shows how often it ran, and a selected step lists when, at which height and with which result. Choose a failure to see what happens then.
5. **Export**, **Import** and **With an AI agent** are on the right when nothing is selected.

An import adds modules that are missing in the payload bay and uses those that are there. It replaces the steps, or adds the new ones below. **Undo** takes it back.

## With an AI agent

**With an AI agent** makes a prompt with your task, the reference for exactly this rocket and the current blueprint. Give it to any agent, paste the answer, done. If something is wrong, HopLab names the line and what would be allowed; pass that on to the agent. HopLab itself sends nothing to an AI service.

Agents that can run commands test their own work:

```
hoplab blueprint guide                 the reference, -rocket cansat-drop for another rocket
hoplab blueprint check FILE.xml        every mistake, with line or step
hoplab blueprint fly FILE.xml          one simulated flight: when each step ran, at which height, with which result
hoplab blueprint fly FILE.xml -fault gps-loss
hoplab blueprint export PROJECT.hoplab.json
```

`check` and `fly` end with status 1 if something is wrong. `-project FILE` uses a rocket saved in HopLab, `-json` prints the flight as JSON, `-` reads from standard input.

## Limits

- A blueprint cannot reach propellers, igniters or the parachute. The program it becomes contains known steps only, never text from the file that runs as code.
- Values of payload sensors are made up in simulated flights. Height, speed and everything else of the rocket come from the simulated flight controller.
- So far blueprints have run in the simulator and not yet on a real flight controller. A trial flight shows that the logic is right, not that a sensor is wired correctly.
