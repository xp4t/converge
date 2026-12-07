# Kerala OpenStreetMap snapshot

Data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), distributed under the [Open Data Commons Open Database License 1.0](https://opendatacommons.org/licenses/odbl/1-0/). The source is the [Kerala regional extract from OpenStreetMap France](https://download.openstreetmap.fr/extracts/asia/india/).

The bundled extract's OpenStreetMap replication timestamp is `2026-12-03T00:29:29Z`. Its PBF MD5 is `016d5d9c920b98ddda1b43ad8f7411e0`. The provider updates the source download, so regeneration can produce a newer snapshot.

- `manifest.json` gives the source date, available tile IDs, major-road files in latitude order, and place count.
- `<tile>.json.gz` contains the mapped road and path classes used for routing in a quarter-degree tile. The tile ID is `floor(latitude * 4)-floor(longitude * 4)`. Each original OSM segment belongs to the tile containing its midpoint. Fragments of a way retain its original ID, order, routing tags, and the original IDs and coordinates of the nodes they reference. A boundary node can occur in more than one tile.
- `main-<row>.json.gz` contains major roads from motorway through tertiary classes and their links for a quarter-degree latitude band. The band is assigned by the midpoint latitude of each road segment. These files use the same OSM node and way format as the regional tiles, including shared boundary nodes.
- `places.json.gz` contains named settlements and points of interest, including railway stations, airports, museums, and landmarks. English and Malayalam names, alternate names, and airport and station codes are searchable where present in OpenStreetMap.
- `atlas.json.gz` contains simplified road geometry, water, coastline, and labels for cartography. The visual simplification does not affect routing costs or connectivity.
- `overview-coastline.json.gz` supplies the atlas packer with the adjoining coastline in Karnataka and Tamil Nadu. Its connected OSM node sequences extend the sea fill beyond the state extract. The source timestamp is `2026-12-04T06:54:34Z`. The app uses the coastline through the atlas. [Overpass API documentation](https://dev.overpass-api.de/overpass-doc/en/)

The place packer preserves the Thrissur city label and railway station name when the current tags combine them with a flagpole and an ATM, respectively. The previous OpenStreetMap records identify the [Thrissur city center](https://www.openstreetmap.org/node/4430328343/history/23) and [Thrissur railway station](https://www.openstreetmap.org/node/5243679373/history/5).

To regenerate from the repository root, download a current extract and run the packer with [pyosmium](https://pypi.org/project/osmium/).

```sh
curl -fL -o kerala.osm.pbf https://download.openstreetmap.fr/extracts/asia/india/kerala.osm.pbf
python3 -m venv .venv
.venv/bin/python -m pip install osmium==4.3.2
.venv/bin/python scripts/prepare-kerala.py kerala.osm.pbf public/data/kerala \
  --overview-coastline public/data/kerala/overview-coastline.json.gz
```
