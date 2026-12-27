-- SPDX-License-Identifier: GPL-3.0-or-later
-- HopLab flight sequence of the kilometre rocket: climb on fins, unfold, let the satellite out, fall lying across the air
-- towards the launch point, stand up, brake, land. Runs as an ArduPilot script. SIMULATION ONLY: never arms real hardware.
local GUIDED, LAND = 4, 9
local FN_IGNITION, FN_CHUTE, FN_UNFOLD, FN_HATCH = 94, 95, 100, 101
local STOP, RUN = 2, 0                                    -- positions of the motor emergency stop
local G = 9.81
local CMD_LONG, CMD_USER1, KEY = 76, 31010, 4711

-- Values below are replaced by HopLab from the project before upload.
assert(param:add_table(72, "HOP_", 14))
assert(param:add_param(72, 1, "WEIGHT", 0.36))  -- weight divided by full propeller thrust, satellite gone
assert(param:add_param(72, 2, "HEAVY", 0.41))   -- the same with the satellite
assert(param:add_param(72, 3, "BRAKE", 6))      -- planned braking, m/s2
assert(param:add_param(72, 4, "MARGIN", 3))     -- height at which braking is finished, m
assert(param:add_param(72, 5, "OPEN", 14))      -- climb speed at which the satellite goes out, m/s
assert(param:add_param(72, 6, "FLIP", 130))     -- height at which the rocket stands up, m
assert(param:add_param(72, 7, "PHASE", 0))      -- read by the payload script
assert(param:add_param(72, 8, "CARGO", 0))      -- 1: a satellite is on board
assert(param:add_param(72, 9, "AUTO", 0))       -- 1: launch without command (batch simulation)
assert(param:add_param(72, 10, "NORTH", 0))    -- landing point, m from the launch point, where the tower stands
assert(param:add_param(72, 11, "EAST", 0))
assert(param:add_param(72, 12, "CELLS", 0))   -- battery cells in series, 0: the self-test does not check the voltage
local function P(n) return Parameter("HOP_" .. n) end
local WEIGHT, HEAVY, BRAKE, MARGIN, OPEN, FLIP, PHASE, CARGO, AUTO = P("WEIGHT"), P("HEAVY"), P("BRAKE"), P("MARGIN"), P("OPEN"), P("FLIP"), P("PHASE"), P("CARGO"), P("AUTO")
local NORTH, EAST = P("NORTH"), P("EAST")
local IS_SIM = param:get("SIM_RATE_HZ") ~= nil

local ID = { BOOT = 0, READY = 1, SPOOL = 2, BOOST = 3, COAST = 4, FALL = 5, BRAKE = 6, LAND = 7, DONE = 8, HOLD = 9, EMERGENCY = 10, UNFOLD = 14, RELEASE = 15, FLIP = 16 }
local phase, t0, yaw0, calm, odd, last_sent, before = "BOOT", 0, 0, 0, 0, 0, 0
local abort, share, standing, legs_at, no_pos, still = false, 0.4, nil, nil, 0, 0
local nose, lean, ix, iy, aim = 0, 0, 0, 0, 0             -- while falling: heading and lean of the nose, learned wind, preferred heading
local SLOW = 7                                            -- m/s, upright. Faster, tail first, the fins want to turn the rocket over
local BACK = 3                                            -- m/s2, how hard the air pushes back while falling

mavlink:init(1, 10)
mavlink:register_rx_msgid(CMD_LONG)
mavlink:block_command(CMD_USER1)

local function now() return millis():tofloat() * 0.001 end
local function clamp(x, lo, hi) return math.max(lo, math.min(hi, x)) end
local function angle(a) return (a + 540) % 360 - 180 end
local function enter(p)
  phase = p; t0 = now(); calm = 0; PHASE:set(ID[p]); gcs:send_text(5, "HOP " .. p)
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
  local s = clamp(x * share, 0, 1)
  local u = (-0.35 + math.sqrt(0.1225 + 2.6 * s)) / 1.3
  s = clamp((u - 0.15) / 0.8, 0, 1)
  return math.max(0.002, 0.35 * s + 0.65 * s * s)
end
local function attitude(thrust, pitch, yaw)
  vehicle:set_target_angle_and_rate_and_throttle(0, pitch, yaw, 0, 0, 0, throttle(thrust))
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

local function emergency(why)
  gcs:send_text(2, "HOP emergency: " .. why)
  enter("EMERGENCY")
end

-- Climb rate from the barometer alone, over half a second. The estimate of the flight controller mixes many sensors; if one
-- of them misleads it, opening the hatch at full speed would tear the rocket apart. So the barometer has a say.
local seen, disagree = {}, nil
local function rising()
  local n = #seen
  if n == 0 or now() - seen[n][1] > 0.05 then
    seen[n + 1] = { now(), baro:healthy(0) and baro:get_altitude() or nil }
    if n > 12 then table.remove(seen, 1) end
  end
  local a, b = seen[1], seen[#seen]
  if not a[2] or not b[2] or b[1] - a[1] < 0.4 then return nil end
  return (b[2] - a[2]) / (b[1] - a[1])
end

-- Every arm and leg has a switch. All of them come as one signal.
local function open(n) return rangefinder:has_data_orient(24) and rangefinder:distance_orient(24) > 0.8 * n + 0.6 end

-- On the ground no switch may report an open arm or leg. Fixed legs always count as four open ones.
local function folded(wrong)
  local n = rangefinder:has_data_orient(24) and (rangefinder:distance_orient(24) - 1) / 0.8 or -1
  if n < -0.4 or n > 0.4 and math.abs(n - 4) > 0.4 then wrong("switch", n) end
end

local function step()
  local cmd, t, dt = command(), now() - t0, clamp(now() - before, 0.002, 0.05)
  before = now()
  local pos, v = ahrs:get_relative_position_NED_home(), ahrs:get_velocity_NED()

  if phase == "BOOT" then
    local bad = selftest(folded)
    if t > 1 then
      t0 = now()
      if vehicle:get_mode() ~= GUIDED then vehicle:set_mode(GUIDED) return end
      calm = (ahrs:healthy() and pos and v and arming:pre_arm_checks() and bad and #bad == 0) and calm + 1 or 0
      if calm >= 2 then enter("READY") end
    end
    return
  elseif phase == "READY" then
    local bad = selftest(folded)
    if not (cmd == 1 or (AUTO:get() > 0 and t > 1)) then return end
    if bad and #bad > 0 then return end                       -- the self-test has said what is wrong
    if not IS_SIM then gcs:send_text(2, "HOP launch is disabled on hardware"); return end
    if vehicle:get_mode() ~= GUIDED then vehicle:set_mode(GUIDED) end
    -- The propellers are folded and must not turn before the arms are open
    if arming:arm() then rc:run_aux_function(31, STOP); yaw0 = math.deg(ahrs:get_yaw_rad()); share = CARGO:get() > 0 and HEAVY:get() or WEIGHT:get(); abort = false; height_reset(); enter("SPOOL")
    else gcs:send_text(3, "HOP not ready to arm") end
    return
  elseif phase == "DONE" then return
  elseif phase == "EMERGENCY" then
    rc:run_aux_function(31, STOP)
    if t > 0.1 then SRV_Channels:set_output_pwm(FN_CHUTE, 2000) end
    if t > 300 then arming:disarm() end
    return
  end
  if not arming:is_armed() then enter("DONE") return end
  if cmd == 2 then abort = true end

  local up = math.cos(ahrs:get_roll_rad()) * math.cos(ahrs:get_pitch_rad())
  local tilt = math.deg(math.acos(clamp(up, -1, 1)))
  local gyro = ahrs:get_gyro()
  local force = -ahrs:get_accel():z() / G
  local flying = phase ~= "SPOOL" and phase ~= "BOOST" and phase ~= "HOLD"
  no_pos = (pos and v) and 0 or no_pos + 1
  if no_pos > 0 then
    if no_pos < 30 then return end
    if not flying then if phase ~= "BOOST" then arming:disarm() end return end
    if -ahrs:get_relative_position_D_home() > 40 then emergency("position lost") elseif vehicle:get_mode() ~= LAND then vehicle:set_mode(LAND) end
    return
  end
  local sink = v:z()
  -- A kilometre up and down leaves every height some metres off. Near the ground the range sensor knows better.
  local h, seen = best_height(-pos:z(), sink, up, 15 + 0.05 * math.abs(hs.ref))
  pos:x(pos:x() - NORTH:get()); pos:y(pos:y() - EAST:get())      -- from here on: position beside the landing point

  if phase == "SPOOL" then
    if abort then arming:disarm() return end
    if t > 1 then enter("BOOST") end
    return
  elseif phase == "BOOST" then
    SRV_Channels:set_output_pwm(FN_IGNITION, (calm > 5 or abort) and 1000 or 2000)
    if force > 2 or h > 2 then calm = calm + 1 end
    if calm > 5 and force < 0.3 then enter("COAST") return end
    if calm <= 5 and t > 1.5 then enter("HOLD") end
    return
  elseif phase == "HOLD" then
    -- No ignition. Solid motors can fire late: wait with everything folded.
    if force > 2 then enter("BOOST") return end
    if t > 8 then arming:disarm() end
    return
  elseif phase == "COAST" then
    local slow, rise = -sink < OPEN:get(), rising()
    if slow and rise and rise > OPEN:get() + 15 then
      -- One of the two is wrong. Wait: too late is safer than too fast.
      if not disagree then disagree = now(); gcs:send_text(3, string.format("HOP climb %.0f or %.0f m/s?", -sink, rise)) end
      if now() - disagree < 8 then return end
    end
    if slow or (rise and rise < -8) then enter(CARGO:get() > 0 and "RELEASE" or "UNFOLD") end
    return
  elseif phase == "RELEASE" then
    -- The fins still hold the rocket steady and the propellers are folded: nothing the satellite could hit.
    SRV_Channels:set_output_pwm(FN_HATCH, 2000)
    if t > 0.5 then share = WEIGHT:get(); enter("UNFOLD") end
    return
  end

  -- From here on the propellers steer
  local spin = math.abs(gyro:z())
  odd = (spin > 6 or sink > 38 or tilt > 135 or (phase == "BRAKE" and tilt > 60)) and odd + 1 or 0
  if odd > 15 then emergency(spin > 6 and "spin" or sink > 38 and "too fast" or "tilt") return end

  if phase == "UNFOLD" then
    -- Stand up first: across the air the body loses its sideways speed within seconds.
    if not standing then
      SRV_Channels:set_output_pwm(FN_UNFOLD, 1500)
      if not open(4) then
        if t > 1.2 then emergency("an arm stays shut") end
        return
      end
      rc:run_aux_function(31, RUN)
      standing = now()
      -- Which way does the nose point? It can lie almost flat, then the heading alone says little.
      local r, p, y = ahrs:get_roll_rad(), ahrs:get_pitch_rad(), ahrs:get_yaw_rad()
      local nx = -(math.cos(r) * math.sin(p) * math.cos(y) + math.sin(r) * math.sin(y))
      local ny = -(math.cos(r) * math.sin(p) * math.sin(y) - math.sin(r) * math.cos(y))
      nose = math.deg(math.atan(ny, nx))
      -- Turn about the long axis as little as possible: keep the side that points down
      yaw0 = nose
      lean = tilt
    end
    lean = math.max(0, lean - 60 * dt)
    attitude(clamp(1.15 + 0.08 * sink, 0.9, 1.5), -lean, yaw0)
    local side = math.sqrt(v:x() ^ 2 + v:y() ^ 2)
    if lean == 0 and ((tilt < 25 and side < 6 and now() - standing > 1.5) or now() - standing > 14) then nose = yaw0; aim = nose; ix, iy = 0, 0; enter("FALL") end
  elseif phase == "FALL" then
    -- Lie across the air: the body brakes, the propellers only steer and push towards the launch point.
    local ex, ey = -pos:x(), -pos:y()
    local far = math.sqrt(ex * ex + ey * ey)
    local fast = math.min(6, 0.12 * far) / math.max(far, 0.1)
    local dx, dy = ex * fast - v:x(), ey * fast - v:y()
    ix, iy = clamp(ix + 0.08 * dx * dt, -3, 3), clamp(iy + 0.08 * dy * dt, -3, 3)
    local ax, ay = 0.7 * dx + ix, 0.7 * dy + iy                     -- wanted acceleration
    local much = math.max(1, math.sqrt(ax * ax + ay * ay) / (BACK * 0.85))
    ax, ay = ax / much, ay / much
    -- Leaning back a little, the air pushes the rocket backwards and the propellers forwards. The balance of the two
    -- speeds it up or slows it down without having to turn around.
    local goal = far > 60 and math.atan(ey, ex) or math.sqrt(ix * ix + iy * iy) > 0.7 and math.atan(iy, ix) or math.rad(aim)
    aim = angle(aim + clamp(angle(math.deg(goal) - aim), -25 * dt, 25 * dt))
    local fx, fy = ax + BACK * math.cos(math.rad(aim)), ay + BACK * math.sin(math.rad(aim))
    local wanted = math.deg(math.atan(fy, fx))
    local f = math.sqrt(fx * fx + fy * fy) * math.max(0, math.cos(math.rad(angle(wanted - nose))))
    nose = angle(nose + clamp(angle(wanted - nose), -45 * dt, 45 * dt))
    local push = clamp(f / G, 0.25, 0.8)
    -- Too fast forwards the fins would pull the nose down into a dive: lean back early, with more thrust to steer with
    local along = v:x() * math.cos(math.rad(nose)) + v:y() * math.sin(math.rad(nose))
    local dive = math.max(0, along - 10) * 0.6 + math.max(0, tilt - lean - 6) * 0.4
    if dive > 0 then push = math.max(push, 0.5) end
    -- The nose drops further than wanted: more thrust gives the propellers more to steer with. Still falling nose first? Stand up again.
    local drop = tilt - lean - 8
    if drop > 0 then push = math.max(push, math.min(1.4, 0.5 + 0.03 * drop)) end
    if (along > 17 and drop > 6 or tilt > 122) and h > 260 then yaw0 = nose; standing = now(); enter("UNFOLD") return end
    local back = math.min(12, math.max(0.5, push * G - f + BACK) + dive)
    lean = lean + clamp((drop > 12 and 25 or math.deg(math.atan(G, back))) - lean, -30 * dt, 45 * dt)
    attitude(push, -lean, nose)
    if h < FLIP:get() or abort and h < 300 then enter("FLIP") end
  elseif phase == "FLIP" then
    lean = math.max(0, lean - 70 * dt)
    attitude(clamp(1 + 0.08 * (sink - SLOW), 0.8, 1.6), -lean, nose)
    if tilt < 20 and lean == 0 then
      calm = calm + 1
      if not legs_at and calm > 10 then SRV_Channels:set_output_pwm(FN_UNFOLD, 2000); legs_at = now() end
      if legs_at and open(8) then yaw0 = nose; gcs:send_text(5, "HOP legs open"); enter("BRAKE") return end
    end
    if h < 55 or t > 6 then emergency(legs_at and "a leg stays shut" or "not upright") end
  elseif phase == "BRAKE" then
    local a, rest = BRAKE:get(), h - MARGIN:get()
    local want = 0.8
    if rest > 0 then want = math.min(SLOW, math.sqrt(0.64 + 2 * a * math.max(0, rest - 0.2 * sink))) end
    want = math.min(want, math.max(sink + 1, 0.8))
    -- Down at the margin height: fly over the launch point first, then land
    local away = math.sqrt(pos:x() ^ 2 + pos:y() ^ 2)
    if away > 1 and t < 60 and rest < 0.3 and not abort then want = clamp(0.8 * rest, -0.8, 0.8) end
    if away > 25 and rest < 25 and t < 60 and not abort then want = clamp(0.5 * (h - 20), -2, want) end   -- high enough above trees
    -- Height unsure and no ground in sight: it is further down than thought. Go on sinking, never climb.
    if hs.wrong and not seen and rest < 0.3 then want = hs.now > 9 and 3 or 1.5 end
    local side = clamp(2 + h / 10, 2, 9)
    local target, ff = Vector3f(), Vector3f()
    local k = math.min(0.6, side / math.max(0.1, away))
    target:x(-k * pos:x()); target:y(-k * pos:y()); target:z(want)
    if want > 1 and want < SLOW - 0.1 and want < sink + 0.9 then ff:z(-a) end
    vehicle:set_target_velaccel_NED(target, ff, true, yaw0, false, 0, false)
    -- Told to sink but standing still: that is the ground, whatever the height says
    still = ((h < 8 or hs.wrong) and want >= 0.5 and math.abs(sink) < 0.15) and still + dt or 0
    if h < 1.2 and sink < 1.2 and (seen or not hs.wrong) or still > 2 then vehicle:set_mode(LAND); enter("LAND") end
  end
end

local function run()
  local ok, err = pcall(step)
  local t = now()
  if not ok and t - last_sent > 1 then
    last_sent = t; gcs:send_text(2, "HOP error " .. tostring(err))
    local f = io.open("phases.txt", "a"); if f then f:write("ERROR:" .. tostring(err):gsub("%s", "_") .. "\n"); f:close() end
  end
  return run, 10
end
gcs:send_text(6, "HOP high script loaded")
return run, 1000
