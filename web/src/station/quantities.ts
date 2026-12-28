// SPDX-License-Identifier: GPL-3.0-or-later
// What the flight controller sends, in words and units people use. Everything else is available under its own name.
import type { Text } from '../api'

export type Latest = { key: string; value: number; age: number; rate: number; text?: string; unit?: string }
type From = [key: string, factor: number]
/** `radio`: where the live data has it. `card`: where a recording from the memory card has it. */
export type Quantity = { id: string; name: Text; unit: string; digits: number; group: Text; radio: From; card?: From }

const T = (de: string, en: string): Text => ({ de, en }), DEG = 180 / Math.PI
const flight = T('Flug', 'Flight'), power = T('Akku', 'Battery'), motors = T('Motoren', 'Motors'), engine = T('Triebwerk', 'Engine'), air = T('Luft und Boden', 'Air and ground'), quality = T('Messqualität', 'Quality of the data')
const q = (id: string, group: Text, name: Text, unit: string, digits: number, radio: From, card?: From): Quantity => ({ id, group, name, unit, digits, radio, card })

export const QUANTITIES: Quantity[] = [
  q('height', flight, T('Höhe', 'Height'), 'm', 1, ['GLOBAL_POSITION_INT.relative_alt', 0.001], ['POS.RelHomeAlt', 1]),
  q('climb', flight, T('Steigrate', 'Climb rate'), 'm/s', 1, ['LOCAL_POSITION_NED.vz', -1], ['XKF1 0.VD', -1]),
  q('speed', flight, T('Tempo über Grund', 'Ground speed'), 'm/s', 1, ['VFR_HUD.groundspeed', 1], ['GPS 0.Spd', 1]),
  q('north', flight, T('Nach Norden', 'To the north'), 'm', 1, ['LOCAL_POSITION_NED.x', 1], ['XKF1 0.PN', 1]),
  q('east', flight, T('Nach Osten', 'To the east'), 'm', 1, ['LOCAL_POSITION_NED.y', 1], ['XKF1 0.PE', 1]),
  q('roll', flight, T('Neigung zur Seite', 'Tilt sideways'), '°', 1, ['ATTITUDE.roll', DEG], ['ATT.Roll', 1]),
  q('pitch', flight, T('Neigung vor und zurück', 'Tilt forward and back'), '°', 1, ['ATTITUDE.pitch', DEG], ['ATT.Pitch', 1]),
  q('yaw', flight, T('Drehung um die Längsachse', 'Turn about the long axis'), '°', 0, ['ATTITUDE.yaw', DEG], ['ATT.Yaw', 1]),
  q('rollrate', flight, T('Drehrate zur Seite', 'Turning rate sideways'), '°/s', 0, ['ATTITUDE.rollspeed', DEG], ['RATE.R', 1]),
  q('pitchrate', flight, T('Drehrate vor und zurück', 'Turning rate forward and back'), '°/s', 0, ['ATTITUDE.pitchspeed', DEG], ['RATE.P', 1]),
  q('push', flight, T('Beschleunigung längs', 'Acceleration lengthwise'), 'm/s²', 1, ['RAW_IMU.zacc', -0.00980665], ['IMU 0.AccZ', -1]),
  q('volts', power, T('Spannung', 'Voltage'), 'V', 2, ['SYS_STATUS.voltage_battery', 0.001], ['BAT 0.Volt', 1]),
  q('amps', power, T('Strom', 'Current'), 'A', 1, ['SYS_STATUS.current_battery', 0.01], ['BAT 0.Curr', 1]),
  q('used', power, T('Verbraucht', 'Used'), 'mAh', 0, ['BATTERY_STATUS 0.current_consumed', 1], ['BAT 0.CurrTot', 1000]),
  q('left', power, T('Restladung', 'Charge left'), '%', 0, ['SYS_STATUS.battery_remaining', 1], ['BAT 0.RemPct', 1]),
  q('supply', power, T('Versorgung der Elektronik', 'Supply of the electronics'), 'V', 2, ['POWER_STATUS.Vcc', 0.001], ['POWR.Vcc', 1]),
  q('throttle', motors, T('Gas', 'Throttle'), '%', 0, ['VFR_HUD.throttle', 1], ['CTUN.ThO', 100]),
  ...[1, 2, 3, 4].map(i => q('motor' + i, motors, T('Motor ' + i, 'Motor ' + i), '%', 0, [`SERVO_OUTPUT_RAW 0.servo${i}_raw`, 0.1], ['RCOU.C' + i, 0.1])),
  ...[1, 2, 3, 4].map(i => q('rpm' + i, motors, T(`Drehzahl Motor ${i}`, `Speed of motor ${i}`), '1/min', 0, [`ESC_TELEMETRY_1_TO_4.rpm[${i - 1}]`, 1], [`ESC ${i - 1}.RPM`, 1])),
  ...[1, 2, 3, 4].map(i => q('hot' + i, motors, T(`Reglertemperatur ${i}`, `Controller temperature ${i}`), '°C', 0, [`ESC_TELEMETRY_1_TO_4.temperature[${i - 1}]`, 1], [`ESC ${i - 1}.Temp`, 1])),
  q('thrust', engine, T('Schub', 'Thrust'), 'N', 0, ['NAMED_VALUE_FLOAT ENG_THRUST.value', 1]),
  q('tank', engine, T('Tankdruck', 'Tank pressure'), 'bar', 1, ['NAMED_VALUE_FLOAT ENG_TANK.value', 1]),
  q('chamber', engine, T('Brennkammerdruck', 'Chamber pressure'), 'bar', 1, ['NAMED_VALUE_FLOAT ENG_CHAMBR.value', 1]),
  q('valve', engine, T('Ventil offen', 'Valve open'), '%', 0, ['NAMED_VALUE_FLOAT ENG_VALVE.value', 1]),
  q('nozzle', engine, T('Düse geschwenkt', 'Nozzle swing'), '°', 1, ['NAMED_VALUE_FLOAT ENG_SWING.value', 1]),
  q('ground', air, T('Abstand zum Boden', 'Distance to the ground'), 'm', 2, ['DISTANCE_SENSOR 0.current_distance', 0.01], ['RFND 0.Dist', 1]),
  q('pressure', air, T('Luftdruck', 'Air pressure'), 'hPa', 1, ['SCALED_PRESSURE.press_abs', 1], ['BARO 0.Press', 0.01]),
  q('warmth', air, T('Temperatur am Flugregler', 'Temperature at the flight controller'), '°C', 1, ['SCALED_PRESSURE.temperature', 0.01], ['BARO 0.Temp', 1]),
  q('arrived', quality, T('Angekommene Daten', 'Data that arrived'), '%', 0, ['LINK.arrived', 1]),
  q('messages', quality, T('Meldungen je Sekunde', 'Messages per second'), '', 0, ['LINK.rate', 1]),
  q('pause', quality, T('Längste Funkpause', 'Longest pause of the radio'), 's', 2, ['LINK.pause', 1]),
  q('sats', quality, T('Satelliten', 'Satellites'), '', 0, ['GPS_RAW_INT.satellites_visible', 1], ['GPS 0.NSats', 1]),
  q('shake', quality, T('Vibration', 'Vibration'), 'm/s²', 1, ['VIBRATION.vibration_z', 1], ['VIBE 0.VibeZ', 1]),
  q('errpos', quality, T('Fehlermaß Position', 'Position error measure'), '', 2, ['EKF_STATUS_REPORT.pos_horiz_variance', 1], ['XKF4 0.SP', 1]),
  q('errheight', quality, T('Fehlermaß Höhe', 'Height error measure'), '', 2, ['EKF_STATUS_REPORT.pos_vert_variance', 1], ['XKF4 0.SH', 1]),
  q('errcompass', quality, T('Fehlermaß Kompass', 'Compass error measure'), '', 2, ['EKF_STATUS_REPORT.compass_variance', 1], ['XKF4 0.SM', 1]),
  q('load', quality, T('Auslastung des Flugreglers', 'Load of the flight controller'), '%', 0, ['SYS_STATUS.load', 0.1], ['PM.Load', 0.1]),
]
const known = new Map(QUANTITIES.map(x => [x.id, x]))

export type Resolved = { id: string; key: string; factor: number; name: Text; unit: string; digits: number; raw: boolean }
/** Motors get pulses from 1000 to 2000 µs, shown as 0 to 100 %. */
export const convert = (r: Resolved, v: number) => (r.id.startsWith('motor') ? Math.max(0, Math.min(100, v * 0.1 - 100)) : v * r.factor)

/** Finds a quantity in the data at hand. An id that is no quantity is the name of a raw value. */
export function resolve(id: string, values: Map<string, Latest>, channels: { name: string; label: Text; unit: string }[] = []): Resolved {
  const x = known.get(id)
  if (x) {
    const [key, factor] = x.card && !values.has(x.radio[0]) && values.has(x.card[0]) ? x.card : x.radio
    return { id, key, factor, name: x.name, unit: x.unit, digits: x.digits, raw: false }
  }
  const named = /^NAMED_VALUE_FLOAT (\S+)\.value$/.exec(id)?.[1], channel = named && channels.find(c => c.name === named)
  if (channel) return { id, key: id, factor: 1, name: channel.label, unit: channel.unit, digits: 1, raw: false }
  const v = values.get(id), size = Math.abs(v?.value ?? 0)
  return { id, key: id, factor: 1, name: { de: named ?? id, en: named ?? id }, unit: (v?.unit ?? '').replace('degheading', '°').replace(/deg(latitude|longitude)/, '°').replace('degC', '°C').replace('deg', '°'), digits: Number.isInteger(size) ? 0 : size < 1 ? 4 : size < 100 ? 2 : 1, raw: true }
}
