// SPDX-License-Identifier: GPL-3.0-or-later
// One sign for every module and step.
const PATHS: Record<string, string> = {
  flight: 'M12 2c3 3 4 6 4 10v5H8v-5c0-4 1-7 4-10zM8 13l-3 4v3l3-3M16 13l3 4v3l-3-3M12 20v2M12 8v2',
  motion: 'M4 20h16M7 16l4-5 3 3 5-8M15 6h4v4', accelerometer: 'M12 3v18M3 12h18M12 3l-2 3M12 3l2 3M21 12l-3-2M21 12l-3 2M12 21l-2-3M12 21l2-3M3 12l3-2M3 12l3 2',
  gyro: 'M20 12a8 8 0 1 1-3-6.200M17 2v4h-4M12 8v4l3 2', barometer: 'M4 17a9 9 0 1 1 16 0M12 14l4-5M7 17h10', gps: 'M12 21c-4-5-6-8-6-11a6 6 0 0 1 12 0c0 3-2 6-6 11zM12 8v4M10 10h4',
  range: 'M8 3h8v5H8zM12 10v2M12 14v2M12 18v1M5 21h14', battery: 'M3 8h15v8H3zM18 10h3v4h-3M7 10v4M10 10v4M13 10v4',
  when: 'M4 5h16l-6 7v6l-4 2v-8z', timer: 'M12 6a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM12 9v4l3 2M10 3h4', router: 'M3 12h6M9 12l6-6h5M9 12l6 6h5M9 12h11', delay: 'M7 3h10M7 21h10M8 3c0 5 8 6 8 9s-8 4-8 9M16 3c0 5-8 6-8 9s8 4 8 9',
  repeat: 'M5 11a6 6 0 0 1 6-5h8M16 3l3 3-3 3M19 13a6 6 0 0 1-6 5H5M8 21l-3-3 3-3', once: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM10 9l2-1.500V16', limit: 'M4 6v12M20 6v12M8 12h8M8 12l3-3M8 12l3 3M16 12l-3-3M16 12l-3 3', if: 'M12 3l9 9-9 9-9-9zM12 8v5M12 16v.5',
  set: 'M4 8l6 8M10 8l-6 8M14 10h6M14 14h6', count: 'M5 5v14M9 5v14M13 5v14M17 5v14M3 17L20 7', aggregate: 'M18 5H6l6 7-6 7h12', recorder: 'M5 3h11l3 3v15H5zM8 3v5h7V3M8 21v-7h8v7', centre: 'M3 5h18v12H11l-5 4v-4H3zM7 9h10M7 13h6',
  tools: 'M14 4a5 5 0 0 0-4 7l-7 7 3 3 7-7a5 5 0 0 0 7-6l-3 3-3-1-1-3 3-3c-.6-.1-1.300-.1-2 0z', math: 'M4 7h7M7.500 3.500v7M14 7h6M4.500 14.500l5 5M9.500 14.500l-5 5M14 15h6M14 19h6',
  payload: 'M12 3l8 4.500v9L12 21l-8-4.500v-9zM4 7.500l8 4.500 8-4.500M12 12v9', camera: 'M3 7h4l2-2h6l2 2h4v12H3zM12 9.500a3.500 3.500 0 1 0 0 7 3.500 3.500 0 0 0 0-7z',
  pause: 'M8 5v14M16 5v14', back: 'M18 5l-9 7 9 7zM6 5v14', next: 'M6 5l9 7-9 7zM18 5v14',
  filter: 'M4 5h16l-6 7v6l-4 2v-8z', plus: 'M12 5v14M5 12h14', play: 'M7 4l13 8-13 8z',
}
export function Icon({ name, size = 24 }: { name: string; size?: number }) {
  return <svg className="sign" viewBox="0 0 24 24" width={size} height={size} aria-hidden="true"><path d={PATHS[name] ?? PATHS.payload} /></svg>
}
/** Sign of a step: tools have their own, the others that of their module */
export const signOf = (type: string, module?: { id: string; group: string }) => (PATHS[type] ? type : module?.id === 'cam' ? 'camera' : module && PATHS[module.id] ? module.id : 'payload')
