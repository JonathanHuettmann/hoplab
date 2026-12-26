#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-or-later
"""Turns ArduPilot's description of its settings into the small file HopLab contains.

    curl -LO https://autotest.ardupilot.org/Parameters/versioned/Copter/stable-4.7.1/apm.pdef.xml
    python3 make.py apm.pdef.xml
"""
import gzip, json, pathlib, sys
import xml.etree.ElementTree as ET

out = {}
for p in ET.parse(sys.argv[1]).iter('param'):
    name = p.get('name').split(':')[-1]
    if p.get('name').split(':')[0] not in ('ArduCopter', name):  # only the ones of multicopters
        continue
    f = {x.get('name'): (x.text or '').strip() for x in p.findall('field')}
    o = {'n': p.get('humanName', ''), 'd': ' '.join(p.get('documentation', '').split())}
    if f.get('Units'):
        o['u'] = f['Units']
    try:
        low, high = f.get('Range', '').replace(',', ' ').split()
        o['r'] = [float(low), float(high)]
    except ValueError:
        pass
    if v := {x.get('code'): (x.text or '').strip() for x in p.iter('value')}:
        o['v'] = v
    if b := {x.get('code'): (x.text or '').strip() for x in p.iter('bit')}:
        o['b'] = b
    if f.get('RebootRequired', '').lower() == 'true':
        o['x'] = 1
    if f.get('ReadOnly', '').lower() == 'true':
        o['l'] = 1
    out[name] = o
data = json.dumps(dict(sorted(out.items())), separators=(',', ':'), ensure_ascii=False).encode()
file = pathlib.Path(__file__).with_name('params.json.gz')
file.write_bytes(gzip.compress(data, 9, mtime=0))
print(len(out), 'settings,', file.stat().st_size, 'bytes')
