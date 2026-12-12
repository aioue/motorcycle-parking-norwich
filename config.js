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

  // Where the map looks if there is no data at all: [latitude, longitude] and zoom (1 to 19).
  fallbackCenter: [52.6309, 1.2974],
  fallbackZoom: 13,

  // Home of this project. Used by the "About / add a spot" link.
  repoUrl: "https://github.com/aioue/motorcycle-parking-norwich",
};
