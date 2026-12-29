-- SPDX-License-Identifier: GPL-3.0-or-later
-- HopLab hover on a tether: propellers only, rise to a low height, stay there, land. Runs as an ArduPilot script instead of
-- the flight program. It contains no command for igniters or the parachute: fly it without solid motors.
-- SIMULATION ONLY at this stage: on a real flight controller it runs the self-test but never arms.
local GUIDED, LAND = 4, 9
local G = 9.81
local CMD_LONG, CMD_USER1, KEY = 76, 31010, 4711

-- Values below are replaced by HopLab from the project before upload.
assert(param:add_table(72, "HOP_", 7))
assert(param:add_param(72, 1, "HEIGHT", 1))     -- m above the ground
assert(param:add_param(72, 2, "TIME", 20))      -- s to stay there
assert(param:add_param(72, 3, "SLACK", 0.6))    -- m the tether is longer than the height
assert(param:add_param(72, 4, "WEIGHT", 0.236)) -- weight divided by full propeller thrust
assert(param:add_param(72, 5, "AUTO", 0))       -- 1: start without command (batch simulation)
assert(param:add_param(72, 6, "PHASE", 0))      -- read by the payload script
assert(param:add_param(72, 7, "CELLS", 0))      -- battery cells in series, 0: do not check the voltage
local HEIGHT, TIME, SLACK = Parameter("HOP_HEIGHT"), Parameter("HOP_TIME"), Parameter("HOP_SLACK")
local WEIGHT, AUTO, PHASE = Parameter("HOP_WEIGHT"), Parameter("HOP_AUTO"), Parameter("HOP_PHASE")
local IS_SIM = param:get("SIM_RATE_HZ") ~= nil

local ID = { BOOT = 0, READY = 1, SPOOL = 2, LAND = 7, DONE = 8, BLIND = 11, HOVER = 17 }
local phase, t0, yaw0, calm, last_sent = "BOOT", 0, 0, 0, 0
local x0, y0, z0, flying, lift = 0, 0, 0, false, 0
local low = { r = nil, sink = 0, t = 0, still = 0 }

mavlink:init(1, 10)
mavlink:register_rx_msgid(CMD_LONG)
mavlink:block_command(CMD_USER1)

local function now() return millis():tofloat() * 0.001 end
local function clamp(x, m) return math.max(-m, math.min(m, x)) end
local function enter(p)
  phase = p; t0 = now(); PHASE:set(ID[p]); gcs:send_text(5, "HOP " .. p)
  if AUTO:get() > 0 then
    local f = io.open("phases.txt", "a")
    if f then f:write(p .. "\n"); f:close() end
  end
end

-- SELFTEST

-- Thrust as a multiple of the weight, see flight.lua
local function throttle(x)
  local share = math.max(0, math.min(1, x * WEIGHT:get()))
  local u = (-0.35 + math.sqrt(0.1225 + 2.6 * share)) / 1.3
  local s = math.max(0, math.min(1, (u - 0.15) / 0.8))
  return math.max(0.002, 0.35 * s + 0.65 * s * s)
end
local function upright(thrust)
  vehicle:set_target_angle_and_rate_and_throttle(0, 0, yaw0, 0, 0, 0, throttle(thrust))
end

-- USER_1 command: param1 1 = start, 2 = land now, param2 = key
local function command()
  local msg = mavlink:receive_chan()
  if not msg then return nil end
  msg = msg .. string.rep("\0", 40)
  if string.unpack("<I3", msg, 10) ~= CMD_LONG then return nil end
  local p1, p2, _, _, _, _, _, id = string.unpack("<fffffffI2", msg, 13)
  if id == CMD_USER1 and math.floor(p2 + 0.5) == KEY then return math.floor(p1 + 0.5) end
  return nil
end

local function off(why)
  gcs:send_text(2, "HOP stopped: " .. why)
  arming:disarm()                       -- low enough that falling is better than flying on
  if arming:is_armed() then rc:run_aux_function(31, 2) end
  enter("DONE")
end

-- Without a position: upright, down by the range sensor and the barometer. It drifts with the wind, the tether holds it.
local function settle()
  local t, a = now(), ahrs:get_accel():z() + G
  local r = rangefinder:has_data_orient(25) and rangefinder:distance_orient(25) or 0.5
  if not low.r then low.r, low.t = r, t; low.sink = 0 end
  local dt = t - low.t
  if dt < 0.005 then return end
  low.sink = low.sink + a * dt
  local guess = low.r - low.sink * dt
  low.sink = low.sink - (r - guess) * 8 * dt
  low.r, low.t = guess + (r - guess) * 6 * dt, t
  -- After six seconds it must be down: take thrust away little by little, whatever the sensor says
  upright(math.max(0.3, math.min(1.3, 1 + (low.sink - 0.35) * 0.4 - math.max(0, t - t0 - 6) * 0.05)))
  low.still = (t - t0 > 1.5 and math.abs(low.sink) < 0.15 and (r < clear() + 0.1 or t - t0 > 9)) and low.still + dt or 0
  if low.still > 0.5 or t - t0 > 20 then arming:disarm() end
end

local function step()
  local cmd, t = command(), now() - t0
  local pos, v = ahrs:get_relative_position_NED_home(), ahrs:get_velocity_NED()
  if phase == "BOOT" then
    local bad = selftest()
    if t > 1 then
      t0 = now()
      if vehicle:get_mode() ~= GUIDED then vehicle:set_mode(GUIDED) return end
      calm = (ahrs:healthy() and pos and v and arming:pre_arm_checks() and bad and #bad == 0) and calm + 1 or 0
      if calm >= 2 then enter("READY") end
    end
    return
  elseif phase == "READY" then
    local bad = selftest()
    if not (cmd == 1 or (AUTO:get() > 0 and t > 1)) then return end
    if bad and #bad > 0 then return end
    if not IS_SIM then gcs:send_text(2, "HOP launch is disabled on hardware"); return end
    if vehicle:get_mode() ~= GUIDED then vehicle:set_mode(GUIDED) end
    if pos and arming:arm() then
      yaw0 = math.deg(ahrs:get_yaw_rad()); x0, y0, z0 = pos:x(), pos:y(), pos:z(); flying = false
      enter("SPOOL")
    else gcs:send_text(3, "HOP not ready to arm") end
    return
  elseif phase == "DONE" then return end
  if not arming:is_armed() then enter("DONE") return end

  local tilt = math.deg(math.acos(math.max(-1, math.min(1, math.cos(ahrs:get_roll_rad()) * math.cos(ahrs:get_pitch_rad())))))
  if tilt > 25 then off("tilt") return end
  if math.abs(ahrs:get_gyro():z()) > 4 then off("spin") return end
  if phase == "SPOOL" then
    if cmd == 2 or not pos then arming:disarm() return end
    upright(math.min(0.8, 0.1 + t * 0.35))
    if t > 2.5 then enter("HOVER") end
    return
  end
  if not pos or not v then
    if phase ~= "BLIND" then
      gcs:send_text(3, "HOP position lost"); vehicle:set_mode(GUIDED); low.r = nil; enter("BLIND")
    end
  end
  if phase == "BLIND" then settle() return end
  local h = z0 - pos:z()
  local away = math.sqrt((pos:x() - x0) ^ 2 + (pos:y() - y0) ^ 2)
  if phase == "HOVER" then
    -- Ends before the tether does
    local why = cmd == 2 and "" or t > TIME:get() + HEIGHT:get() / 0.4 + 2 and "" or h > HEIGHT:get() + SLACK:get() * 0.8 and "too high" or away > 1.2 and "drift" or nil
    if why then
      if why ~= "" then gcs:send_text(3, "HOP landing: " .. why) end
      vehicle:set_mode(LAND); enter("LAND")
      return
    end
    -- Lift off by thrust, gently more until it leaves the ground. A speed command would not take off: ArduPilot still thinks it is landed.
    if not flying then
      flying = h > 0.25 and v:z() < -0.1
      if t > 6 then off("no lift-off") return end
      -- Commanded thrust against the one the acceleration sensor feels: right weight and thrust give 100 %
      if flying then gcs:send_text(5, string.format("HOP lift-off at %.0f %% of the planned thrust", 100 * lift / math.max(0.3, -ahrs:get_accel():z() / G))) end
      lift = math.min(1.7, 0.8 + t * 0.2 - math.max(0, -v:z() - 0.3) * 0.5)
      upright(lift)
      return
    end
    local target = Vector3f()
    target:x(clamp(-0.8 * (pos:x() - x0), 0.5)); target:y(clamp(-0.8 * (pos:y() - y0), 0.5))
    target:z(math.max(-0.4, math.min(0.3, h - HEIGHT:get())))
    vehicle:set_target_velaccel_NED(target, Vector3f(), true, yaw0, false, 0, false)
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
