// The one file to edit when you make a map for another place or another kind of thing.
export default {
  // Page title and the heading on the map.
  title: "Motorcycle parking in Norwich",

  // Name of the place, shown in the saved-copy notes. Plain text only.
  placeName: "Norwich",

  // The OpenStreetMap relation that draws the border of the place.
  // To find it: search for the place on openstreetmap.org, click the boundary
  // result, and read the number in the address bar: /relation/NNN.
  // Pick the boundary of the city or town, not a single street or suburb.
  relationId: 172506,

  // What to show, as an Overpass tag filter. Examples:
  //   ["amenity"="bicycle_parking"]     bicycle parking
  //   ["amenity"="drinking_water"]      drinking water
  // Several conditions can follow each other: ["amenity"="cafe"]["outdoor_seating"="yes"]
  tagFilter: '["amenity"="motorcycle_parking"]',

  // Optional second filter: places that are not made for motorcycles but let them park, shown
  // with their own marker and a "shared" label in the list. Here: car parks tagged
  // motorcycle=yes (cars pay; motorcycles often park free, tagged charge:motorcycle=0 GBP).
  // Same syntax as tagFilter. An object matching both filters counts as motorcycle parking.
  // Set it to null to show only tagFilter. The marker colours, "P" and the motorcycle icon
  // in the list are for this car park case; the list legend appears only when this is set.
  carParkFilter: '["amenity"="parking"]["motorcycle"="yes"]',

  // Overpass servers, tried one after another (never at the same time: the public
  // servers ask for one connection per client). Only scripts/fetch-data.mjs uses them.
  // The page reads the saved copy and never calls Overpass, because the people who run
  // the public servers ask websites not to send a query on every page view.
  // Checked 2026-12-12 with the Norwich query.
  overpassEndpoints: [
    // The main public server. Slow at times (31 s once), so the script waits up to 120 s.
    "https://overpass-api.de/api/interpreter",
    // Britain and Ireland only, minutely updates. Remove it for any other country.
    "https://overpass.atownsend.org.uk/api/interpreter",
    // Run by VK. The successor of maps.mail.ru.
    "https://maps.vk.com/osm/tools/overpass/api/interpreter",
    // No fixed limits, but asks you to limit simultaneous requests. Gave an HTML error page on 2026-12-12.
    "https://overpass.private.coffee/api/interpreter",
    // Europe only. Its data can be up to a day old. Wants a User-Agent that names the app.
    "https://ovp.dresel.systems/api/interpreter",
  ],

  // Last resort for scripts/fetch-data.mjs when every Overpass server is down: a daily
  // OpenStreetMap download from Geofabrik, read with osmium-tool in the workflow.
  // Pick the file that contains your place: open https://download.geofabrik.de/, click
  // down through continent, country and region, and copy the link to the ".osm.pbf" file.
  // Smaller regions download faster. Set extract: null to skip this fallback.
  extract: {
    url: "https://download.geofabrik.de/europe/united-kingdom/england/norfolk-latest.osm.pbf",
  },

  // Where the map looks if there is no data at all: [latitude, longitude] and zoom (1 to 19).
  fallbackCenter: [52.6309, 1.2974],
  fallbackZoom: 13,

  // Optional box under the list, for local rules OpenStreetMap does not hold.
  // HTML is allowed. :info: and :clock: become small icons. Set info: null to hide the box.
  // summary is the line shown when the box is folded (it starts folded on phones).
  // Source for Norwich: https://www.norwich.gov.uk/parking/other-parking-0/where-park-your-motorcycle-norwich
  info: {
    // A link in summary opens the page; clicking anywhere else on the line folds the box.
    summary: ':info: <span>You can also park for <a href="https://www.norwich.gov.uk/parking/other-parking-0/where-park-your-motorcycle-norwich" target="_blank" rel="noopener">free</a> in:</span>',
    body: `<ul>
        <li>Pay &amp; display bays</li>
        <li>Permit bays</li>
        <li>Limited waiting bays</li>
      </ul>
      <p>:clock: <span>Time limits apply - follow the signs in each bay.</span></p>
      <p>🅿️ <span>Parking is free in <a href="https://www.norwich.gov.uk/parking/find-car-parking-norwich" target="_blank" rel="noopener">Council pay and display car parks</a>.</span></p>`,
  },

  // Home of this project: the "About / add a spot" link, and the name the data job gives
  // the Overpass servers. Leave it null: the hourly job fills in the GitHub repository it
  // runs in, so a copy links to its own repository, not to this one. Set a URL only to
  // point the link somewhere else.
  repoUrl: null,
};
