"""Build Converge's routing and place snapshots from a Kerala OpenStreetMap extract."""

import argparse
from collections import defaultdict
from datetime import date
import gzip
import json
from math import floor, hypot
from pathlib import Path
from statistics import mean

import osmium


MAJOR = {"motorway", "trunk", "primary"}
SECONDARY = {"secondary", "tertiary"}
LOCAL = {"unclassified", "residential", "living_street", "service", "road", "track",
         "pedestrian", "cycleway", "footway", "path", "steps", "bridleway"}
BACKBONE = MAJOR | SECONDARY
HIGHWAYS = BACKBONE | {f"{kind}_link" for kind in BACKBONE} | LOCAL
ROUTING_TAGS = ("highway", "name", "name:en", "barrier", "access", "foot", "motorcar",
                "vehicle", "motor_vehicle", "bicycle", "oneway", "cycleway", "cycleway:left",
                "cycleway:right", "junction", "motorroad", "surface", "status", "maxspeed",
                "oneway:foot", "oneway:bicycle", "oneway:motorcar", "oneway:motor_vehicle",
                "oneway:vehicle", "maxspeed:forward", "maxspeed:backward")
PLACE_KINDS = ("city", "town", "village", "suburb", "neighbourhood", "quarter", "hamlet", "locality", "island")
ATLAS_KINDS = {"city", "town", "village", "suburb"}
NAME_KEYS = {"name", "name:en", "name:ml", "alt_name", "old_name", "loc_name",
             "official_name", "short_name"}


def write_gzip(path, data):
    payload = json.dumps(data, separators=(",", ":"), ensure_ascii=False).encode()
    with path.open("wb") as output:
        with gzip.GzipFile(filename="", fileobj=output, mode="wb", compresslevel=6, mtime=0) as archive:
            archive.write(payload)


def coordinates(location):
    return (location.lat, location.lon) if location.valid() else None


def select_tags(tags):
    return {key: tags[key] for key in ROUTING_TAGS if key in tags}


def place_kind(tags):
    place = tags.get("place")
    if place in PLACE_KINDS:
        return place
    if tags.get("railway") in {"station", "halt"}:
        return "station"
    if tags.get("aeroway") == "aerodrome":
        return "airport"
    if tags.get("amenity") in {"bus_station", "ferry_terminal", "hospital", "university"}:
        return tags["amenity"]
    if tags.get("tourism") in {"museum", "attraction", "viewpoint", "gallery", "zoo", "theme_park"}:
        return tags["tourism"]
    if tags.get("natural") in {"beach", "peak", "waterfall"}:
        return tags["natural"]
    if tags.get("waterway") == "waterfall":
        return "waterfall"
    if tags.get("historic") in {"fort", "castle", "monument", "memorial", "ruins", "archaeological_site"}:
        return "landmark"
    if tags.get("leisure") in {"stadium", "nature_reserve"}:
        return tags["leisure"]
    if tags.get("amenity") == "place_of_worship" and (tags.get("wikidata") or tags.get("wikipedia")):
        return "place_of_worship"
    if tags.get("junction") in {"yes", "roundabout"}:
        return "junction"
    return None


def place_names(tags, kind):
    name = tags.get("name:en") or tags.get("name") or tags.get("name:ml")
    # An ATM mapped on a station may supply the English name of its brand.
    brand = tags.get("brand") if kind == "station" and tags.get("amenity") == "atm" else None
    if brand and name == brand:
        name = next((part.strip() for part in tags.get("name", "").split(";")
                     if part.strip() and part.strip() != brand), None)
    if not name or not name.strip():
        return None
    name = name.strip()
    aliases = {}
    for key, value in tags:
        if key in NAME_KEYS or key.endswith((":en", ":ml")) and key.split(":")[0] in NAME_KEYS:
            for alias in value.split(";"):
                alias = alias.strip()
                if alias and alias != brand and alias.casefold() != name.casefold():
                    aliases.setdefault(alias.casefold(), alias)
    if kind == "airport":
        for key in ("iata", "icao"):
            if value := tags.get(key):
                aliases.setdefault(value.casefold(), value)
    if kind == "station":
        if ref := tags.get("ref"):
            aliases.setdefault(ref.casefold(), ref)
        if name.isascii() and not any(word in name.casefold() for word in ("station", "metro", "railway")):
            alias = f"{name} Railway Station"
            aliases.setdefault(alias.casefold(), alias)
    return name, list(aliases.values())


def place_properties(tags):
    # OSM node 4430328343 v24 replaced the city's name and place tags with a
    # flagpole at the same coordinates and retained its city Wikidata ID.
    if tags.get("wikidata") == "Q163798" and tags.get("man_made") == "flagpole":
        return {"name": "Thrissur", "kind": "city", "aliases": ["തൃശ്ശൂർ", "Trichur"]}
    kind = place_kind(tags)
    if kind and (names := place_names(tags, kind)):
        name, aliases = names
        return {"name": name, "kind": kind, **({"aliases": aliases} if aliases else {})}
    return None


def is_water(tags):
    return (tags.get("natural") == "water" and tags.get("water") != "tidal"
            or tags.get("waterway") == "riverbank" or tags.get("landuse") == "reservoir")


def points_extent(points):
    south = min(p[0] for p in points)
    north = max(p[0] for p in points)
    west = min(p[1] for p in points)
    east = max(p[1] for p in points)
    return north - south, east - west


def center(points):
    return mean(lat for lat, _ in points), mean(lon for _, lon in points)


def flatten(points, tolerance):
    """Reduce drawing vertices while keeping line endpoints and shape."""
    selected = {0, len(points) - 1}
    stack = [(0, len(points) - 1)]
    while stack:
        start, end = stack.pop()
        lat, lon = points[start]
        dx, dy = points[end][0] - lat, points[end][1] - lon
        length_squared = dx * dx + dy * dy
        furthest, distance = start, tolerance * tolerance
        for index in range(start + 1, end):
            x, y = points[index][0] - lat, points[index][1] - lon
            if length_squared:
                t = max(0, min(1, (x * dx + y * dy) / length_squared))
                x, y = x - t * dx, y - t * dy
            candidate = x * x + y * y
            if candidate > distance:
                furthest, distance = index, candidate
        if furthest != start:
            selected.add(furthest)
            stack.extend(((start, furthest), (furthest, end)))
    return [round(value, 5) for index in sorted(selected) for value in points[index]]


def join_lines(segments):
    """Join features by shared OSM end nodes, keeping gaps as separate lines."""
    ends = defaultdict(dict)
    pending = {}
    for index, segment in enumerate(segments):
        if len(segment) < 2:
            continue
        pending[index] = segment
        ends[segment[0][0]][index] = None
        ends[segment[-1][0]][index] = None

    def remove(index):
        segment = pending.pop(index)
        ends[segment[0][0]].pop(index, None)
        ends[segment[-1][0]].pop(index, None)
        return segment

    while pending:
        chain = remove(next(iter(pending)))
        while chain[0][0] != chain[-1][0] and ends[chain[-1][0]]:
            segment = remove(next(iter(ends[chain[-1][0]])))
            chain.extend(segment[1:] if segment[0][0] == chain[-1][0] else segment[-2::-1])
        while chain[0][0] != chain[-1][0] and ends[chain[0][0]]:
            segment = remove(next(iter(ends[chain[0][0]])))
            chain = (segment[:-1] if segment[-1][0] == chain[0][0] else segment[:0:-1]) + chain
        yield chain


def ring_geometry(points):
    if len(points) >= 4 and points[0] == points[-1]:
        lat_span, lon_span = points_extent(points)
        if lat_span >= 0.003 and lon_span >= 0.003 and lat_span * lon_span >= 0.000035:
            vertices = flatten(points, 0.00013)
            if len(vertices) >= 8:
                return vertices
    return None


def complete_paths(nodes):
    """Yield subpaths separated by nodes missing from the regional extract."""
    path = []
    for node in nodes:
        if point := coordinates(node.location):
            path.append((node.ref, point))
        else:
            if len(path) >= 2:
                yield path
            path = []
    if len(path) >= 2:
        yield path


def row_key(start, end):
    return floor((start[0] + end[0]) * 2)


def tile_key(start, end):
    return row_key(start, end), floor((start[1] + end[1]) * 2)


def split_paths(path, partition):
    segment = [path[0]]
    current = None
    for previous, node in zip(path, path[1:]):
        key = partition(previous[1], node[1])
        if current is not None and key != current:
            yield current, segment
            segment = [previous]
        current = key
        segment.append(node)
    yield current, segment


class Network:
    def __init__(self):
        self.nodes = {}
        self.ways = []

    def add(self, way, path, tags):
        self.nodes.update(path)
        self.ways.append({"type": "way", "id": way, "nodes": [node for node, _ in path], "tags": tags})

    def write(self, path, barrier_tags):
        nodes = []
        for key, (lat, lon) in self.nodes.items():
            node = {"type": "node", "id": key, "lat": lat, "lon": lon}
            if tags := barrier_tags.get(key):
                node["tags"] = tags
            nodes.append(node)
        write_gzip(path, {"elements": nodes + self.ways})


def save_backbone(target, rows, barriers):
    names = []
    for row, network in sorted(rows.items()):
        name = f"main-{row}"
        network.write(target / f"{name}.json.gz", barriers)
        names.append(name)
    return names


def read_relations(source):
    place_relations = {}
    water_relations = []
    processor = osmium.FileProcessor(source, osmium.osm.RELATION)
    processor.with_filter(osmium.filter.KeyFilter(*NAME_KEYS, "natural", "waterway", "landuse"))
    for relation in processor:
        tags = relation.tags
        if tags.get("type") == "multipolygon" and is_water(tags):
            water_relations.append({
                role: [member.ref for member in relation.members if member.type == "w" and member.role == role]
                for role in ("outer", "inner")
            })
        if properties := place_properties(tags):
            members = [(member.type, member.ref, member.role) for member in relation.members if member.type in {"n", "w"}]
            if members:
                place_relations[relation.id] = (properties, members)
    return place_relations, water_relations


def valid_places(candidates):
    # Nodes generally mark the feature center directly. They arrive before ways and relations.
    places = []
    nearby = defaultdict(list)
    for candidate in candidates:
        lat, lon = candidate["lat"], candidate["lon"]
        key = candidate["kind"], candidate["name"].casefold()
        existing = next((place for place in nearby[key]
                         if hypot(lat - place["lat"], lon - place["lon"]) < 0.003), None)
        if existing:
            aliases = list(dict.fromkeys(existing.get("aliases", []) + candidate.get("aliases", [])))
            if aliases:
                existing["aliases"] = aliases
        else:
            nearby[key].append(candidate)
            places.append(candidate)
    places.sort(key=lambda place: (place["name"].casefold(), place["kind"], place["id"]))
    return places


def ocean_geometry(coast, overview_coastline):
    neighbors = []
    if overview_coastline:
        with gzip.open(overview_coastline, "rt") as archive:
            neighbors = [[(key, (lat, lon)) for key, lat, lon in line]
                         for line in json.load(archive)["chains"]]
    coastline = max(join_lines([*coast, *neighbors]),
                    key=lambda line: points_extent([point for _, point in line])[0], default=[])
    if not coastline:
        return None
    shore = [point for _, point in coastline]
    if shore[0][0] > shore[-1][0]:
        shore.reverse()
    south, north = shore[0], shore[-1]
    if max(lon for _, lon in shore) > 78 and north[0] > 13:
        # Close well offshore, outside the state overview, once the real shore
        # runs around the southern tip of India and into Karnataka.
        sea = [*shore, (north[0], 71), (6, 71), (6, south[1]), south]
    else:
        sea = [(south[0], 72), *shore, (north[0], 72), (south[0], 72)]
    print(f"Drawing the mainland coastline from {south} to {north} with {len(shore):,} source points")
    return flatten(sea, 0.00019)


def assemble_atlas(coast, lakes, water_relations, water_members, rivers, roads, places, overview_coastline):
    water = []
    relation_members = set()
    for relation in water_relations:
        rings = []
        for role, members in relation.items():
            segments = [list(water_members[key]) for key in members if key in water_members]
            for line in join_lines(segments):
                if ring := ring_geometry([point for _, point in line]):
                    rings.append(ring)
                    if role == "outer":
                        relation_members.update(members)
        if rings:
            water.append(rings)
    water.extend([ring] for key, ring in lakes.items() if key not in relation_members)

    labels = [[place["name"], place["lat"], place["lon"], place["kind"]] for place in places
              if place["kind"] in ATLAS_KINDS]
    order = {"city": 0, "town": 1, "suburb": 2, "village": 3}
    labels.sort(key=lambda label: order[label[3]])

    if ocean := ocean_geometry(coast, overview_coastline):
        water.insert(0, [ocean])
        labels.append(["Arabian Sea", 10.93, 75.15, "water"])
    return {"water": water, "rivers": rivers, "roads": roads, "labels": labels}


def generate(source, target, snapshot_date, overview_coastline):
    place_relations, water_relations = read_relations(source)
    relation_nodes = {key for _, members in place_relations.values() for kind, key, _ in members if kind == "n"}
    relation_ways = {key for _, members in place_relations.values() for kind, key, _ in members if kind == "w"}
    water_ways = {key for relation in water_relations for members in relation.values() for key in members}
    relation_points = {}
    water_members = {}
    tiles = defaultdict(Network)
    backbone = defaultdict(Network)
    barriers = {}
    candidates = []
    coast, lakes, rivers, roads = [], {}, [], [[], [], []]

    def add_place(entity, key, properties, point):
        candidates.append({"id": f"{entity}{key}", **properties, "lat": round(point[0], 6), "lon": round(point[1], 6)})

    # The location index needs untagged nodes as well as tagged ones. Only retain
    # nodes referenced by routing ways or features in the generated snapshots.
    processor = osmium.FileProcessor(source, osmium.osm.NODE | osmium.osm.WAY).with_locations()
    for element in processor:
        tags = element.tags
        key = element.id
        if element.is_node():
            if "barrier" in tags:
                barriers[key] = select_tags(tags)
            if key in relation_nodes and (point := coordinates(element.location)):
                relation_points[("n", key)] = point
            if (properties := place_properties(tags)) and (point := coordinates(element.location)):
                add_place("n", key, properties, point)
            continue

        highway = tags.get("highway")
        routable = highway in HIGHWAYS and tags.get("area") != "yes"
        water = is_water(tags)
        shoreline = tags.get("natural") == "coastline"
        river = tags.get("waterway") in {"river", "canal"}
        properties = place_properties(tags)
        if not (routable or water or shoreline or river or properties or key in water_ways or key in relation_ways):
            continue

        for path in complete_paths(element.nodes):
            if routable:
                routing_tags = select_tags(tags)
                category = highway.removesuffix("_link")
                if category in BACKBONE:
                    for row, segment in split_paths(path, row_key):
                        backbone[row].add(key, segment, routing_tags)
                for tile, segment in split_paths(path, tile_key):
                    tiles[tile].add(key, segment, routing_tags)
            if shoreline:
                coast.append(path[:])
            if key in water_ways:
                water_members[key] = path[:]
            points = [point for _, point in path]
            if water and (ring := ring_geometry(points)):
                lakes[key] = ring
            if river and max(points_extent(points)) >= 0.008:
                rivers.append(flatten(points, 0.00026))
            if routable:
                if category in MAJOR:
                    roads[2].append(flatten(points, 0.00015))
                elif category in SECONDARY:
                    roads[1].append(flatten(points, 0.00022))
                elif category == "unclassified" and max(points_extent(points)) >= 0.025:
                    roads[0].append(flatten(points, 0.00032))
            if key in relation_ways or properties:
                point = center(points)
                if key in relation_ways:
                    relation_points[("w", key)] = point
                if properties:
                    add_place("w", key, properties, point)
                    properties = None

    for key, (properties, members) in place_relations.items():
        points = [relation_points[(entity, ref)] for entity, ref, role in members
                  if role in {"label", "admin_centre"} and (entity, ref) in relation_points]
        if not points:
            points = [relation_points[(entity, ref)] for entity, ref, role in members
                      if role != "inner" and (entity, ref) in relation_points]
        if points:
            add_place("r", key, properties, center(points))

    places = valid_places(candidates)
    target.mkdir(parents=True, exist_ok=True)
    print(f"Saving {len(tiles)} routing tiles and {len(places):,} searchable places", flush=True)
    tile_names = []
    for (row, column), network in sorted(tiles.items()):
        name = f"{row}-{column}"
        network.write(target / f"{name}.json.gz", barriers)
        tile_names.append(name)
    backbone_names = save_backbone(target, backbone, barriers)
    write_gzip(target / "places.json.gz", {"places": places})
    atlas = assemble_atlas(coast, lakes, water_relations, water_members, rivers, roads, places, overview_coastline)
    write_gzip(target / "atlas.json.gz", atlas)
    manifest = {"date": snapshot_date, "tiles": tile_names, "backbone": backbone_names, "placeCount": len(places)}
    (target / "manifest.json").write_text(json.dumps(manifest, indent=2) + "\n")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path, help="Kerala OSM PBF extract")
    parser.add_argument("target", type=Path, nargs="?", default=Path("public/data/kerala"))
    parser.add_argument("--date", type=date.fromisoformat, help="Override the snapshot date from the extract header")
    parser.add_argument("--overview-coastline", type=Path, help="Gzipped adjacent OSM coastline extensions for the overview")
    args = parser.parse_args()
    with osmium.io.Reader(args.source) as reader:
        timestamp = reader.header().get("osmosis_replication_timestamp")
    if not timestamp and not args.date:
        parser.error("the extract has no replication timestamp. Supply --date YYYY-MM-DD.")
    snapshot_date = args.date.isoformat() if args.date else timestamp[:10]
    print(f"Reading Kerala snapshot from {snapshot_date}", flush=True)
    generate(args.source, args.target, snapshot_date, args.overview_coastline)


if __name__ == "__main__":
    main()
