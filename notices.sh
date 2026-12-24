#!/usr/bin/env bash
# SPDX-License-Identifier: GPL-3.0-or-later
# Writes THIRD-PARTY.txt: the licences of everything that ends up inside the hoplab program.
# Run it after changing go.mod or web/package.json. Needs web/node_modules (npm ci).
set -euo pipefail
export LC_ALL=C
cd "$(dirname "$0")"
entry() { # name, address, folder
  local f found=
  printf '\n==============================================================================\n%s  %s\n==============================================================================\n' "$1" "$2"
  for f in "$3"/*; do
    case "$(basename "$f" | tr a-z A-Z)" in LICENSE*|LICENCE*|COPYING*|NOTICE*) [ -f "$f" ] && { tr -d '\r' < "$f"; echo; found=1; } ;; esac
  done
  [ -n "$found" ] || { echo "no licence file: $1" >&2; exit 1; }
}
{
  echo "The hoplab program is GPL-3.0-or-later (see LICENSE) and contains the work of others listed here."
  echo "The program of the sensor board has its own list: firmware/THIRD-PARTY.txt. notices.sh writes this file."
  entry "Go standard library and runtime" https://go.dev "$(go env GOROOT)"
  for t in linux/amd64 darwin/arm64 windows/amd64; do
    GOOS=${t%/*} GOARCH=${t#*/} go list -deps -f '{{with .Module}}{{if not .Main}}{{.Path}}	{{.Version}}	{{.Dir}}{{end}}{{end}}' .
  done | grep . | sort -u | while IFS=$'\t' read -r name version dir; do entry "$name $version" "https://$name" "$dir"; done
  (cd web && node -e '
    const l = require("./package-lock.json").packages
    for (const k of Object.keys(l).sort()) if (k && !l[k].dev && !l[k].optional && !k.includes("@types/")) console.log([k.replace(/^.*node_modules\//, ""), l[k].version, l[k].license, "web/" + k].join("\t"))') |
  while IFS=$'\t' read -r name version licence dir; do
    if ls "$dir" | grep -qiE '^(licen[sc]e|copying)'; then entry "$name $version" "https://www.npmjs.com/package/$name" "$dir"
    else printf '\n==============================================================================\n%s\n==============================================================================\n%s\n' "$name $version  https://www.npmjs.com/package/$name" "$licence. The package contains no licence file, see its address."; echo "no licence file: $name ($licence)" >&2; fi
  done
} > THIRD-PARTY.txt
