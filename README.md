# Motorcycle parking in Norwich

A free map of where to park a motorcycle in Norwich, UK:
**[aioue.net/motorcycle-parking-norwich](https://aioue.net/motorcycle-parking-norwich/)**

[![The map: a list of parking places on the left, numbered blue markers for motorcycle bays and orange P markers for car parks](img/screenshot.jpg)](https://aioue.net/motorcycle-parking-norwich/)

- **Blue circles** are motorcycle bays. The number is how many spaces there are.
- **Orange P squares** are car parks where motorcycles may park.
- Tap a place to see its details and get directions.

There are no ads and no sign-up. You can [copy it for your own town](#make-a-map-for-your-town).

## Where the data comes from

Everything on the map comes from [OpenStreetMap](https://www.openstreetmap.org), a free map that anyone can edit.

The map checks for changes once a day. If nothing changes, it checks less often, down to once a week.

## Fix a mistake or add a missing spot

1. Make a free account at [openstreetmap.org](https://www.openstreetmap.org/user/new).
2. **To fix a spot:** tap it on the map, then tap "Fix on OpenStreetMap".
   **To add a spot:** open [openstreetmap.org/edit](https://www.openstreetmap.org/edit) and find the place. Choose "Point", then search for "Motorcycle Parking".
3. Fill in what you know: the number of spaces, whether it has a roof, and whether it costs money.
4. Press "Save" and write a short note, such as "Added motorcycle parking outside the library".

**For a car park where motorcycles may park:** add `motorcycle=yes` to the car park itself. If motorcycles park free there, also add `charge:motorcycle=0 GBP`.

The [StreetComplete](https://streetcomplete.app/) app for Android is an easy way to add details while you are out.

Your change shows on this map within a week, usually sooner. Only add what you have seen yourself. Do not copy from Google Maps.

## Make a map for your town

You need a free [GitHub](https://github.com) account. It takes about 5 minutes.

1. At the top of this page, click **Use this template**, then **Create a new repository**. Give it a name, such as `motorcycle-parking-cambridge`.
2. In your new copy, go to **Settings**, then **Pages**. Under "Branch", choose `main` and `/ (root)`, then click **Save**.
3. Go to the **Actions** tab. Click **set up my map**, then **Run workflow**. Type your town, such as `Cambridge, England`, and click the green button.
4. Wait about 2 minutes. Your map is at the address shown under **Settings**, then **Pages**.

The set-up fills everything in for you. After that, it updates the map on its own. If an update fails, GitHub tells you (by email, with GitHub's normal settings).

**Optional:** to show your council's parking rules under the list, edit the `info` part of `config.js`. The comments there suggest what to write.

**If it finds the wrong place:** run **set up my map** again, and put the place's OpenStreetMap relation id in the second box. To find it, search for your town on openstreetmap.org and click the boundary. The number after `/relation/` in the address bar is the id.

### Use an AI agent instead

If you use an AI coding agent that can work with GitHub, give it this:

> Make a copy of https://github.com/aioue/motorcycle-parking-norwich for **YOUR TOWN** on my GitHub account. Use "Use this template". Turn on GitHub Pages for the `main` branch and the root folder. Run the "set up my map" workflow with my town's name. When it has finished, check that the map loads at the Pages address and shows my town.

### Show us your map

Made a map for your town? Share it in [Show and tell](https://github.com/aioue/motorcycle-parking-norwich/discussions/categories/show-and-tell).

### Map something else

`config.js` holds all the settings. To show something other than motorcycle parking, change `tagFilter`. For example, `["amenity"="bicycle_parking"]` shows bicycle parking. Then set `carParkFilter` to `null` and change the words in `labels`.

## How it works

The page never asks OpenStreetMap for data itself, because the people who run the data servers ask websites not to. A GitHub job asks instead, and saves the answer in `data/parking.geojson`. The page reads that file.

- `config.js`: all the settings.
- `index.html`, `style.css`, `app.js`: the page.
- `.github/workflows/refresh-data.yml`: the daily job. It asks the [Overpass](https://wiki.openstreetmap.org/wiki/Overpass_API) servers, and uses a [Geofabrik](https://download.geofabrik.de/) download if they are all down.
- `.github/workflows/setup.yml` and `scripts/setup.mjs`: set a copy up for a new town.
- `scripts/`: the code the jobs run. `tests/`: checks for it. Run one with `node tests/setup.test.mjs`.
- `vendor/leaflet/`: [Leaflet](https://leafletjs.com/), the map library.

To try the page on your computer, run `python3 -m http.server` in this folder and open <http://localhost:8000>.

## Licence

The code is under the [MIT licence](LICENSE). The map data is © OpenStreetMap contributors, under the [Open Database Licence](https://www.openstreetmap.org/copyright).

Leaflet has its own licence in `vendor/leaflet/LICENSE`. The GitHub icon is from [Primer Octicons](https://primer.style/octicons/) (MIT). The motorcycle icon is from [Tabler Icons](https://tabler.io/icons) (MIT, © 2020-2026 Paweł Kuna).
