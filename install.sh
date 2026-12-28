#!/bin/sh
# SPDX-License-Identifier: GPL-3.0-or-later
# Installs HopLab for the current user on Linux or macOS, without sudo:
#   curl -fsSL https://raw.githubusercontent.com/JonathanHuettmann/hoplab/main/install.sh | sh
# Run it again to update. HOPLAB_VERSION=0.2.0 picks a version. To remove HopLab, delete the two paths it prints.
set -eu
install() {
  repo=https://github.com/JonathanHuettmann/hoplab
  home=${HOPLAB_HOME:-$HOME/.local/share/hoplab}
  bin=${HOPLAB_BIN:-$HOME/.local/bin}

  fail() { echo "HopLab: $*" >&2; exit 1; }
  command -v curl >/dev/null || fail "curl is missing"
  case $(uname -s) in Linux) os=linux ;; Darwin) os=darwin ;; *) fail "this script is for Linux and macOS, see $repo#install" ;; esac
  case $(uname -m) in x86_64 | amd64) arch=amd64 ;; arm64 | aarch64) arch=arm64 ;; *) fail "no download for $(uname -m), build it from source: $repo" ;; esac

  version=${HOPLAB_VERSION:-}
  if [ -z "$version" ]; then
    # .../releases/latest leads to .../releases/tag/v1.2.3
    version=$(curl -fsSLI -o /dev/null -w '%{url_effective}' "$repo/releases/latest") || fail "no release found at $repo"
    version=${version##*/v}
    # GitHub leaves previews out of "latest": then take the newest preview
    case $version in [0-9]*.[0-9]*) ;; *)
      version=$(curl -fsSL "https://api.github.com/repos/${repo#https://github.com/}/releases?per_page=1" | sed -n 's/.*"tag_name": *"v\([^"]*\)".*/\1/p') || version= ;;
    esac
    # GitHub answers only 60 of these questions per hour and internet connection, a whole campus may share one. The feed has no
    # such limit, but also lists versions that are still being built: take the newest one that can be downloaded
    [ -n "$version" ] || for v in $(curl -fsSL "$repo/releases.atom" | sed -n 's|.*/releases/tag/v\([0-9][^"]*\)".*|\1|p'); do
      if curl -fsSL -o /dev/null "$repo/releases/download/v$v/checksums.txt" 2>/dev/null; then version=$v; break; fi
    done
  fi
  case $version in [0-9]*.[0-9]*) ;; *) fail "no release found at $repo" ;; esac
  from=${HOPLAB_DOWNLOAD:-$repo/releases/download/v$version}
  file=hoplab_${version}_${os}_$arch.tar.gz

  tmp=$(mktemp -d)
  trap 'rm -rf "$tmp"' EXIT INT TERM
  echo "HopLab $version for $os/$arch"
  curl -fsSL "$from/$file" -o "$tmp/$file" || fail "download failed: $from/$file"
  curl -fsSL "$from/checksums.txt" -o "$tmp/checksums.txt" || fail "download failed: $from/checksums.txt"
  want=$(awk -v f="$file" '$2 == f { print $1 }' "$tmp/checksums.txt")
  if command -v sha256sum >/dev/null; then have=$(sha256sum "$tmp/$file"); else have=$(shasum -a 256 "$tmp/$file"); fi
  [ -n "$want" ] && [ "$want" = "${have%% *}" ] || fail "the download is damaged (wrong checksum), nothing was changed"

  mkdir "$tmp/new"
  tar -xzf "$tmp/$file" -C "$tmp/new"
  "$tmp/new/hoplab" -version >/dev/null || fail "the program does not run on this computer, nothing was changed"
  # Only a folder this script made is replaced
  [ ! -e "$home" ] || [ -f "$home/hoplab" ] || fail "$home exists and is not HopLab, set HOPLAB_HOME to another folder"
  [ ! -e "$bin/hoplab" ] || [ -L "$bin/hoplab" ] || fail "$bin/hoplab exists and is not from this script"
  mkdir -p "$(dirname "$home")" "$bin"
  rm -rf "$home"
  mv "$tmp/new" "$home"
  ln -sf "$home/hoplab" "$bin/hoplab"

  echo "Installed: $home"
  echo "           $bin/hoplab"
  case :$PATH: in *":$bin:"*) echo "Start it with: hoplab" ;; *) echo "Start it with: $bin/hoplab   ($bin is not in your PATH)" ;; esac
}

install  # last line: a download that breaks off does nothing
