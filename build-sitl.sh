#!/usr/bin/env bash
# SPDX-License-Identifier: GPL-3.0-or-later
# Builds the ArduPilot simulator for this computer (macOS or Linux) and puts it next to this script.
# Needs git, Python 3 and a C++ compiler (macOS: xcode-select --install). Installs nothing outside ./.sitl
set -euo pipefail
cd "$(dirname "$0")"
here=$PWD
mkdir -p .sitl && cd .sitl
python3 -m venv venv && . venv/bin/activate
pip -q install --upgrade pip setuptools wheel
pip -q install "empy==3.3.4" pexpect future lxml packaging
[ -d ardupilot ] || git clone -q --depth 1 --branch Copter-4.7.3 https://github.com/ArduPilot/ardupilot.git
cd ardupilot
git submodule update -q --init --recursive --depth 1
if [ "$(uname)" = Darwin ]; then
  export MACOSX_DEPLOYMENT_TARGET=12.0
  # Apple's current linker has no classic mode and rejects a packed struct unless fixup chains are off
  sed -i '' 's/-Wl,-dead_strip,-ld_classic/-Wl,-dead_strip,-no_fixup_chains/' Tools/ardupilotwaf/boards.py
fi
./waf configure --board sitl
./waf copter
cp build/sitl/bin/arducopter "$here/arducopter"
echo "Done: $here/arducopter"
