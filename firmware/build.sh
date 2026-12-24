#!/usr/bin/env bash
# SPDX-License-Identifier: GPL-3.0-or-later
# Builds the program files for both boards. Needs arduino-cli with the core and libraries of libraries.txt:
#   ./build.sh setup     installs them (about 2 GB)
#   ./build.sh           builds sensor-board-qtpy.uf2 and sensor-board-pico.uf2
set -euo pipefail
cd "$(dirname "$0")"
cli=(${ARDUINO_CLI:-arduino-cli})
core=$(sed -n 's/^core //p' libraries.txt)
if [ "${1:-}" = setup ]; then
  url=https://github.com/earlephilhower/arduino-pico/releases/download/global/package_rp2040_index.json
  "${cli[@]}" core update-index --additional-urls "$url"
  "${cli[@]}" core install "$core" --additional-urls "$url"
  grep -v '^core \|^#' libraries.txt | while read -r l; do "${cli[@]}" lib install --no-deps "$l"; done
  exit
fi
out=$(mktemp -d); trap 'rm -rf "$out"' EXIT
for b in qtpy:adafruit_qtpy pico:rpipico; do
  "${cli[@]}" compile -b "rp2040:rp2040:${b#*:}" --output-dir "$out/${b%:*}" sensor-board
  test -s "$out/${b%:*}/sensor-board.ino.uf2"
  cp "$out/${b%:*}/sensor-board.ino.uf2" "sensor-board-${b%:*}.uf2"
done
cat sensor-board/*.{ino,h,cpp} libraries.txt | sha256sum | cut -d' ' -f1 > source.sha256  # go test compares it
