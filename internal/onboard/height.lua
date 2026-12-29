-- Second opinion on the height. ArduPilot takes it from the barometer. Wind on the pressure port, gases from the motor or a
-- change of the weather mislead it by metres, and with 5 m too much the rocket brakes too late. So the vertical speed from GPS
-- is added up from the ground, and near the ground the range sensor counts. If they disagree, the lowest height is used:
-- braking too early only costs battery. LIMIT: allowed difference in m.
local hs = { ref = 0, base = nil, odd = 0, wrong = false, at = nil, mean = nil, good = 0, ranged = false }
local function height_reset()                                      -- on the ground, before the start
  hs.ref, hs.base, hs.odd, hs.wrong, hs.at, hs.mean, hs.good, hs.ranged = 0, baro:get_altitude(), 0, false, now(), nil, 0, false
end
-- ekf: height of ArduPilot, sink: speed downwards, up: 1 if upright, 0 if lying. Returns the height and whether the range sensor sees the ground.
local function best_height(ekf, sink, up, LIMIT)
  local t = now()
  local dt = math.min(0.1, t - (hs.at or t))
  hs.at = t
  local fix = gps:status(0) >= 3
  hs.ref = hs.ref - (fix and gps:velocity(0):z() or sink) * dt
  local ref = hs.ref - (fix and 0.15 * sink or 0)                  -- GPS is late
  hs.now = ref
  local b = baro:get_altitude() - (hs.base or 0)
  hs.odd = math.abs(b - ref) > LIMIT and hs.odd + dt or math.max(0, hs.odd - dt)
  if hs.odd > 0.3 and not hs.wrong then
    hs.wrong = true
    ahrs:set_posvelyaw_source_set(1)                               -- second set: height from GPS, so that the speed is right again
    gcs:send_text(3, string.format("HOP height %.0f or %.0f m?", b, ref))
  end
  local h = hs.wrong and math.min(b, ref) or ekf
  -- The range sensor counts if it moves along with the rocket, and only after it has seen the ground come closer from above 1.5 m
  local r = up > 0.85 and rangefinder:has_data_orient(25) and (rangefinder:distance_orient(25) - clear()) * up or nil
  if r and r < 7 then
    local gap = r - hs.ref
    if hs.mean and math.abs(gap - hs.mean) < 0.7 then hs.good = hs.good + dt else hs.mean, hs.good = gap, 0 end
    hs.mean = hs.mean + (gap - hs.mean) * math.min(1, dt / 0.5)
    if hs.good > 0.08 and r > 1.5 then hs.ranged = true end
    if hs.good == 0 and r > 1.5 then hs.ranged = false end
    if hs.ranged then return r, true end
  else hs.mean, hs.good = nil, 0 end
  return h, false
end
