# Earth Dispatch · v1.6.0

[Open the public map](https://lider-q.github.io/earth-dispatch/) · [Download the offline release](https://github.com/Lider-Q/earth-dispatch/releases/tag/v1.6.0)

[简体中文](README.zh-CN.md) · [Data and credits](docs/DATA.md) · [Deployment](docs/DEPLOY.md) · [Verification](docs/VERIFICATION.md)

Spin the globe, follow an event back to its source, and see how precisely its location is known. Earth Dispatch is a static site with an optional Python collector. You don't need an account, a map token or a translation service. **It is not an emergency alert system.**

## Open the map

Unzip the archive and double-click **Preview.html** for a completely offline start. Everything needed for the demo and archive is inside that file. To prepare the street map immediately, double-click **Open-Online.html** beside it in the release archive. Neither shortcut requires Python or a local server. Source links still need internet access.

- **Demo** has 12 fictional events. Eleven are visible in the initial 24-hour window. Choose *All dates* for the older story.
- **Archive** has 14 saved observations and events from USGS and NASA EONET. It does not update.
- **Latest snapshot** is available on the served site only. It reads your own collector's output. If that file is missing, the site says so instead of quietly showing fictional data.

Drag the globe, hover over it and scroll to zoom without clicking, or focus it and use the arrow keys. The first scroll pauses auto-rotation. The point under the pointer stays in place when possible; at the rim or poles, the closest feasible view is used. On a touch screen, drag or pinch. Select a story to rotate to its location. Pick a pin to find the corresponding story or open a cluster. **Details** shows time, location precision and sources. Export all filtered results as CSV or GeoJSON, or link to a specific event on a shared deployment.

**GeoJSON** keeps the current order, data mode and first valid source link. Only precise locations get Point geometry in longitude, latitude order. Other events retain their properties with null geometry, so a GIS may show them only in the attribute table.

The globe first shows a NASA-based view while its controls are wired, then restores the full offline 5400 × 2700 texture once the browser can upload it. It uses hardware WebGL2 when available. No lower-resolution setting is saved. The Canvas fallback lowers its sampling cost during motion and sharpens when the globe stops.

Use **+** to zoom in. With WebGL2, the offline NASA globe uses 21600 × 10800 imagery from 5.2× and normally stops at 11×. Without WebGL2 the Canvas mode supports 3.2×. The approximately 21 MB **Preview.html** is self-contained and makes no network requests by default.

Open the gear and choose **Explore Wuxi offline · 110×**. This shows Wuxi and Lake Taihu in 2016–17 Sentinel-2 imagery, with approximately 88 × 106 m output sampling. Offline detail covers 119.5–121.4°E and 30.7–32.4°N, not the whole planet.

For other regions, opt in to **Online satellite detail**. At 78× and higher, the app requests tiles in the paused view from EOX; the cap is 110×. EOX receives the map area and your IP; no cookies, news context, credentials or referrer are sent. This preference is per page visit. The free public service is best-effort and may have missing coverage. Requests are paced and capped at 75 per page. The NASA fallback remains when tiles fail. The satellite view is not street-level navigation or live imagery.

### A familiar 2D map

Keep zooming from 3D to automatically enter 2D at a regional scale. The point under your pointer or between your fingers stays in place, and the same gesture keeps working. The 2D view then uses the same bundled NASA detail where available. Click **3D globe** to stay in 3D for that close-up; zoom farther out or reset to arm the automatic transition again. The 110× satellite shortcuts stay in 3D. If you entered 2D by zooming, zoom out of the same 100 km scale band to return to the globe. Reverse direction to re-enter at that same scale. Offline automatic conversion uses its original regional scale. Choosing **2D map** explicitly keeps it flat.

Choose **2D map** to make the map the main workspace. Use **Find a city** to jump to one of 1,989 bundled Natural Earth cities without a connection. For cities with the same name, add the region or country shown beneath a result, as in `Suzhou, Anhui` or `San Jose, Costa Rica`. It does not search streets, addresses or businesses. The **Dispatches** button opens the event list when you need it; selecting a news pin opens the same list. Panning can coast briefly after release unless system reduced-motion is on. Scroll, double-click, double-tap or pinch to zoom, using the pointer or gesture as the zoom anchor. The map uses Web Mercator, wraps east–west and has a local metric scale. The event list, map pins and selected story are shared with the globe. Returning to 3D keeps the location, with zoom limited to available 3D imagery. Mercator does not cover the polar caps beyond about 85°.

The 3D globe and wide 2D view use NASA imagery. When you keep zooming, the same ground-scale bar carries across the two projections. At the **100 km** scale, the visible area switches to actual OpenFreeMap roads and names, with a satellite-backed preview just before the change. A regular web page prepares the service descriptor as it opens (no map coordinates yet); it fetches road tiles only when those tiles are needed for the visible preview or street view. **Online streets** can be turned off in either view; the preference is saved in this browser where supported. The downloaded **Preview.html** starts offline in a fresh tab. **Open-Online.html** starts the local copy with streets on. In a local tab, switching the layer off stays off across a reload, without changing the other shortcut. Already browsed tiles can be reused from memory. No offscreen scans, timed refreshes, or street tile exports. OpenFreeMap receives your IP and, for tile requests, the visible area; no account, API key, news text, cookies or referrer is sent. If the service is unavailable, NASA imagery remains usable. Labels use the selected language where available. [Provider and data credits](docs/DATA.md).

### Portable offline region packs

Open the gear → **Offline region packs**. **Open Taihu example** loads an included 2025-09-16 Copernicus Sentinel-2 crop at 110×, with source and coverage shown on the map. Reopen the gear and select **Save region pack** to keep the small application file. After restarting the page offline, manually choose that file with **Import a region pack**; nothing is saved silently.

You can create a pack from your own or authorized WGS84 equirectangular, north-up JPEG. Enter the image's actual west, south, east and north boundaries (not just an approximate location), capture date, attribution and license, then check permission. Each side must be 256–2048 px; max image size 3 MB and max region 3° per axis, without crossing the antimeridian. Pack validation checks shape, byte limits, image dimensions, and a checksum over imagery **and** metadata. The checksum detects modification, not the validity of a license or the geographic registration. No local image is uploaded or converted from Web Mercator automatically. The app never exports remote EOX tiles or offers bulk download from its service.

In online mode select **Zoom here to 110×** to inspect the current place. The partial-coverage indicator counts loaded tiles; black or missing source imagery, water and polar gaps still fall back to the NASA layer. Online resolution remains about 153 m/px at the equator. Sample packs have higher resolution only within their small recorded boundary.

## Personalize the view

Open **Globe appearance** using the gear next to the camera controls. Set automatic rotation to Off, 0.4×, 1×, 2× or 4×. The original 1× sweep is the default. This changes only automatic rotation, not how fast the globe follows a drag or flies to a story. The pause/play button still works independently; playing while the saved speed is Off restores 1×. System reduced-motion settings take precedence.

Choose one of eight palettes, or customize both the accent and background. Colors are adjusted for legibility. They change the controls, sky and event panel, not the NASA land imagery or the event category colors. Your settings are stored locally where allowed. **Restore defaults** returns to Midnight blue and 1×. It does not reset the selected language, event or filters.

## Languages

The first visit opens in English, regardless of the browser language. Choose **English** in the top bar to switch to 简体中文, 繁體中文, Español, Français, Deutsch, Português, العربية, 日本語, 한국어 or हिन्दी. Arabic uses a right-to-left layout; the globe is never mirrored. The interface, controls, generated labels and all 12 fictional stories are available offline in every language.

The selector keeps your current view, including search terms, filters, sort order and selected event. Preferences are saved locally when the browser allows it. Some browsers restrict storage for local files or private browsing. Search matches the localized demo titles and place names across languages. Publisher headlines, author names, custom feed labels and source URLs stay in the original language. No remote translation or font services are used. Timestamps follow your browser's time zone; date-only observations use UTC.

## Run your own feed

On Windows, run **Start-Earth.cmd** or open a terminal here with Python 3.10+:

```sh
python -m tooling.serve
```

Open the printed address. The default server does not collect external data. The public GitHub Pages site exposes Demo and Archive only; it does not run a collector. To fetch a snapshot first:

```sh
python -m tooling.collect --strict
python -m tooling.serve
```

Choose *Latest snapshot*. To run periodic collection locally, pass `--live` to `tooling.serve`. Static hosting with GitHub Pages and an optional workflow is described in [DEPLOY.md](docs/DEPLOY.md). The browser rechecks the site snapshot once a minute in this mode, not the upstream feeds. An unsuccessful refresh retains previous results within the retention window. Refresh timing is not guaranteed.

Use JSON booleans (`true` or `false`) for `enabled`. Omitting it enables the source.
The collector checks all source settings before requesting any feed. Keep
`--config`, `--state` and `--output` on distinct paths. Only the output snapshot
belongs in the public site.

The enabled adapters in `sources.json` cover the USGS earthquake catalog and a limited set of NASA EONET observations (fires, severe storms and volcanoes). Global Voices and a custom RSS/Atom example are disabled until you verify access and usage rights. Only explicit coordinates and observation points appear on the globe. EONET points may be approximate and an observation date is not an event start time. Country-level reports, tracks, areas and unconfirmed locations stay in the list. Official IDs and matching article links are deduplicated; manual cross-source merges retain the original reports.

## Develop

```sh
python -m unittest discover -s tests -v
node --test tests/core.test.mjs tests/app.integration.mjs
python -m tooling.real_sample
python -m tooling.offline
```

The tests use offline fixtures. Rebuild Preview.html after edits. The optional local browser suite needs Playwright and Chromium: `node tooling/browser-check.cjs`. Set `PW_BROWSER_PATH` if necessary. Screenshots and exports go to `.release/`. Keep generated feeds and personal files out of Git.

- `site/`: static app, language catalogs and labeled fixtures. Edit `interface-text.mjs`, `detail-text.mjs` and `demo-text.mjs` together. The locale order is defined in `i18n.mjs`.
- `tooling/`: adapters, collector, local server, packaging and browser checks.
- `tests/`: synthetic cases, archived source inputs and regression tests.
- `docs/`: source handling, deployment and verification notes in Chinese. [Changelog](CHANGELOG.md).

Original code is [MIT licensed](LICENSE). The [NASA Blue Marble](https://science.nasa.gov/earth/earth-observatory/blue-marble-next-generation/base-topography/) imagery is not MIT code. See [data credits](docs/DATA.md) for attribution and modifications. USGS, NASA EONET and any additional feeds retain their respective rights and terms. No news article bodies or press photographs are bundled. This release includes a static public demo and a separately downloadable, standalone offline preview.


Release maintainers: see [Releasing Earth Dispatch](docs/RELEASING.md).
