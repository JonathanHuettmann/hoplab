-- SPDX-License-Identifier: GPL-3.0-or-later
-- HopLab lamp test of the igniter circuit. Runs instead of the flight program and knows one thing only: close the relay switch
-- on output S9 for a moment, with a lamp in the place of the igniter. It never arms and has no command for motors or the parachute.
-- SIMULATION ONLY at this stage: on a real flight controller the output stays off.
local CMD_LONG, CMD_USER1, KEY = 76, 31010, 4711
local FN_IGNITION = 94        -- servo function Script1, output S9
local LONGEST = 1.5           -- s, the same limit as in the flight program
local IS_SIM = param:get("SIM_RATE_HZ") ~= nil
local on, told = nil, 0

mavlink:init(1, 10)
mavlink:register_rx_msgid(CMD_LONG)
mavlink:block_command(CMD_USER1)

local function now() return millis():tofloat() * 0.001 end

-- USER_1 command: param1 1 = relay on, 2 = relay off now, param2 = key
local function command()
  local msg = mavlink:receive_chan()
  if not msg then return nil end
  msg = msg .. string.rep("\0", 40)
  if string.unpack("<I3", msg, 10) ~= CMD_LONG then return nil end
  local p1, p2, _, _, _, _, _, id = string.unpack("<fffffffI2", msg, 13)
  if id == CMD_USER1 and math.floor(p2 + 0.5) == KEY then return math.floor(p1 + 0.5) end
  return nil
end

local function run()
  local cmd, t = command(), now()
  if cmd == 1 and not on then
    if not IS_SIM then gcs:send_text(2, "HOP lamp test is disabled on hardware")
    elseif arming:is_armed() then gcs:send_text(3, "HOP lamp test only while disarmed")
    else on = t end
  end
  if cmd == 2 or (on and t - on >= LONGEST) then on = nil end
  SRV_Channels:set_output_pwm(FN_IGNITION, on and 2000 or 1000)
  if t - told > 1 then told = t; gcs:send_text(6, "HOP lamp ready") end
  return run, 10
end
return run, 1000
