#!/usr/bin/env bash
# SPDX-License-Identifier: GPL-3.0-or-later
# Builds the ArduPilot simulator for this computer (macOS, Linux, or Windows with Cygwin) and puts it next to this script.
# Needs git, Python 3 and a C++ compiler (macOS: xcode-select --install, Cygwin: gcc-g++). Installs nothing outside ./.sitl
set -euo pipefail
cd "$(dirname "$0")"
here=$PWD
windows=; case "$(uname)" in CYGWIN*) windows=yes;; esac
mkdir -p .sitl && cd .sitl
if [ $windows ]; then   # Cygwin's Python cannot make a venv with pip
  python3 -m pip -q install --target "$PWD/python" "empy==3.3.4" pexpect dronecan
  export PYTHONPATH="$PWD/python"
else
  python3 -m venv venv
  . venv/bin/activate
  pip -q install --upgrade pip setuptools wheel
  pip -q install "empy==3.3.4" pexpect future lxml packaging
fi
[ -d ardupilot ] || git clone -q --depth 1 --branch Copter-4.7.3 https://github.com/ArduPilot/ardupilot.git
cd ardupilot
git submodule update -q --init --recursive --depth 1
if [ "$(uname)" = Darwin ]; then
  export MACOSX_DEPLOYMENT_TARGET=12.0
  # Apple's current linker has no classic mode and rejects a packed struct unless fixup chains are off
  sed -i '' 's/-Wl,-dead_strip,-ld_classic/-Wl,-dead_strip,-no_fixup_chains/' Tools/ardupilotwaf/boards.py
fi
if [ $windows ]; then
  python ./waf configure --board sitl --toolchain x86_64-pc-cygwin
  python ./waf copter -j8
  cp build/sitl/bin/arducopter "$here/arducopter.exe"
  strip "$here/arducopter.exe"
  # The program needs some libraries of Cygwin (LGPL) and GCC next to it
  cygcheck "$here/arducopter.exe" | grep -oE 'cyg[^\\/ ]+\.dll' | sort -u | while read -r dll; do cp -v "/usr/bin/$dll" "$here/"; done
  {
    echo "arducopter.exe is ArduPilot Copter 4.7.3, GPL-3.0-or-later (see LICENSE): https://github.com/ArduPilot/ardupilot/tree/Copter-4.7.3"
    echo "It is unchanged and built by build-sitl.sh. The libraries next to it come unchanged from Cygwin, https://cygwin.com:"
    echo "  cygwin1.dll                   LGPL-3.0-or-later with linking exception (LICENSES/LGPL-3.0.txt)"
    echo "  cygiconv-2.dll, cygintl-8.dll LGPL-2.1-or-later (LICENSES/LGPL-2.1.txt)"
    echo "  cyggcc_s, cygstdc++           GPL-3.0-or-later with GCC runtime library exception (LICENSE)"
    echo "Their source: the packages of the same name and version at https://cygwin.com/packages/, or run the Cygwin installer and tick Src."
    echo "You may replace each of them with your own version. Versions used here:"
    cygcheck -c cygwin libiconv2 libintl8 libgcc1 libstdc++6 | tail -n +3
  } > "$here/simulator-licences.txt"
  echo "Done: $here/arducopter.exe"
  exit
fi
./waf configure --board sitl
./waf copter
cp build/sitl/bin/arducopter "$here/arducopter"
echo "Done: $here/arducopter"
