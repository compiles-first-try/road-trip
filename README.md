# Road Trip

A 3D family road trip game on real roads. Drive from A to B, dodge angry drivers, and find a toilet before time runs out.

- **Play the built-in map:** open the site. It loads East Hampton, Connecticut.
- **Play anywhere:** type two addresses on the menu, or add `?from=<address>&to=<address>` to the link. The two places can be up to about 9 km apart.

## Run it locally

There is no build step. Serve the folder and open it in a browser:

```
python3 -m http.server 8000
```

## What is in here

| Folder | What it holds |
| --- | --- |
| `index.html`, `js/` | The game |
| `js/live.js` | Builds a map from two addresses, in the browser |
| `data/` | The East Hampton map: roads, buildings, hills |
| `models/cars/` | Car models |
| `tools/` | Python scripts that built `data/` |

## Credits

- Map data © OpenStreetMap contributors (ODbL) and Overture Maps Foundation
- Elevation: Connecticut 2023 statewide lidar (CT GIS Office / NOAA), USGS 3DEP lidar and AWS Terrain Tiles
- Aerial photo colors: USDA NAIP, served by the USGS National Map
- Building heights in live towns: Overture Maps building tiles
- Address search: Nominatim and Photon
- Cars: Kenney Car Kit (CC0)
- Built with three.js and Rapier
