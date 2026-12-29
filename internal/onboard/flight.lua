-- SPDX-License-Identifier: GPL-3.0-or-later
-- HopLab flight sequence: spool up, solid motor, climb, fall, brake, land. Runs as an ArduPilot script.
-- SIMULATION ONLY at this stage: on a real flight controller it reports telemetry but never arms or ignites.
local GUIDED, LAND = 4, 9
local FN_IGNITION, FN_CHUTE, FN_SECOND = 94, 95, 100   -- servo functions Script1, Script2, Script7
local G = 9.81
local CMD_LONG, CMD_USER1, KEY = 76, 31010, 4711

-- Values below are replaced by HopLab from the project before upload.
assert(param:add_table(72, "HOP_", 13))
assert(param:add_param(72, 1, "ASSIST", 1.3))   -- propeller thrust while climbing, multiple of the weight
assert(param:add_param(72, 2, "BRAKE", 6))      -- planned braking, m/s2
assert(param:add_param(72, 3, "MARGIN", 3))     -- height at which braking is finished, m
assert(param:add_param(72, 4, "LEAN", 12))      -- largest lean against drift, deg
assert(param:add_param(72, 5, "WEIGHT", 0.236)) -- weight divided by full propeller thrust
assert(param:add_param(72, 6, "AUTO", 0))       -- 1: launch without command (batch simulation)
assert(param:add_param(72, 7, "PHASE", 0))      -- read by the payload script
assert(param:add_param(72, 8, "STAGES", 1))     -- 2: a second pair of solid motors fires after the first
assert(param:add_param(72, 9, "GAP", 0.3))      -- pause between the two pairs, s
assert(param:add_param(72, 10, "FAST", 1000))   -- climb speed from which large fins lead and the propellers only damp, m/s
assert(param:add_param(72, 11, "CELLS", 0))     -- battery cells in series, 0: the self-test does not check the voltage
assert(param:add_param(72, 12, "FLAPS", 0))     -- how strongly the flaps on the fins turn the rocket, 1/m2. 0: it has none
assert(param:add_param(72, 13, "REVERSE", 10))  -- flap servos that turn the other way: 1 front + 2 back + 4 right + 8 left
local ASSIST, BRAKE, MARGIN, LEAN = Parameter("HOP_ASSIST"), Parameter("HOP_BRAKE"), Parameter("HOP_MARGIN"), Parameter("HOP_LEAN")
local WEIGHT, AUTO, PHASE, STAGES, GAP = Parameter("HOP_WEIGHT"), Parameter("HOP_AUTO"), Parameter("HOP_PHASE"), Parameter("HOP_STAGES"), Parameter("HOP_GAP")
local FAST, FLAPS = Parameter("HOP_FAST"), Parameter("HOP_FLAPS")
local REVERSE = Parameter("HOP_REVERSE")
local IS_SIM = param:get("SIM_RATE_HZ") ~= nil

local ID = { BOOT = 0, READY = 1, SPOOL = 2, BOOST = 3, COAST = 4, FALL = 5, BRAKE = 6, LAND = 7, DONE = 8, HOLD = 9, EMERGENCY = 10, BLIND = 11, GAP = 12, BOOST2 = 13 }
local phase, t0, yaw0, ignited, calm, tilted, last_sent = "BOOT", 0, 0, false, 0, 0, 0
local abort, still = false, 0
local can = nil -- braking the propellers can really do, m/s2, measured while falling

mavlink:init(1, 10)
mavlink:register_rx_msgid(CMD_LONG)
mavlink:block_command(CMD_USER1)

local function now() return millis():tofloat() * 0.001 end
local function clamp(x, m) return math.max(-m, math.min(m, x)) end
local function enter(p)
  phase = p; t0 = now(); PHASE:set(ID[p]); gcs:send_text(5, "HOP " .. p)
  if p ~= "BOOST" then SRV_Channels:set_output_pwm(FN_IGNITION, 1000) end   -- never leave the igniter live
  if AUTO:get() > 0 then
    local f = io.open("phases.txt", "a")
    if f then f:write(p .. "\n"); f:close() end
  end
end

-- SELFTEST
-- HEIGHT

-- Thrust as a multiple of the weight. ArduPilot adds the minimum motor speed (MOT_SPIN_MIN 0.15, MOT_SPIN_MAX 0.95); undo that here.
local function throttle(x)
  local share = math.max(0, math.min(1, x * WEIGHT:get()))
  local u = (-0.35 + math.sqrt(0.1225 + 2.6 * share)) / 1.3
  local s = math.max(0, math.min(1, (u - 0.15) / 0.8))
  return math.max(0.002, 0.35 * s + 0.65 * s * s)
end

-- Flaps on the tail fins: front, back, right, left. They steer in fast air, where propellers get weak. They only ever turn 10 degrees,
-- so a servo that jams does not decide the flight.
local FN_FLAPS, TURN = 101, math.rad(10)
local function flaps(front, back, right, left)
  if FLAPS:get() <= 0 then return end
  for i, d in ipairs({front, back, right, left}) do
    if math.floor(REVERSE:get() / 2 ^ (i - 1)) % 2 == 1 then d = -d end   -- opposite servos are mounted the other way round
    SRV_Channels:set_output_pwm(FN_FLAPS + i - 1, math.floor(1500.5 + 270 * clamp(d / TURN, 1)))
  end
end

-- Turn back to the wanted lean (degrees) and damp every rotation
local function steer(roll, pitch)
  local v, w = ahrs:get_velocity_NED(), ahrs:get_gyro()
  local up = v and -v:z() or 0
  if up < 6 or FLAPS:get() <= 0 then flaps(0, 0, 0, 0) return end
  local grip = FLAPS:get() * up * up
  local a = -(100 * (math.rad(roll) - ahrs:get_roll_rad()) - 17 * w:x()) / grip
  local b = (100 * (math.rad(pitch) - ahrs:get_pitch_rad()) - 17 * w:y()) / grip
  local c = -10 * w:z() / (5 * grip)
  flaps(a + c, a - c, b - c, b + c)
end

local function upright(thrust, roll, pitch)
  steer(roll or 0, pitch or 0)
  vehicle:set_target_angle_and_rate_and_throttle(roll or 0, pitch or 0, yaw0, 0, 0, 0, throttle(thrust))
end

-- Thrust after burnout. In fast air slow propellers cannot steer: keep them at climbing thrust until the rocket is slower.
local function climbing(sink)
  return 0.6 + (ASSIST:get() - 0.6) * math.max(0, math.min(1, (-sink - 10) / 5))
end

-- Lean against drift, using speed and distance to the launch point. Under strong thrust and in fast air the same lean pushes
-- sideways much harder, so lean less there. Otherwise the correction overshoots and the rocket starts to swing.
local function hold_course(thrust, pos, v, most)
  local ax, ay = -1.2 * v:x() - 0.3 * pos:x(), -1.2 * v:y() - 0.3 * pos:y()
  local c, s, m = math.cos(math.rad(yaw0)), math.sin(math.rad(yaw0)), LEAN:get()
  local fwd, right = c * ax + s * ay, -s * ax + c * ay
  local k = G * math.max(1, -ahrs:get_accel():z() / G, -v:z() / 8)
  m = math.min(m, most or m)
  local roll, pitch = clamp(math.deg(right / k), m), clamp(-math.deg(fwd / k), m)
  -- Too fast for the propellers: the fins lead. Follow the flight path instead of fighting them, and turn the propellers
  -- faster, otherwise they only idle along in the air and cannot damp anything.
  local up = -v:z()
  local fast = math.max(0, math.min(1, (up / FAST:get() - 0.7) / 0.3))
  if fast > 0 then
    local r, f = -s * v:x() + c * v:y(), c * v:x() + s * v:y()
    roll = roll + fast * (clamp(math.deg(math.atan(r, up)), 25) - roll)
    pitch = pitch + fast * (clamp(-math.deg(math.atan(f, up)), 25) - pitch)
    thrust = math.max(thrust, fast * 0.6 / WEIGHT:get())
  end
  upright(thrust, roll, pitch)
end

-- USER_1 command: param1 1 = launch, 2 = abort, param2 = key
local function command()
  local msg = mavlink:receive_chan()
  if not msg then return nil end
  msg = msg .. string.rep("\0", 40)
  if string.unpack("<I3", msg, 10) ~= CMD_LONG then return nil end
  local p1, p2, _, _, _, _, _, id = string.unpack("<fffffffI2", msg, 13)
  if id == CMD_USER1 and math.floor(p2 + 0.5) == KEY then return math.floor(p1 + 0.5) end
  return nil
end

-- Vertical control without position: height from the barometer, upright, no correction of drift.
local blind = { h = nil, t = 0, sink = 0, still = 0 }
-- From high up the wind would carry the rocket along too fast for its legs: then the parachute is safer.
local function blind_descent()
  local h, t = -ahrs:get_relative_position_D_home(), now()
  if not blind.h or t - blind.t > 0.5 then blind = { h = h, t = t, sink = blind.last or 0, still = 0 } end
  local dt = t - blind.t
  if dt < 0.005 then return end
  -- Complementary filter: accelerometer for changes, barometer against drift
  local acc = ahrs:get_accel():z() * math.cos(ahrs:get_roll_rad()) * math.cos(ahrs:get_pitch_rad()) + G
  blind.sink = blind.sink + acc * dt
  local guess = blind.h - blind.sink * dt
  blind.sink = blind.sink - (h - guess) * 6 * dt
  blind.h = guess + (h - guess) * 4 * dt
  blind.t = t
  if blind.sink < -2 then upright(climbing(blind.sink)) return end
  if blind.h > 40 then return "no position high up" end
  local ground = blind.h
  if rangefinder:has_data_orient(25) and rangefinder:distance_orient(25) < 7 and blind.h < 12 then ground = rangefinder:distance_orient(25) - clear() end
  if ground < 5 then blind.low = blind.low or now() end
  local rest, want, ff = ground - 1, 0.6 + math.max(0, now() - (blind.low or now()) - 5) * 0.05, 0
  if rest > 0 then want = math.min(math.sqrt(0.36 + 2 * 5 * rest), 12); if blind.sink > 1 then ff = 5 / G end end
  upright(math.max(0.3, math.min(3, 1 + ff + (blind.sink - want) * 0.25)))
  -- On the ground: no more sinking although less thrust is requested
  blind.still = (ground < 0.25 and math.abs(blind.sink) < 0.3) and blind.still + dt or 0
  if blind.still > 0.6 or (now() - t0 > 20 and ground < 0.3) then arming:disarm() end
end

local function emergency(why)
  gcs:send_text(2, "HOP emergency: " .. why)
  enter("EMERGENCY")
end

local function step()
  local cmd, t = command(), now() - t0
  local pos, v = ahrs:get_relative_position_NED_home(), ahrs:get_velocity_NED()

  if phase == "BOOT" then
    local bad = selftest()
    -- Check in the mode we fly in: it needs a valid position
    if t > 1 then
      t0 = now()
      if vehicle:get_mode() ~= GUIDED then vehicle:set_mode(GUIDED) return end
      calm = (ahrs:healthy() and pos and v and arming:pre_arm_checks() and bad and #bad == 0) and calm + 1 or 0
      if calm >= 2 then calm = 0; enter("READY") end
    end
    return
  elseif phase == "READY" then
    flaps(ahrs:get_roll_rad(), ahrs:get_roll_rad(), -ahrs:get_pitch_rad(), -ahrs:get_pitch_rad())   -- lean it by hand to see them move
    local bad = selftest()
    if not (cmd == 1 or (AUTO:get() > 0 and t > 1)) then return end
    if bad and #bad > 0 then return end   -- the self-test has said what is wrong
    if not IS_SIM then gcs:send_text(2, "HOP launch is disabled on hardware"); return end
    if vehicle:get_mode() ~= GUIDED then vehicle:set_mode(GUIDED) end
    if arming:arm() then yaw0 = math.deg(ahrs:get_yaw_rad()); ignited = false; abort = false; height_reset(); enter("SPOOL")
    else gcs:send_text(3, "HOP not ready to arm") end
    return
  elseif phase == "DONE" then return
  elseif phase == "EMERGENCY" then
    flaps(0, 0, 0, 0)
    rc:run_aux_function(31, 2)                                     -- stop all motors
    if t > 0.1 then SRV_Channels:set_output_pwm(FN_CHUTE, 2000) end
    if t > 40 then arming:disarm() end
    return
  end

  if not arming:is_armed() then enter("DONE") return end
  if cmd == 2 then abort = true end

  -- Out of control in the air: motors off, parachute
  local tilt = math.deg(math.acos(math.max(-1, math.min(1, math.cos(ahrs:get_roll_rad()) * math.cos(ahrs:get_pitch_rad())))))
  local spin = math.abs(ahrs:get_gyro():z())                       -- a lost propeller shows as spin about the long axis
  local lost = tilt > 50 or spin > 5
  tilted = lost and tilted + 1 or 0
  if tilted > 8 and phase ~= "SPOOL" and phase ~= "HOLD" then emergency(tilt > 50 and "tilt" or "spin") return end
  if not pos or not v then
    if phase == "SPOOL" or phase == "HOLD" then arming:disarm() return end
    if (phase == "BOOST" or phase == "GAP" or phase == "BOOST2") and t < 2.5 then upright(ASSIST:get()) return end
    if vehicle:get_mode() ~= GUIDED then vehicle:set_mode(GUIDED) end
    if phase ~= "BLIND" then gcs:send_text(3, "HOP position lost"); enter("BLIND") end
    local why = blind_descent()
    if why then emergency(why) end
    return
  end
  blind.last = v:z()
  if phase == "BLIND" then
    local why = blind_descent()
    if why then emergency(why) end
    return
  end
  local sink = v:z()
  local h, seen = best_height(-pos:z(), sink, math.cos(math.rad(tilt)), 3)
  local force = -ahrs:get_accel():z() / G                          -- measured thrust, multiple of the weight

  if phase == "SPOOL" then
    if abort then arming:disarm() return end
    upright(math.min(0.8, 0.1 + t * 0.5))
    if t > 2.5 then enter("BOOST") end
  elseif phase == "BOOST" then
    SRV_Channels:set_output_pwm(FN_IGNITION, (ignited or abort) and 1000 or 2000)
    if force > 1.4 then ignited = true end
    if not ignited then
      upright(0.8)
      if t > 1.5 then enter("HOLD") end
      return
    end
    hold_course(ASSIST:get(), pos, v)
    if t > 1.2 then
      calm = (force < ASSIST:get() * 1.1) and calm + 1 or 0
      if calm > 10 or t > 4 then
        calm = 0
        enter((STAGES:get() < 2 or abort) and "COAST" or "GAP")
      end
    end
  elseif phase == "GAP" then
    hold_course(ASSIST:get(), pos, v)
    if abort then enter("COAST") return end
    -- 0.1 s passed until the burnout was noticed. Do not wait until the rocket has almost stopped.
    if t + 0.1 < GAP:get() and sink < -8 then return end
    -- Second pair only if everything went well so far: upright, no spin, high enough and still climbing. Otherwise it stays unlit.
    if tilt < 20 and spin < 2 and h > 8 and sink < -5 then ignited = false; enter("BOOST2")
    else gcs:send_text(3, "HOP second pair skipped"); enter("COAST") end
  elseif phase == "BOOST2" then
    hold_course(ASSIST:get(), pos, v)
    if force > ASSIST:get() + 0.35 then ignited = true end
    -- No thrust after a second: switch the igniter off again and land
    SRV_Channels:set_output_pwm(FN_SECOND, (t < 1 and not abort) and 2000 or 1000)
    if not ignited then
      if t > 1 or abort then enter("COAST") end
      return
    end
    if t > 0.6 then
      calm = (force < ASSIST:get() * 1.1) and calm + 1 or 0
      if calm > 10 or t > 4 then enter("COAST") end
    end
  elseif phase == "HOLD" then
    -- No ignition. Keep the propellers running for a while: solid motors can fire late.
    upright(0.8)
    if force > 1.4 then ignited = true; calm = 0; enter("BOOST") return end
    if t > 6 then arming:disarm() end
  elseif phase == "COAST" then
    hold_course(climbing(sink), pos, v)
    if sink > 0 then enter("FALL") end
  elseif phase == "FALL" then
    -- Falling tail first, legs and fins want to turn the rocket around. Leaning against the wind makes that worse, and
    -- propellers at low thrust cannot prevent it. So fall upright and not too fast, the way back comes while braking.
    local push = 0.6 + 0.1 * clamp(math.max(sink - 7, 0), 6)
    hold_course(push, pos, v, math.max(12 - 1.5 * sink, 3))
    -- A weak battery shows here: less thrust arrives than was asked for. Then brake more gently and start earlier.
    -- About half of the thrust counts, the rest is for steering and for the losses in its own downwash.
    if t > 0.4 then
      local a = clamp(G * (0.52 * force / push / WEIGHT:get() - 1), BRAKE:get())
      can = (can or a) + (math.max(a, 1.5) - (can or a)) * 0.03
    end
    -- 0.25 s ahead, until thrust has built up
    if h - 0.25 * sink < sink * sink / (2 * (can or BRAKE:get())) + MARGIN:get() or abort then enter("BRAKE") end
  elseif phase == "BRAKE" then
    flaps(0, 0, 0, 0)
    local a, rest = can or BRAKE:get(), h - MARGIN:get()
    local want = 0.8
    if rest > 0 then want = math.sqrt(0.64 + 2 * a * rest) end
    want = math.min(want, math.max(sink, 0.8))
    -- Down at the margin height: fly over the launch point first, then land
    local away = math.sqrt(pos:x() ^ 2 + pos:y() ^ 2)
    if away > 1 and t < 25 and rest < 0.3 and not abort and (seen or not hs.wrong) then want = clamp(0.8 * rest, 0.8) end
    -- Height unsure and no ground in sight: it is further down than thought. Go on sinking, never climb.
    if hs.wrong and not seen and rest < 0.3 then want = hs.now > 9 and 3 or 1.5 end
    local target, ff = Vector3f(), Vector3f()
    -- With a weak battery brake first and fly back later: leaning in a fast fall takes away the thrust for braking
    local back = math.max(0, math.min(1, math.max((6 - sink) / 3, (a / BRAKE:get() - 0.5) * 3)))
    target:x(v:x() + back * (clamp(-0.6 * pos:x(), 4) - v:x())); target:y(v:y() + back * (clamp(-0.6 * pos:y(), 4) - v:y())); target:z(want)
    if want > 1 then ff:z(-a) end
    vehicle:set_target_velaccel_NED(target, ff, true, yaw0, false, 0, false)
    -- Told to sink but standing still: that is the ground, whatever the height says
    still = (want >= 0.5 and math.abs(sink) < 0.15 and t > 1) and still + 1 or 0
    if h < 1.2 and sink < 1.2 and (seen or not hs.wrong) or still > 150 then vehicle:set_mode(LAND); enter("LAND") end
  end
end

local function run()
  local ok, err = pcall(step)
  local t = now()
  if not ok and t - last_sent > 1 then last_sent = t; gcs:send_text(2, "HOP error " .. tostring(err)) end
  return run, 10
end
gcs:send_text(6, "HOP script loaded")
return run, 1000
