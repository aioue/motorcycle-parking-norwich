# Motorcycle parking in Norwich

A full-screen map of motorcycle parking in Norwich, UK: https://aioue.net/motorcycle-parking-norwich/

Tap a spot to see its details, how to get there, and how to fix it. The box under the title lists the places in the part of the map you are looking at, with their spaces and cost, and a key to the two kinds of marker.

The map shows two kinds of place: motorcycle parking spots (round blue markers with the number of spaces, and a small motorcycle icon in the list), and car parks where OpenStreetMap says motorcycles may park (orange rounded squares with a P). Car parks are shared with cars, so the list says "shared" instead of a number of spaces.

## Where the data comes from

The data comes from [OpenStreetMap](https://www.openstreetmap.org), a free map that anyone can edit. Every motorcycle spot on this map is a place that someone has tagged `amenity=motorcycle_parking` in OpenStreetMap. Every car park on it is tagged `amenity=parking` and `motorcycle=yes`. Where motorcycles park free in a car park that cars pay for, it also has `charge:motorcycle=0 GBP`, and the map shows "Free" for it.

The page shows a copy of the OpenStreetMap data that is stored in this repository (`data/parking.geojson`). The line under the title gives the date of the data.

A GitHub job refreshes the copy. It runs once a day, and checks less often while nothing changes: every 2 days, then 4, then once a week. Any change takes it back to every day. It asks a service called Overpass for the current data. There are several public Overpass servers, and the job tries them one after another. If all of them are down, it uses the daily OpenStreetMap download from [Geofabrik](https://download.geofabrik.de/) instead.

The page does not ask Overpass itself, because the people who run the public Overpass servers ask websites not to send a query on every page view.

Map data is © OpenStreetMap contributors, available under the [Open Database Licence (ODbL)](https://www.openstreetmap.org/copyright).

## Fix a mistake or add a missing spot

1. Make a free account at [openstreetmap.org](https://www.openstreetmap.org/user/new).
2. To fix a spot, tap it on the map, then tap "Fix on OpenStreetMap". To add a spot, open [openstreetmap.org/edit](https://www.openstreetmap.org/edit) and move the map to where the spot is.
3. The editor is called iD. To add a spot, choose "Point" or "Area", then search for the "Motorcycle Parking" preset.
4. Fill in what you know. Useful details and their tag names:
   - Number of spaces: `capacity`
   - Under a roof: `covered=yes` or `covered=no`
   - Cost: `fee=yes` or `fee=no`
   - Anything else a rider should know: `note`
   - Name of the car park or street, if it has one: `name`
5. To add a car park where motorcycles may park, tag the car park itself (usually an area, `amenity=parking`) with `motorcycle=yes`. If motorcycles park free while cars pay, add `charge:motorcycle=0 GBP` and keep `fee=yes` for the cars. If motorcycles pay, use `charge:motorcycle=` with the price. Leave `capacity` as the number of car spaces: the map does not show it as motorcycle spaces. Do not add a separate motorcycle parking spot unless there are marked motorcycle bays.
6. Press "Save". Write a short comment, for example "Added motorcycle parking outside the library".

The StreetComplete app for Android is an easy way to add details such as capacity while you are out. It is a real OpenStreetMap app and it asks simple questions about places near you.

Your change appears on this map at the next check: within a day if the map changed recently, and within a week at most. If every Overpass server is down, it can take a day longer.

Only map what you have seen yourself, or what comes from a source you are allowed to use. Do not copy from Google Maps or other maps that have their own licence.

## Make a map for your own city

You only need to edit one file.

1. Click "Use this template", then "Create a new repository", and give it a name for your place. This gives you your own copy with the daily job already switched on. (You can fork instead if you want to pull later changes from this repository, but then step 4 also has to switch the job on.)
2. Edit `config.js`. Change the title, the place name and the relation id. To find the relation id, search for your city on openstreetmap.org, click the boundary result, and read the number in the address bar after `/relation/`. For Norwich it is 172506. Also set the fallback map centre. The `info` box under the list holds Norwich's local parking rules: rewrite it for your city, or set it to `null` to hide it. In `index.html`, change the `<title>` and the description line to match. Also check two lists in `config.js`. `overpassEndpoints` is the list of Overpass servers: remove the Britain-only one (`overpass.atownsend.org.uk`) if your place is outside Britain and Ireland, and the Europe-only one (`ovp.dresel.systems`) if it is outside Europe. `extract.url` is the Geofabrik download used when every Overpass server is down: pick the file that contains your place (the comment in `config.js` says how), or set `extract: null` to skip it. Leave `repoUrl` as `null`: the job fills in your repository, so the "About" link and the name the job gives the Overpass servers are yours, not this project's.
3. In your fork, open Settings, then Pages. Under "Build and deployment" choose "Deploy from a branch", branch `main`, folder `/ (root)`.
4. Open the Actions tab (in a fork, first click the button that enables workflows). Run "refresh data" once with "Run workflow". The saved copy in `data/parking.geojson` is for Norwich at first. The script sees that your relation id is different and replaces it with data for your city, even if your city has none yet. After that, the script will not replace a non-empty saved copy with an empty answer for the same place.

Step 4 is required. The page no longer asks for live data, so until the workflow has run, your copy shows the Norwich data and its "About" link opens this repository. After the first run, the job keeps your copy fresh: daily while it changes, at least weekly when it does not.

To map something else, change `tagFilter` in `config.js`. For example, `["amenity"="bicycle_parking"]` shows bicycle parking.

`carParkFilter` is a second, optional filter for places that are not made for the main thing but allow it (here: car parks that allow motorcycles). It has the same syntax as `tagFilter`, and its places get the orange "P" marker, a "shared" label in the Spaces column and a legend. An object that matches both filters counts as a `tagFilter` place. Set `carParkFilter: null` to show only `tagFilter` places (the legend and the list's motorcycle icon are then hidden). If you map something other than motorcycle parking, set it to `null` and change the wording in `index.html`. Changing either filter makes the next refresh replace the saved copy, even with an empty answer.

If you do not want to fork anything, open this link and change `Norwich` at the end to your city. Use `+` for spaces, for example `Milton+Keynes`.

https://overpass-turbo.eu/?R&w=amenity=motorcycle_parking+in+Norwich

That finds the motorcycle spots only. For the car parks too, paste this into the Query box on the page and click "Run" (the first line is the same place):

```
[out:json][timeout:25];
{{geocodeArea:Norwich}}->.searchArea;
(
  nwr["amenity"="motorcycle_parking"](area.searchArea);
  nwr["amenity"="parking"]["motorcycle"="yes"](area.searchArea);
);
out geom;
```

The map shows the results straight away. Click "Run" to load them again after you move the map.

## How it works

- `index.html`, `style.css`: the page.
- `app.js`: loads `data/parking.geojson` and draws the map, markers, popups, the title box, the list of places in view and the location button.
- `config.js`: the settings. The only file a forker needs to change.
- `overpass.js`: used only by the script. Builds the Overpass query (one block per filter, joined as a union), tries the servers from `config.js` one at a time, ignores answers that are not JSON, and converts the result to GeoJSON, giving each place a `kind` (`motorcycle_parking` or `car_park`).
- `scripts/fetch-data.mjs`: saves the data to `data/parking.geojson`. Needs Node 20 or newer and no packages. It refuses to replace a non-empty saved copy with zero results for the same place. It rewrites the file when the spots change, and at least once a week.
- `scripts/from-extract.mjs`: the fallback when every Overpass server is down. Downloads the Geofabrik file and reads it with `osmium-tool`, which the workflow installs only when needed. It gives the same data in the same shape as `overpass.js`, with every filter passed to osmium and a place kept if it matches any of them.
- `scripts/schedule.mjs`: decides which days the scheduled job fetches. `tests/schedule.test.mjs` checks it: `node tests/schedule.test.mjs`.
- `tests/from-extract.test.mjs`: checks the pure parts of `from-extract.mjs`. Run it with `node tests/from-extract.test.mjs`. It needs no packages and no osmium.
- `data/parking.geojson`: the saved copy that the page shows.
- `vendor/leaflet/`: Leaflet 1.9.4, the map library, kept here so the page does not depend on a third-party host.
- `.github/workflows/refresh-data.yml`: updates the saved copy once a day, backing off to once a week while nothing changes (`scripts/schedule.mjs`). You can also start it by hand and choose the source (`auto` or `extract`).

To run it on your own computer, start any static web server in this folder and open it in a browser. For example:

```
python3 -m http.server
```

Then open http://localhost:8000. Opening `index.html` directly from disk does not work, because browsers do not allow ES modules from `file://` addresses.

## Licence

The code is under the [MIT licence](LICENSE). Leaflet has its own licence in `vendor/leaflet/LICENSE`. The GitHub mark in the title box is from [Primer Octicons](https://primer.style/octicons/) (MIT), and the small motorcycle icon in the list is the "motorbike" icon from [Tabler Icons](https://tabler.io/icons) (MIT, Copyright (c) 2020-2026 Paweł Kuna). The map data is not MIT. It is © OpenStreetMap contributors and available under the ODbL.
