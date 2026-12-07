"""Pack Overpass JSON road, barrier/place, water and coastline extracts for Converge."""
import gzip
import json
import sys
from pathlib import Path

road_file, extras_file, water_file, coast_file = map(Path, sys.argv[1:5])
target = Path(sys.argv[5]) if len(sys.argv) > 5 else Path("public/data")
target.mkdir(parents=True, exist_ok=True)


def read(path):
    return json.loads(path.read_text())


def write(name, data):
    payload = json.dumps(data, separators=(",", ":"), ensure_ascii=False).encode()
    with (target / name).open("wb") as output:
        with gzip.GzipFile(filename="", fileobj=output, mode="wb", mtime=0) as archive:
            archive.write(payload)


road = read(road_file)
extras = read(extras_file)["elements"]
routing_tags = {"highway", "area", "name", "name:en", "barrier", "access", "foot", "motorcar", "vehicle", "motor_vehicle",
                "bicycle", "oneway", "cycleway", "cycleway:left", "cycleway:right", "junction", "motorroad",
                "surface", "status", "maxspeed", "oneway:foot", "oneway:bicycle", "oneway:motorcar",
                "oneway:motor_vehicle", "oneway:vehicle", "maxspeed:forward", "maxspeed:backward"}
additional_nodes = {e["id"]: e["tags"] for e in extras if "barrier" in e["tags"]}
points = {}
for element in road["elements"]:
    if element["type"] == "node":
        points[element["id"]] = (element["lat"], element["lon"])
        if element["id"] in additional_nodes:
            element.setdefault("tags", {}).update(additional_nodes[element["id"]])
    if "tags" in element:
        element["tags"] = {k: v for k, v in element["tags"].items() if k in routing_tags}
write("kochi-network.json.gz", {"osm3s": road["osm3s"], "elements": road["elements"]})


def pairs(geometry):
    return [(round(item["lat"], 5), round(item["lon"], 5)) for item in geometry if item]


def flat(points):
    return [value for point in points for value in point]


def connect(segments):
    segments = [s[:] for s in segments if len(s) > 1]
    while segments:
        chain = segments.pop()
        while chain[0] != chain[-1]:
            for index, segment in enumerate(segments):
                if chain[-1] in (segment[0], segment[-1]):
                    extension = segment if chain[-1] == segment[0] else segment[::-1]
                    chain.extend(extension[1:])
                elif chain[0] in (segment[0], segment[-1]):
                    extension = segment if chain[0] == segment[-1] else segment[::-1]
                    chain = extension[:-1] + chain
                else:
                    continue
                segments.pop(index)
                break
            else:
                break
        yield chain


def large_enough(ring):
    return len(ring) > 4 and max(p[0] for p in ring) - min(p[0] for p in ring) > 0.00028 and max(
        p[1] for p in ring) - min(p[1] for p in ring) > 0.00028


water, rivers = [], []
for element in read(water_file)["elements"]:
    tags = element["tags"]
    if element["type"] == "way":
        pts = pairs(element["geometry"])
        if pts[0] == pts[-1] and large_enough(pts):
            water.append([flat(pts)])
        elif tags.get("waterway") in {"river", "canal"} and len(pts) > 4:
            rivers.append(flat(pts))
    if element["type"] == "relation":
        rings = []
        for role in ("outer", "inner"):
            for ring in connect([pairs(m["geometry"]) for m in element["members"] if m.get("role") == role and m.get("geometry")]):
                if ring[0] == ring[-1] and large_enough(ring):
                    rings.append(flat(ring))
        if rings:
            water.append(rings)

coast = list(connect([pairs(item["geometry"]) for item in read(coast_file)["elements"]]))
western_shore = max(coast, key=lambda line: max(p[0] for p in line) - min(p[0] for p in line))
if western_shore[0][0] > western_shore[-1][0]:
    western_shore.reverse()
south, north = western_shore[0], western_shore[-1]
water.insert(0, [flat([(south[0], 75.9), *western_shore, (north[0], 75.9)])])

major = {"motorway", "trunk", "primary"}
secondary = {"secondary", "tertiary"}
minor = {"unclassified", "residential", "living_street", "service"}
roads = [[], [], []]
for element in road["elements"]:
    if element["type"] != "way" or element["tags"].get("area") == "yes":
        continue
    category = element["tags"].get("highway", "").replace("_link", "")
    rank = 2 if category in major else 1 if category in secondary else 0 if category in minor else -1
    if rank < 0:
        continue
    sequence = [points[node] for node in element["nodes"] if node in points]
    if len(sequence) > 1:
        roads[rank].append(flat([(round(lat, 5), round(lon, 5)) for lat, lon in sequence]))

labels = []
for element in extras:
    tags = element["tags"]
    place = tags.get("place")
    name = tags.get("name:en", tags.get("name"))
    if name and place in {"city", "town", "suburb", "neighbourhood", "village"} and all(ord(char) < 128 for char in name) and "lat" in element:
        labels.append([name, element["lat"], element["lon"], place])

write("kochi-atlas.json.gz", {"water": water, "rivers": rivers, "roads": roads, "labels": labels})
