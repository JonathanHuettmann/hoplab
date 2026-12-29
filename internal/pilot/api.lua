-- SPDX-License-Identifier: GPL-3.0-or-later
-- The part of ArduPilot's script interface that HopLab uses, on top of a few functions of pilot (written in Go).
local V = {}
V.__index = V
function V:x(v) if v then self[1] = v else return self[1] end end
function V:y(v) if v then self[2] = v else return self[2] end end
function V:z(v) if v then self[3] = v else return self[3] end end
function V:length() return math.sqrt(self[1] ^ 2 + self[2] ^ 2 + self[3] ^ 2) end
local function vector(x, y, z) if x then return setmetatable({ x, y, z }, V) end end
function Vector3f() return vector(0, 0, 0) end
local T = {}
T.__index = T
function T:tofloat() return self[1] end
function T:toint() return math.floor(self[1]) end
function millis() return setmetatable({ pilot.time() * 1000 }, T) end
local ln = math.log
math.log = function(x, base) return base and ln(x) / ln(base) or ln(x) end
math.atan = function(y, x) return math.atan2(y, x or 1) end

ahrs = {}
function ahrs:get_accel() return vector(pilot.accel()) end
function ahrs:get_gyro() return vector(pilot.gyro()) end
function ahrs:get_velocity_NED() return vector(pilot.velocity()) end
function ahrs:get_relative_position_NED_home() return vector(pilot.position()) end
function ahrs:get_relative_position_D_home() return -pilot.height() end
function ahrs:get_roll_rad() return (pilot.angles()) end
function ahrs:get_pitch_rad() local _, p = pilot.angles(); return p end
function ahrs:get_yaw_rad() local _, _, y = pilot.angles(); return y end
function ahrs:healthy() return true end
function ahrs:set_posvelyaw_source_set(n) pilot.source(n) end

vehicle = {}
function vehicle:get_mode() return pilot.mode() end
function vehicle:set_mode(m) return pilot.mode(m) end
function vehicle:set_target_angle_and_rate_and_throttle(roll, pitch, yaw, _, _, _, throttle) pilot.attitude(roll, pitch, yaw, throttle); return true end
function vehicle:set_target_velaccel_NED(v, a, _, yaw) pilot.speed(v[1], v[2], v[3], a[1], a[2], a[3], yaw); return true end

arming = {}
function arming:arm() return pilot.arm(true) end
function arming:disarm() return pilot.arm(false) end
function arming:is_armed() return pilot.arm() end
function arming:pre_arm_checks() return pilot.ready() end

rc = {}
function rc:run_aux_function(f, position) if f == 31 then pilot.stop(position == 2) end return true end
SRV_Channels = {}
function SRV_Channels:set_output_pwm(f, pwm) pilot.output(f, pwm) end
function SRV_Channels:get_output_pwm(f) return pilot.output(f) end

rangefinder = {}
function rangefinder:has_data_orient(o) return pilot.range(o) ~= nil end
function rangefinder:distance_orient(o) return pilot.range(o) or 0 end
function rangefinder:status_orient(o) return pilot.range(o) and 4 or 1 end
function rangefinder:ground_clearance_orient(o) return o == 25 and param:get("RNGFND1_GNDCLR") or 0.1 end

baro = {}
function baro:get_altitude() return pilot.baro() end
function baro:healthy() return true end
function baro:get_pressure() return 101325 * (1 - 2.25577e-5 * (200 + pilot.baro())) ^ 5.25588 end
gps = {}
function gps:status() return pilot.fix() and 6 or 1 end
function gps:num_sats() return pilot.fix() and 14 or 0 end
function gps:velocity() return vector(pilot.velocity()) or Vector3f() end
function gps:ground_speed() local v = self:velocity(); return math.sqrt(v[1] ^ 2 + v[2] ^ 2) end
battery = {}
function battery:num_instances() return 1 end
function battery:voltage() return (pilot.battery()) end
function battery:current_amps() local _, a = pilot.battery(); return a end
function battery:consumed_mah() local _, _, u = pilot.battery(); return u end

param = {}
function param:add_table() return true end
function param:add_param(_, i, name, value) pilot.param("HOP_" .. name, value); return true end
function param:get(name) return pilot.param(name) end
function param:set(name, v) pilot.param(name, v); return true end
local P = {}
P.__index = P
function P:init(name) self[1] = name; return pilot.param(name) ~= nil end
function P:get() return pilot.param(self[1]) end
function P:set(v) pilot.param(self[1], v); return true end
function Parameter(name) return setmetatable({ name }, P) end

gcs = {}
function gcs:send_text(severity, text) pilot.text(severity, text) end
function gcs:send_named_float(name, v) pilot.value(name, v) end
serial = {}
function serial:find_serial() end
mavlink = {}
function mavlink:init() end
function mavlink:register_rx_msgid() end
function mavlink:block_command() end
function mavlink:receive_chan() return pilot.command() end
string.unpack = pilot.unpack
local open = io.open
io = { open = function(name, how) return open(pilot.path(name), how) end }
os, dofile, loadfile, require = nil, nil, nil, nil
