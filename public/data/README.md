# Kochi OpenStreetMap extract

Data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright). The two compressed datasets are available under the [Open Data Commons Open Database License 1.0](https://opendatacommons.org/licenses/odbl/1-0/).

- `kochi-network.json.gz` is a road-way and road-node extract with the routing tags retained. Its source timestamp is 2026-12-04T05:51:57Z.
- `kochi-atlas.json.gz` contains a simplified version of road geometry, water polygons and lines, coastline, and place labels. It is used for display and has no effect on connectivity or path costs.

The source is the [Overpass API](https://dev.overpass-api.de/overpass-doc/en/). Use the highway filter and bounding box in `src/graph/sources.ts` for the road extract. For a separate road file, omit the trailing barrier selector. The other three inputs can be downloaded as Overpass JSON using the queries below.

```text
[out:json][timeout:45];(node[barrier](9.905,76.22,10.10,76.40);node[place~"^(city|town|suburb|neighbourhood|village)$"](9.91,76.23,10.09,76.39););out body;
[out:json][timeout:50];(way[natural=water](9.91,76.225,10.09,76.39);relation[natural=water](9.91,76.225,10.09,76.39);way[waterway~"river|canal"](9.91,76.225,10.09,76.39););out geom;
[out:json][timeout:35];way[natural=coastline](9.87,76.18,10.12,76.28);out geom;
```

From the repository root, pack the four extracts and run the routing tests.

```sh
python3 scripts/prepare-snapshot.py roads.json barriers-and-places.json water.json coastline.json
npm test
```
