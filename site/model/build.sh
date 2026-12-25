#!/bin/sh
# SPDX-License-Identifier: GPL-3.0-or-later
# Makes static/model.js and static/model.bin, the 3D rocket on the website. Needs npm ci in web first. Run after changes to the printed parts.
set -eu
cd "$(dirname "$0")/../../web"
node ../site/model/parts.mjs
cat > node_modules/.model.config.mjs <<'C'
export default { input: '../site/model/model.ts', resolve: { modules: [process.cwd() + '/node_modules'] }, output: { file: '../site/static/model.js', format: 'es', minify: true, banner: '/*! HopLab, GPL-3.0-or-later. Contains three.js, Copyright 2010-2026 three.js authors, MIT licence: https://github.com/mrdoob/three.js/blob/dev/LICENSE */' } }
C
npx rolldown -c node_modules/.model.config.mjs
rm node_modules/.model.config.mjs
