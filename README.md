# Motorcycle parking in Norwich

A full-screen map of motorcycle parking in Norwich, UK: https://aioue.net/motorcycle-parking-norwich/

Tap a spot to see its details, how to get there, and how to fix it. The box under the title lists the spots in the part of the map you are looking at, with their spaces and cost.

## Where the data comes from

The data comes from [OpenStreetMap](https://www.openstreetmap.org), a free map that anyone can edit. Every spot on this map is a place that someone has tagged `amenity=motorcycle_parking` in OpenStreetMap.

When the page opens, it asks OpenStreetMap for the current data through a service called Overpass. This repository also keeps a saved copy of the data. The saved copy is updated once a day. The page shows the saved copy first, and uses it if Overpass is down. The line under the title says which one you are looking at.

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

Your change usually appears on this map within a few minutes, because the page asks for live data.

Only map what you have seen yourself, or what comes from a source you are allowed to use. Do not copy from Google Maps or other maps that have their own licence.

## Make a map for your own city

You only need to edit one file.

1. Fork this repository on GitHub.
2. Edit `config.js`. Change the title, the place name and the relation id. To find the relation id, search for your city on openstreetmap.org, click the boundary result, and read the number in the address bar after `/relation/`. For Norwich it is 172506. Also set the fallback map centre. The `info` box under the list holds Norwich's local parking rules: rewrite it for your city, or set it to `null` to hide it. In `index.html`, change the `<title>` and the description line to match.
3. In your fork, open Settings, then Pages. Under "Build and deployment" choose "Deploy from a branch", branch `main`, folder `/ (root)`.
4. Open the Actions tab and enable workflows. Run "refresh data" once with "Run workflow". The saved copy in `data/parking.geojson` is for Norwich at first. The script sees that your relation id is different and replaces it with data for your city, even if your city has none yet. After that, the script will not replace a non-empty saved copy with an empty answer for the same place.

The page works before step 4, because it asks for live data when it opens. Step 4 only refreshes the saved copy that is used when Overpass is down.

To map something else, change `tagFilter` in `config.js`. For example, `["amenity"="bicycle_parking"]` shows bicycle parking.

If you do not want to fork anything, open this link and change `Norwich` at the end to your city. Use `+` for spaces, for example `Milton+Keynes`.

https://overpass-turbo.eu/?R&w=amenity=motorcycle_parking+in+Norwich

The map shows the results straight away. Click "Run" to load them again after you move the map.

## How it works

- `index.html`, `style.css`: the page.
- `app.js`: draws the map, markers, popups, the title box, the list of places in view and the location button.
- `config.js`: the settings. The only file a forker needs to change.
- `overpass.js`: builds the Overpass query, tries three servers in turn, ignores answers that are not JSON, and converts the result to GeoJSON.
- `scripts/fetch-data.mjs`: saves the data to `data/parking.geojson`. Needs Node 20 or newer and no packages. It refuses to replace a non-empty saved copy with zero results for the same place.
- `data/parking.geojson`: the saved copy.
- `vendor/leaflet/`: Leaflet 1.9.4, the map library, kept here so the page does not depend on a third-party host.
- `.github/workflows/refresh-data.yml`: updates the saved copy every day.

To run it on your own computer, start any static web server in this folder and open it in a browser. For example:

```
python3 -m http.server
```

Then open http://localhost:8000. Opening `index.html` directly from disk does not work, because browsers do not allow ES modules from `file://` addresses.

## Licence

The code is under the [MIT licence](LICENSE). Leaflet has its own licence in `vendor/leaflet/LICENSE`. `assets/osm-favicon-32.png` is the OpenStreetMap logo, a trademark of the OpenStreetMap Foundation, used only to link to OpenStreetMap. The map data is not MIT. It is © OpenStreetMap contributors and available under the ODbL.
