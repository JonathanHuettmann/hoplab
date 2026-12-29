-- What the range sensor reads while the rocket stands: RNGFND1_GNDCLR, in m
local function clear() return rangefinder:ground_clearance_orient(25) end

-- Self-test on the ground, once a second. The rocket has to stand still. Returns nil while it is still collecting,
-- otherwise the list of what is wrong. ArduPilot's own checks come on top. A rocket with more to check passes a function.
local st = { n = 0, a = { 0, 0, 0 }, w = { 0, 0, 0 }, bad = nil, told = {}, at = 0 }
local function selftest(more)
  local a, w = ahrs:get_accel(), ahrs:get_gyro()
  local av, wv = { a:x(), a:y(), a:z() }, { w:x(), w:y(), w:z() }
  for i = 1, 3 do st.a[i] = st.a[i] + av[i]; st.w[i] = st.w[i] + wv[i] end
  st.n = st.n + 1
  if st.n < 100 then return st.bad end
  local x, y, z = st.a[1] / st.n, st.a[2] / st.n, st.a[3] / st.n
  local turn = math.sqrt(st.w[1] ^ 2 + st.w[2] ^ 2 + st.w[3] ^ 2) / st.n
  st.n, st.a, st.w = 0, { 0, 0, 0 }, { 0, 0, 0 }
  local bad = {}
  local function wrong(what, value) bad[#bad + 1] = string.format("%s %.1f", what, value) end
  -- Gravity is the only force: its size checks the sensor, its direction whether rocket and flight controller stand straight
  local g = math.sqrt(x * x + y * y + z * z)
  if g < 9.3 or g > 10.3 then wrong("gravity", g) end
  local lean = math.deg(math.acos(math.max(-1, math.min(1, -z / math.max(0.1, g)))))
  if lean > 5 then wrong("lean", lean) end
  if turn > 0.05 then wrong("turning", math.deg(turn)) end
  local r = rangefinder:has_data_orient(25) and rangefinder:distance_orient(25) or -1
  if r < math.max(0.02, clear() - 0.12) or r > clear() + 0.12 then wrong("range", r) end -- also finds the settings of another rocket
  local v = ahrs:get_velocity_NED()
  if v and v:length() > 1 then wrong("speed", v:length()) end
  if gps:status(0) < 3 or gps:num_sats(0) < 6 then wrong("gps", gps:num_sats(0)) end
  local cells = param:get("HOP_CELLS") or 0
  local volts = battery:num_instances() > 0 and battery:voltage(0) or 0
  if cells > 0 and volts / cells < 3.7 then wrong("battery", volts / cells) end
  if more then more(wrong) end
  st.bad = bad
  -- Tell what is wrong when it is new and again every ten seconds, and what is right again. GPS needs a while after switching on.
  local t, now_bad = millis():tofloat() * 0.001, {}
  local again = t - st.at > 10
  if again then st.at = t end
  for _, b in ipairs(bad) do
    local what = b:match("^%a+")
    if what ~= "gps" or t > 45 then
      now_bad[what] = true
      if again or not st.told[what] then gcs:send_text(3, "HOP check " .. b) end
    end
  end
  for what in pairs(st.told) do
    if not now_bad[what] then gcs:send_text(5, "HOP checked " .. what) end
  end
  st.told = now_bad
  return bad
end
