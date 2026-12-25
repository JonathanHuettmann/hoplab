# Project website

One static page in English, no cookies, no analytics, nothing loaded from other providers.

```bash
node site/build.mjs                                # writes site/dist
SITE_URL=https://example.org node site/build.mjs   # with another public address
```

- `build.mjs`: texts and structure. `style.css`: the look. `site.js`: pause button and the film with sound.
- `flight.json`: height of one simulated flight, exported from HopLab with "Flight data (CSV)".
- `static/`: font (Archivo, OFL), logo, screenshots, and **computer renderings** of the rocket made with generative AI from our design (pictures: Nano Banana, video: Seedance, both through Higgsfield). They show how the rocket should look, not a real one, and the page has to keep saying so.
- `static/share.jpg`: preview for social media. After changing the headline, run `node site/build.mjs --share`, open `share.html` at 1200 x 630 and save the picture.
- `Dockerfile` and `Caddyfile`: for hosting, for example on Railway with `site` as the root directory. Set `SITE_URL` there.

Numbers on the page have to match the simulation (`hoplab sim`) and the state of the project.
