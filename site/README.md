# Project website

One static page in English, no cookies, no analytics, nothing loaded from other providers.

```bash
node site/build.mjs                                # writes site/dist
SITE_URL=https://example.org node site/build.mjs   # with another public address
```

- `build.mjs`: texts and structure. `style.css`: the look. `site.js`: copy buttons, films and the start of the 3D view. `icons.svg`: the icons (Lucide, ISC; GitHub mark: Simple Icons, CC0).
- `install-prompt.txt`: the prompt people give to their agent.
- `model/`: the rocket that comes apart. `model/build.sh` takes the printed parts straight from `web/src/make/cad.ts` and writes `static/model.bin` and `static/model.js`; run it after changing a part (needs `npm ci` in `web`). Bought parts are simplified shapes. Without WebGL the picture `parts-*.webp` stays.
- `static/demo-*.mp4`: recordings of HopLab 0.1.0 with waiting times cut out. Flight and sensor values in them are simulated, and the page has to keep saying so.
- `static/demo-print*`, `demo-guide*`, `demo-plan*`: the same, from the version after 0.3.1. `static/building-guide.pdf` and `static/wiring-plan.svg` come from the ZIP file of the standard rocket. Renew them after changing parts, steps or wiring.
- `static/third-party.txt`: licences of icons, font and three.js.
- `static/`: font (Archivo, OFL), logo, screenshots, and **computer renderings** of the rocket made with generative AI from our design (pictures: Nano Banana, video: Seedance, both through Higgsfield). They show how the rocket should look, not a real one, and the page has to keep saying so.
- `static/hop-*.mp4`: the film at the top, 15 seconds (1.25 times the generated speed), plays once and stops at the lamp. A generated rendering, not a simulated flight. The words on the page follow it: `data-at` in `build.mjs` is the second at which they appear. At the end `hop-poster.webp` (upright phones: `hop-poster-tall.webp`), the first picture of the film, fades in again.
- `demo/`: the test drive, all of HopLab as WebAssembly. Not in the repository: `node demo/build.mjs` in the main folder writes it (needs Go and `npm ci` in `web`). Build it before `build.mjs`, and upload with `railway up --no-gitignore`, otherwise it is missing. `static/testdrive-*.webp` is a picture of it.
- `static/share.jpg`: preview for social media. After changing the headline, run `node site/build.mjs --share`, open `share.html` at 1200 x 630 and save the picture.
- `Dockerfile` and `Caddyfile`: for hosting, for example on Railway with `site` as the root directory. Set `SITE_URL` there.

Numbers on the page have to match the simulation (`hoplab sim`) and the state of the project.
