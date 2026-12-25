# Project website

Static pages in English (`/`) and German (`/de/`), no cookies, no scripts, nothing loaded from other providers. **Not published yet.**

```bash
node site/build.mjs                          # writes site/dist
SITE_URL=https://example.org node site/build.mjs   # with another public address
```

- `build.mjs`: texts of both languages and the page. `style.css`: the look.
- `flight.json`: height of one simulated flight, exported from HopLab with "Flight data (CSV)".
- `static/`: font (Archivo, OFL), logo, a computer rendering of the rocket and screenshots.
- `static/share-*.png`: previews for social media. After changing the headline, run `node site/build.mjs --share`, open `share-en.html` and `share-de.html` at 1200 x 630 and save the pictures.
- `Dockerfile` and `Caddyfile`: for hosting, for example on Railway with `site` as the root directory. Set `SITE_URL` there.

Numbers on the page have to match the simulation (`hoplab sim`) and the state of the project.
