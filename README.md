# Motorcycle parking in Norwich

A full-screen map of motorcycle parking in Norwich, UK: https://aioue.net/motorcycle-parking-norwich/

Tap a spot to see its details, how to get there, and how to fix it. The box under the title lists the spots in the part of the map you are looking at, with their spaces and cost.

## Where the data comes from

The data comes from [OpenStreetMap](https://www.openstreetmap.org), a free map that anyone can edit. Every spot on this map is a place that someone has tagged `amenity=motorcycle_parking` in OpenStreetMap.

The page shows a copy of the OpenStreetMap data that is stored in this repository (`data/parking.geojson`). The line under the title gives the date of the data.

A GitHub job refreshes the copy every hour. It asks a service called Overpass for the current data. There are several public Overpass servers, and the job tries them one after another. If all of them are down, it uses the daily OpenStreetMap download from [Geofabrik](https://download.geofabrik.de/) instead.

The page does not ask Overpass itself, because the people who run the public Overpass servers ask websites not to send a query on every page view.

Map data is © OpenStreetMap contributors, available under the [Open Database Licence (ODbL)](https://www.openstreetmap.org/copyright).

## Fix a mistake or add a missing spot

1. Make a free account at [openstreetmap.org](https://www.openstreetmap.org/user/new).
2. To fix a spot, tap it on the map, then tap "Edit". To add a spot, tap "OpenStreetMap" in the title box. The editor opens where the map was looking.
3. The editor is called iD. To add a spot, choose "Point" or "Area", then search for the "Motorcycle Parking" preset.
4. Fill in what you know. Useful details and their tag names:
   - Number of spaces: `capacity`
   - Under a roof: `covered=yes` or `covered=no`
   - Cost: `fee=yes` or `fee=no`
   - Anything else a rider should know: `note`
   - Name of the car park or street, if it has one: `name`
5. Press "Save". Write a short comment, for example "Added motorcycle parking outside the library".

The StreetComplete app for Android is an easy way to add details such as capacity while you are out. It is a real OpenStreetMap app and it asks simple questions about places near you.

Your change usually appears on this map within about an hour. If every Overpass server is down, it can take up to a day.

Only map what you have seen yourself, or what comes from a source you are allowed to use. Do not copy from Google Maps or other maps that have their own licence.

## Make a map for your own city

You only need to edit one file.

1. Fork this repository on GitHub.
2. Edit `config.js`. Change the title, the place name and the relation id. To find the relation id, search for your city on openstreetmap.org, click the boundary result, and read the number in the address bar after `/relation/`. For Norwich it is 172506. Also set the fallback map centre. The `info` box under the list holds Norwich's local parking rules: rewrite it for your city, or set it to `null` to hide it. In `index.html`, change the `<title>` and the description line to match. Also check two lists in `config.js`. `overpassEndpoints` is the list of Overpass servers: remove the Britain-only one (`overpass.atownsend.org.uk`) if your place is outside Britain and Ireland, and the Europe-only one (`ovp.dresel.systems`) if it is outside Europe. `extract.url` is the Geofabrik download used when every Overpass server is down: pick the file that contains your place (the comment in `config.js` says how), or set `extract: null` to skip it.
3. In your fork, open Settings, then Pages. Under "Build and deployment" choose "Deploy from a branch", branch `main`, folder `/ (root)`.
4. Open the Actions tab and enable workflows. Run "refresh data" once with "Run workflow". The saved copy in `data/parking.geojson` is for Norwich at first. The script sees that your relation id is different and replaces it with data for your city, even if your city has none yet. After that, the script will not replace a non-empty saved copy with an empty answer for the same place.

Step 4 is required. The page no longer asks for live data, so until the workflow has run, your fork shows the Norwich copy of the data. After the first run, the job keeps your copy fresh every hour.

To map something else, change `tagFilter` in `config.js`. For example, `["amenity"="bicycle_parking"]` shows bicycle parking.

If you do not want to fork anything, open this link and change `Norwich` at the end to your city. Use `+` for spaces, for example `Milton+Keynes`.

https://overpass-turbo.eu/?R&w=amenity=motorcycle_parking+in+Norwich

The map shows the results straight away. Click "Run" to load them again after you move the map.

## How it works

- `index.html`, `style.css`: the page.
- `app.js`: loads `data/parking.geojson` and draws the map, markers, popups, the title box, the list of places in view and the location button.
- `config.js`: the settings. The only file a forker needs to change.
- `overpass.js`: used only by the script. Builds the Overpass query, tries the servers from `config.js` one at a time, ignores answers that are not JSON, and converts the result to GeoJSON.
- `scripts/fetch-data.mjs`: saves the data to `data/parking.geojson`. Needs Node 20 or newer and no packages. It refuses to replace a non-empty saved copy with zero results for the same place. It rewrites the file when the spots change, and at least once a week.
- `scripts/from-extract.mjs`: the fallback when every Overpass server is down. Downloads the Geofabrik file and reads it with `osmium-tool`, which the workflow installs only when needed. It gives the same data in the same shape as `overpass.js`.
- `tests/from-extract.test.mjs`: checks the pure parts of `from-extract.mjs`. Run it with `node tests/from-extract.test.mjs`. It needs no packages and no osmium.
- `data/parking.geojson`: the saved copy that the page shows.
- `vendor/leaflet/`: Leaflet 1.9.4, the map library, kept here so the page does not depend on a third-party host.
- `.github/workflows/refresh-data.yml`: updates the saved copy every hour. You can also start it by hand and choose the source (`auto` or `extract`).

To run it on your own computer, start any static web server in this folder and open it in a browser. For example:

```
python3 -m http.server
```

Then open http://localhost:8000. Opening `index.html` directly from disk does not work, because browsers do not allow ES modules from `file://` addresses.

## Licence

The code is under the [MIT licence](LICENSE). Leaflet has its own licence in `vendor/leaflet/LICENSE`. `assets/osm-favicon-32.png` is the OpenStreetMap logo, a trademark of the OpenStreetMap Foundation, used only to link to OpenStreetMap. The map data is not MIT. It is © OpenStreetMap contributors and available under the ODbL.
