-- SPDX-License-Identifier: GPL-3.0-or-later
-- HopLab experiment: a hop on one throttled, steerable hybrid engine, without propellers. ArduPilot swings the nozzle.
-- SIMULATION ONLY: on a real flight controller this script stops at once. It is research, not a flight program.
if param:get("SIM_RATE_HZ") == nil then gcs:send_text(2, "HOP hybrid: simulation only") return end
local GUIDED = 4
local FN_IGNITION, FN_CHUTE, FN_LEGS, FN_VALVE = 94, 95, 100, 101   -- servo functions Script1, Script2, Script7, Script8
local G = 9.81
local CMD_LONG, CMD_USER1, KEY = 76, 31010, 4711

-- Values below are replaced by HopLab.
assert(param:add_table(72, "HOP_", 14))
assert(param:add_param(72, 2, "AUTO", 0))
assert(param:add_param(72, 3, "PHASE", 0))
assert(param:add_param(72, 4, "MASS", 5))      -- kg at lift-off
assert(param:add_param(72, 5, "HOP", 50))      -- height of the hop, m
assert(param:add_param(72, 6, "RISE", 8))      -- climb speed, m/s
assert(param:add_param(72, 7, "SINK", 8))      -- fastest descent, m/s
assert(param:add_param(72, 10, "ISP", 175))    -- s, to estimate how the mass drops
assert(param:add_param(72, 11, "LEAST", 0.2))  -- smallest valve position while the engine runs
assert(param:add_param(72, 12, "BRAKE", 2.5))  -- planned braking, m/s2
assert(param:add_param(72, 13, "LEGS", 0))     -- 1: legs that open at the top
assert(param:add_param(72, 14, "CELLS", 0))    -- battery cells in series, 0: the self-test does not check the voltage
local function P(n) return Parameter("HOP_" .. n) end
local PHASE, HOP, RISE, SINK, ISP, LEAST, BRAKE = P("PHASE"), P("HOP"), P("RISE"), P("SINK"), P("ISP"), P("LEAST"), P("BRAKE")
local MASS, AUTO, LEGS = P("MASS"), P("AUTO"), P("LEGS")
local MAP = {{0, 0}, {1, 100}}                 -- valve position, thrust in N of a fresh engine

local ID = { BOOT = 0, READY = 1, SPOOL = 2, BOOST = 3, COAST = 4, FALL = 5, BRAKE = 6, LAND = 7, DONE = 8, HOLD = 9, EMERGENCY = 10 }
local phase, t0, yaw0, calm, tilted, sunk, last_sent = "BOOT", 0, 0, 0, 0, 0, 0
local mass, trim, vref, engine, can, waited = 5, 1, 0, 0, 1, 0
local abort, opened = false, nil

mavlink:init(1, 10)
mavlink:register_rx_msgid(CMD_LONG)
mavlink:block_command(CMD_USER1)

local function now() return millis():tofloat() * 0.001 end
local function clamp(x, lo, hi) return math.max(lo, math.min(hi, x)) end
local function enter(p)
  phase = p; t0 = now(); PHASE:set(ID[p]); gcs:send_text(5, "HOP " .. p)
  if p ~= "BOOST" then SRV_Channels:set_output_pwm(FN_IGNITION, 1000) end   -- never leave the igniter live
  local f = io.open("phases.txt", "a")
  if f then f:write(p .. "\n"); f:close() end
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

local function valve(x) SRV_Channels:set_output_pwm(FN_VALVE, math.floor(1000 + 1000 * clamp(x, 0, 1) + 0.5)) end
local function position(newton)
  for i = 2, #MAP do
    local a, b = MAP[i - 1], MAP[i]
    if newton < b[2] then return a[1] + (b[1] - a[1]) * math.max(0, newton - a[2]) / (b[2] - a[2]) end
  end
  return 1
end

-- ArduPilot needs the thrust to know how strongly a swing of the nozzle acts. Full scale: 60 N.
local function steer(roll, pitch, newton)
  vehicle:set_target_angle_and_rate_and_throttle(roll, pitch, yaw0, 0, 0, 0, clamp(newton / 60, 0.3, 1))
end

local function emergency(why)
  gcs:send_text(2, "HOP emergency: " .. why)
  enter("EMERGENCY")
end

-- Lean against drift: the engine pushes along the body
local wx, wy = 0, 0                                                       -- learned push against steady wind, m/s2
local function lean(pos, v, force, dt)
  wx = clamp(wx - 0.05 * clamp(pos:x(), -3, 3) * dt, -1.2, 1.2); wy = clamp(wy - 0.05 * clamp(pos:y(), -3, 3) * dt, -1.2, 1.2)
  local kv, kp = 1.3, 0.35
  if phase == "LAND" then kv, kp = 1.6, 0.15 end                        -- close to the ground: stop drifting, the exact spot matters less
  local ax, ay = wx - kv * v:x() - kp * pos:x(), wy - kv * v:y() - kp * pos:y()
  local c, s = math.cos(math.rad(yaw0)), math.sin(math.rad(yaw0))
  local fwd, right = c * ax + s * ay, -s * ax + c * ay
  local k = math.max(G * 0.6, force)
  return clamp(math.deg(right / k), -10, 10), clamp(-math.deg(fwd / k), -10, 10)
end

-- want: vertical acceleration upwards, m/s2
local function push(want, pos, v, dt)
  local force = -ahrs:get_accel():z()                                   -- measured, m/s2 along the body
  local tilt = math.cos(ahrs:get_roll_rad()) * math.cos(ahrs:get_pitch_rad())
  local need = mass * (G + want) / math.max(0.8, tilt)
  engine = engine + (math.max(0, mass * force) - engine) * math.min(1, dt / 0.04)
  -- Tank pressure drops and no engine is like the other: learn the factor. Lead a little, because valve and flame are slow.
  trim = clamp(trim + 1.8 * (need - engine) / 80 * dt, 0.6, 2.5)
  valve(math.max(LEAST:get(), position((need + 0.6 * (need - engine)) * trim)))
  mass = math.max(0.7 * MASS:get(), mass - engine / (ISP:get() * G) * dt)
  local roll, pitch = lean(pos, v, force, dt)
  steer(roll, pitch, engine)
end

-- SELFTEST
-- HEIGHT

-- On the ground no switch may report an open leg
local function folded(wrong)
  if LEGS:get() == 0 then return end
  local n = rangefinder:has_data_orient(24) and rangefinder:distance_orient(24) - 1 or -1
  if math.abs(n) > 0.4 then wrong("switch", n) end
end

local before = 0
local function step()
  local t, dt = now() - t0, clamp(now() - before, 0.002, 0.05)
  before = now()
  local pos, v, cmd = ahrs:get_relative_position_NED_home(), ahrs:get_velocity_NED(), command()
  if phase == "BOOT" then
    valve(0)
    local bad = selftest(folded)
    if t > 1 then
      t0 = now()
      if vehicle:get_mode() ~= GUIDED then vehicle:set_mode(GUIDED) return end
      calm = (ahrs:healthy() and pos and v and arming:pre_arm_checks() and bad and #bad == 0) and calm + 1 or 0
      if calm >= 2 then calm = 0; enter("READY") end
    end
    return
  elseif phase == "READY" then
    local bad = selftest(folded)
    if not (cmd == 1 or (AUTO:get() > 0 and t > 1)) then return end
    if bad and #bad > 0 then return end                       -- the self-test has said what is wrong
    if vehicle:get_mode() ~= GUIDED then vehicle:set_mode(GUIDED) end
    if arming:arm() then yaw0 = math.deg(ahrs:get_yaw_rad()); mass = MASS:get(); wx, wy = 0, 0; abort = false; height_reset(); enter("SPOOL")
    elseif AUTO:get() == 0 then gcs:send_text(3, "HOP not ready to arm") end
    return
  elseif phase == "DONE" then valve(0) return
  elseif phase == "EMERGENCY" then
    valve(0)
    SRV_Channels:set_output_pwm(FN_CHUTE, 2000)                         -- also closes the shut-off valve
    if LEGS:get() > 0 then SRV_Channels:set_output_pwm(FN_LEGS, 2000) end
    if t > 40 then arming:disarm() end
    return
  end
  if not arming:is_armed() then valve(0); enter("DONE") return end
  if cmd == 2 then abort = true end

  -- Without working roll jets the rocket turns slowly. Let it turn, and keep leaning in the right direction.
  local turned = (math.deg(ahrs:get_yaw_rad()) - yaw0 + 540) % 360 - 180
  if math.abs(turned) > 10 then yaw0 = (yaw0 + turned + 540) % 360 - 180 end     -- ArduPilot refuses angles outside of a full circle
  local tilt = math.deg(math.acos(clamp(math.cos(ahrs:get_roll_rad()) * math.cos(ahrs:get_pitch_rad()), -1, 1)))
  tilted = (tilt > 45 or math.abs(ahrs:get_gyro():z()) > 5) and tilted + 1 or 0
  if tilted > 8 then emergency("tilt or spin") return end
  if not pos or not v then
    calm = calm + 1
    if calm > 30 then if phase == "SPOOL" or phase == "HOLD" then valve(0); arming:disarm() else emergency("position lost") end end
    return
  end
  local sink = v:z()
  local h, seen = best_height(-pos:z(), sink, math.cos(math.rad(tilt)), 3)
  if hs.wrong and phase == "COAST" then h = hs.now end                  -- climbing: too low a height would send it too high
  local blind = hs.wrong and not seen and h < 2                         -- further down than thought, no ground in sight

  if phase == "SPOOL" then
    if abort then arming:disarm() return end
    steer(0, 0, MASS:get() * G)
    if t > 1.5 then calm = 0; enter("BOOST") end
  elseif phase == "BOOST" then
    -- Light the engine at medium flow and wait until it really pushes
    SRV_Channels:set_output_pwm(FN_IGNITION, 2000)
    valve(0.3)
    local push_now = -ahrs:get_accel():z() * mass
    steer(0, 0, MASS:get() * G)
    if t > 0.5 and (h > 0.05 or push_now > 1.02 * mass * G) then calm = calm + 1 else
      if t > 0.8 then valve(0.3 + (t - 0.8) * 0.5) end                 -- not enough yet: open slowly
    end
    if calm > 3 then engine = push_now; vref = 0; enter("COAST") return end
    if t > 2.5 then valve(0); enter("HOLD") end
  elseif phase == "HOLD" then
    valve(0)
    if t > 1 then arming:disarm() end
  elseif phase == "COAST" then                                          -- climb
    local rest = HOP:get() - h
    local goal = rest > 0 and math.min(RISE:get(), math.sqrt(2 * 1.5 * rest)) or 0
    vref = math.min(goal, vref + 3 * dt)
    local ff = (goal > vref) and 3 or ((goal < RISE:get() and rest > 0) and -1.5 or 0)
    push(ff * 0.8 + 1.2 * (vref + sink), pos, v, dt)
    if rest < 0.6 or t > 30 or abort then vref = abort and math.min(0, sink) or 0; enter("FALL") end
  elseif phase == "FALL" or phase == "BRAKE" or phase == "LAND" then    -- descend and land
    -- Folding legs open at the top, high enough for the parachute if one of them stays shut. Each has a switch.
    if LEGS:get() > 0 then
      SRV_Channels:set_output_pwm(FN_LEGS, 2000)
      opened = opened or now()
      local locked = rangefinder:has_data_orient(24) and rangefinder:distance_orient(24) > 4.5
      if locked and opened < math.huge then opened = math.huge; gcs:send_text(5, "HOP legs open") elseif not locked and now() - opened > 1.5 then emergency("a leg stays shut") return end
    end
    -- How hard can it still brake? The learned factor tells what full thrust is by now. Keep a part of it in reserve.
    local full = MAP[#MAP][2] / math.max(1, trim)
    can = can + (clamp(0.5 * (0.93 * full / mass - G), 0.5, BRAKE:get()) - can) * math.min(1, dt / 0.5)
    local b, rest = can, h - 1.5
    local goal = 0.45
    if rest > 0 then goal = math.min(SINK:get(), math.sqrt(0.2 + 2 * b * rest)) end
    local away = math.sqrt(pos:x() ^ 2 + pos:y() ^ 2)
    if away > 1.5 and h < 4 and h > 1.5 and t < 30 then goal = 0 end    -- first back over the launch point
    -- Drifting sideways just above the ground: wait up to 4 s until a gust is over
    if h > 1 and h < 1.8 and waited < 4 and math.sqrt(v:x() ^ 2 + v:y() ^ 2) > 0.45 then goal = 0; waited = waited + dt end
    if blind then goal = hs.now > 9 and 3 or 1.5 end                    -- go on sinking, never climb
    vref = clamp(goal, vref - 6 * dt, vref + 2.5 * dt)
    local ff = (goal < SINK:get() and rest > 0 and vref >= goal - 0.1 and goal > 0) and b or 0
    if goal > vref + 0.1 then ff = -2 end
    push(ff * 0.9 + 1.4 * (sink - vref), pos, v, dt)
    if phase == "FALL" and rest > 0 and t > 1 and goal < SINK:get() then enter("BRAKE") end
    if h < 1.5 and phase ~= "LAND" and not blind then enter("LAND") end
    -- The engine cannot hold the rocket any more
    sunk = (math.abs(sink - vref) > 4) and sunk + 1 or 0
    if sunk > 15 and h > 6 then emergency(sink > vref and "falling" or "too much thrust") return end   -- lower down the parachute is too late: keep braking
    if phase == "LAND" then
      calm = (h < 0.06 and math.abs(sink) < 0.25) and calm + 1 or 0
      if h < 0.02 or calm > 12 then valve(0); enter("HOLD") end
    end
  end
  if phase == "COAST" then
    sunk = (t > 1.5 and math.abs(vref + sink) > 4) and sunk + 1 or 0
    if sunk > 15 then emergency(sink > -vref and "no thrust" or "too much thrust") return end
  end
end

local function run()
  local ok, err = pcall(step)
  local t = now()
  if not ok and t - last_sent > 1 then last_sent = t; gcs:send_text(2, "HOP error " .. tostring(err)); local f = io.open("phases.txt", "a"); if f then f:write("ERROR:" .. tostring(err):gsub("%s", "_") .. "\n"); f:close() end end
  return run, 10
end
gcs:send_text(6, "HOP hybrid script loaded")
return run, 1000
