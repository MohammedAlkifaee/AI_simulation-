#!/usr/bin/env python3
"""Build ``driving/assets/kufa-campus.json`` for the University of Kufa map.

The campus is modelled at real scale (1 game unit = 1 metre) from the
OpenStreetMap extract stored in ``references/campus``:

* the perimeter fence comes from the university's multipolygon relation;
* buildings, gardens, footpaths and campus roads come from OSM ways;
* the two "ring" colleges (Computer Science & Mathematics and its twin, the
  College of Engineering) are missing from OSM. They were measured from
  satellite imagery and are described here as parametric landmarks.

The output contains the driving graph (real road lengths in metres), so the
search algorithms plan over the actual campus streets.

Run from the repository root:  python3 tools/build_kufa_campus.py
Standard library only; no network access.
"""

import json
import math
from collections import defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
REF = ROOT / "references" / "campus"
OUT = ROOT / "driving" / "assets" / "kufa-campus.json"

DRIVABLE = {"service", "residential", "tertiary", "unclassified", "tertiary_link", "living_street"}
FOOT = {"footway", "steps", "path", "pedestrian"}
MERGE_DISTANCE = 15.0      # junctions closer than this become one decision point
SPUR_MINIMUM = 48.0        # dead-end stubs shorter than this are dropped
SIMPLIFY = 0.8             # Douglas-Peucker tolerance, metres
SERVICE_HALF_WIDTH = 4.5   # 9 m campus roads
AVENUE_HALF_WIDTH = 6.0    # main avenues (two lanes plus parking edge)
ROUNDABOUT_HALF_WIDTH = 5.5
STREET_HALF_WIDTH = 12.0   # Kufa Street, a dual carriageway with a median


# ---------------------------------------------------------------- geometry
def load():
    boundary = json.loads((REF / "osm-boundary.json").read_text())
    extract = json.loads((REF / "osm-extracted.json").read_text())
    return boundary, extract


def douglas_peucker(points, tolerance):
    if len(points) < 3:
        return points
    a, b = points[0], points[-1]
    best, index = -1.0, 0
    for i in range(1, len(points) - 1):
        d = segment_distance(points[i], a, b)
        if d > best:
            best, index = d, i
    if best <= tolerance:
        return [a, b]
    left = douglas_peucker(points[: index + 1], tolerance)
    return left[:-1] + douglas_peucker(points[index:], tolerance)


def segment_distance(p, a, b):
    dx, dy = b[0] - a[0], b[1] - a[1]
    length = dx * dx + dy * dy
    t = 0.0 if not length else max(0.0, min(1.0, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / length))
    return math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy)


def polyline_length(points):
    return sum(math.dist(a, b) for a, b in zip(points, points[1:]))


def polygon_area(points):
    return 0.5 * abs(sum(points[i][0] * points[i - 1][1] - points[i - 1][0] * points[i][1] for i in range(len(points))))


def centroid(points):
    return (sum(p[0] for p in points) / len(points), sum(p[1] for p in points) / len(points))


def inside(point, polygon):
    x, y = point
    result = False
    for i in range(len(polygon)):
        x1, y1 = polygon[i]
        x2, y2 = polygon[i - 1]
        if (y1 > y) != (y2 > y) and x < (x2 - x1) * (y - y1) / (y2 - y1) + x1:
            result = not result
    return result


def segment_intersection(p, p2, q, q2):
    r = (p2[0] - p[0], p2[1] - p[1])
    s = (q2[0] - q[0], q2[1] - q[1])
    denominator = r[0] * s[1] - r[1] * s[0]
    if abs(denominator) < 1e-9:
        return None
    t = ((q[0] - p[0]) * s[1] - (q[1] - p[1]) * s[0]) / denominator
    u = ((q[0] - p[0]) * r[1] - (q[1] - p[1]) * r[0]) / denominator
    if 0 <= t <= 1 and 0 <= u <= 1:
        return (p[0] + t * r[0], p[1] + t * r[1]), t
    return None


# ------------------------------------------------------------------- build
def main():
    boundary, extract = load()
    osm_nodes = {e["id"]: (e["lat"], e["lon"]) for e in boundary["elements"] if e["type"] == "node"}
    osm_ways = {e["id"]: e for e in boundary["elements"] if e["type"] == "way"}
    main_ring = [osm_nodes[n] for n in osm_ways[848886726]["nodes"]]
    # The local frame matches the satellite measurements: origin at the fence centroid.
    lat0 = sum(p[0] for p in main_ring) / len(main_ring)
    lon0 = sum(p[1] for p in main_ring) / len(main_ring)
    metres_per_lon = 111320 * math.cos(math.radians(lat0))

    def local(lat, lon):
        return ((lon - lon0) * metres_per_lon, (lat - lat0) * 110540)

    # Relation members: main fence, locked north gate, north-east fence.
    fence = [local(*osm_nodes[n]) for n in osm_ways[848886726]["nodes"]]
    for way in (1101604517, 1101604516):
        fence += [local(*osm_nodes[n]) for n in osm_ways[way]["nodes"]]
    dedup = [fence[0]]
    for p in fence[1:]:
        if math.dist(p, dedup[-1]) > .5:
            dedup.append(p)
    fence = dedup if math.dist(dedup[0], dedup[-1]) > .5 else dedup[:-1]

    xs, ys = [p[0] for p in fence], [p[1] for p in fence]
    cx, cy = round((min(xs) + max(xs)) / 2), round((min(ys) + max(ys)) / 2)
    size = math.ceil(max(max(xs) - min(xs), max(ys) - min(ys)) / 100 + 4) * 100

    def game(p):
        """Local metres (east, north) → game metres (x east, z south)."""
        return [round(p[0] - cx, 2), round(cy - p[1], 2)]

    ways = extract["ways"]
    for way in ways:
        way["xy"] = [local(*p) for p in way["points"]]
    inside_fence = lambda p: inside(p, fence)

    # ------------------------------------------------------------ roads
    road_ways = []
    for way in ways:
        tags = way["tags"]
        if tags.get("highway") not in DRIVABLE or tags.get("service") == "parking_aisle":
            continue
        # Return carriageway of a one-way pair (one two-way road is drawn instead)
        # and the parking-bay ladders beside the Presidency.
        if way["id"] in (443216869, 1312942698, 1312942699, 1312942700, 1312942701, 1312942702,
                         1312942703, 1312942704, 641621632, 641621637):
            continue
        share = sum(inside_fence(p) for p in way["xy"]) / len(way["xy"])
        if share > .3:
            road_ways.append(way)

    # Kufa Street: centre line between the two one-way carriageways.
    by_id = {w["id"]: w for w in ways}
    southbound, northbound = by_id[487021516]["xy"], by_id[485569005]["xy"]
    street = []
    for p in southbound:
        q = min(((segment_closest(p, a, b), a, b) for a, b in zip(northbound, northbound[1:])), key=lambda c: math.dist(p, c[0]))[0]
        if math.dist(p, q) < 40:
            street.append(((p[0] + q[0]) / 2, (p[1] + q[1]) / 2))
    street = [p for p in street if -60 < p[0] < 960]

    main_gate = local(32.0189628, 44.3767477)
    gate_axis = math.radians(116)                 # campus-facing direction, measured on imagery
    outward = (-math.cos(gate_axis), -math.sin(gate_axis))
    forecourt_end = None
    for a, b in zip(street, street[1:]):
        hit = segment_intersection(main_gate, (main_gate[0] + outward[0] * 400, main_gate[1] + outward[1] * 400), a, b)
        if hit:
            forecourt_end = hit[0]
    assert forecourt_end, "the Main Gate forecourt must reach Kufa Street"

    # Split ways into edges at shared vertices.
    key = lambda p: (round(p[0], 2), round(p[1], 2))
    uses = defaultdict(int)
    polylines = []
    gate_points = []

    def fence_hit(q, p):
        hits = [h for i in range(len(fence)) for h in [segment_intersection(q, p, fence[i - 1], fence[i])] if h]
        return min(hits, key=lambda h: h[1])[0]

    for way in road_ways:
        width = AVENUE_HALF_WIDTH if way["id"] in (47762003, 443216865, 443216867, 443216868, 531339153, 531338782) else SERVICE_HALF_WIDTH
        # Clip at the fence: a crossing becomes a gate at the end of the road.
        pieces, current = [], []
        for i, p in enumerate(way["xy"]):
            p_in = inside_fence(p)
            if i:
                q = way["xy"][i - 1]
                if p_in != inside_fence(q):
                    hit = fence_hit(q, p)
                    gate_points.append(hit)
                    if p_in:
                        current = [hit]
                    else:
                        current.append(hit)
                        pieces.append(current)
                        current = []
            if p_in:
                current.append(p)
        if len(current) >= 2:
            pieces.append(current)
        roundabout = way["tags"].get("junction") == "roundabout" or (math.dist(way["xy"][0], way["xy"][-1]) < .01 and polyline_length(way["xy"]) < 200)
        for piece in pieces:
            polylines.append((piece, max(width, ROUNDABOUT_HALF_WIDTH) if roundabout else width, roundabout))
    # The street, the forecourt road and the gate approach (OSM has no link through the gate).
    gate_inner = local(32.0192419, 44.3766036)    # first point of the gate approach road (way 1101604510)
    polylines.append((street, STREET_HALF_WIDTH, False))
    polylines.append(([forecourt_end, main_gate, gate_inner], AVENUE_HALF_WIDTH, False))
    for points, *_ in polylines:
        for i, p in enumerate(points):
            uses[key(p)] += 2 if i in (0, len(points) - 1) else 1
    # Insert the forecourt T-junction into Kufa Street.
    street_line = polylines[-2][0]
    for i, (a, b) in enumerate(zip(street_line, street_line[1:])):
        if segment_distance(forecourt_end, a, b) < .01:
            street_line.insert(i + 1, forecourt_end)
            break
    uses[key(forecourt_end)] += 2
    uses[key(main_gate)] += 2
    for p in gate_points:
        uses[key(p)] += 2

    raw_edges = []
    vertex_points = {}
    roundabouts = []
    for points, width, roundabout in polylines:
        if roundabout:
            roundabouts.append({"center": centroid(points[:-1]), "keys": {key(p) for p in points}})
        current = [points[0]]
        for p in points[1:]:
            current.append(p)
            if uses[key(p)] >= 2 or p is points[-1]:
                if len(current) >= 2:
                    raw_edges.append((current, width))
                current = [p]
        for p in points:
            if uses[key(p)] >= 2:
                vertex_points[key(p)] = p
        vertex_points[key(points[0])] = points[0]
        vertex_points[key(points[-1])] = points[-1]

    # Union nearby junctions so every decision point has a clear junction zone.
    parent = {k: k for k in vertex_points}

    def find(k):
        while parent[k] != k:
            parent[k] = parent[parent[k]]
            k = parent[k]
        return k

    keys = list(vertex_points)
    protected = {key(main_gate), key(forecourt_end)} | {key(p) for p in gate_points}
    for i, a in enumerate(keys):
        for b in keys[i + 1:]:
            if math.dist(vertex_points[a], vertex_points[b]) < MERGE_DISTANCE:
                ra, rb = find(a), find(b)
                if ra != rb:
                    if rb in protected:
                        ra, rb = rb, ra
                    parent[rb] = ra
    groups = defaultdict(list)
    for k in keys:
        groups[find(k)].append(vertex_points[k])
    node_pos = {root: (vertex_points[root] if root in protected else centroid(pts)) for root, pts in groups.items()}

    edges = {}
    for points, width in raw_edges:
        a, b = find(key(points[0])), find(key(points[-1]))
        if a == b:
            continue
        path = [node_pos[a]] + points[1:-1] + [node_pos[b]]
        # Drop interior points that the merge moved inside a junction zone.
        path = [path[0]] + [p for p in path[1:-1] if math.dist(p, path[0]) > 4 and math.dist(p, path[-1]) > 4] + [path[-1]]
        pair = tuple(sorted((a, b)))
        if pair[0] != a:
            path = path[::-1]
        length = polyline_length(path)
        if pair not in edges or length < edges[pair]["length"]:
            edges[pair] = {"path": path, "length": length, "width": width}

    def adjacency():
        adj = defaultdict(set)
        for a, b in edges:
            adj[a].add(b)
            adj[b].add(a)
        return adj

    # Remove short dead-end spurs (driveways into parking bays).
    changed = True
    while changed:
        changed = False
        adj = adjacency()
        for pair, edge in list(edges.items()):
            for end in pair:
                if len(adj[end]) == 1 and end not in protected and edge["length"] < SPUR_MINIMUM:
                    del edges[pair]
                    changed = True
                    break
            if changed:
                break

    # Join straight-through (degree-two) vertices into a single road.
    changed = True
    while changed:
        changed = False
        adj = adjacency()
        for node, neighbours in adj.items():
            if len(neighbours) != 2 or node in protected:
                continue
            a, b = sorted(neighbours)
            if tuple(sorted((a, b))) in edges or a == b:
                continue
            first, second = edges.pop(tuple(sorted((a, node)))), edges.pop(tuple(sorted((node, b))))
            p1 = first["path"] if tuple(sorted((a, node)))[0] == a else first["path"][::-1]
            p2 = second["path"] if tuple(sorted((node, b)))[0] == node else second["path"][::-1]
            path = p1 + p2[1:]
            edges[(a, b)] = {"path": path, "length": polyline_length(path), "width": max(first["width"], second["width"])}
            changed = True
            break

    # Largest connected component containing the Main Gate.
    adj = adjacency()
    start = find(key(main_gate))
    seen, stack = {start}, [start]
    while stack:
        for n in adj[stack.pop()]:
            if n not in seen:
                seen.add(n)
                stack.append(n)
    edges = {pair: e for pair, e in edges.items() if pair[0] in seen and pair[1] in seen}
    used_nodes = sorted({n for pair in edges for n in pair})

    # ------------------------------------------------------- buildings
    named = {
        848886711: ("Presidency of the University", "رئاسة جامعة الكوفة", "presidency"),
        848886710: ("College of Science", "كلية العلوم", "college"),
        848886709: ("Science Halls & Continuing Education", "قاعات العلوم الكبرى والتعليم المستمر", "college"),
        848886712: ("College of Nursing", "كلية التمريض", "college"),
        848886714: ("College of Pharmacy", "كلية الصيدلة", "college"),
        1101382993: ("College of Dentistry", "كلية طب الأسنان", "college"),
        848886715: ("Dentistry Clinics", "عيادات طب الأسنان", "clinic"),
        848886725: ("College of Jurisprudence", "كلية الفقه", "college"),
        848886705: ("Postgraduate Studies", "كلية الدراسات العليا", "college"),
        1101354952: ("Arts Library", "مكتبة الآداب", "library"),
        1101354953: ("Arts Cafeteria", "كافتيريا الآداب", "cafe"),
        1101382997: ("Science Cafeteria", "كافتيريا العلوم", "cafe"),
        848886694: ("Engineering Deanship", "عمادة كلية الهندسة", "deanship"),
        848886704: ("Guest House", "دار الضيافة", "guest"),
        1101612837: ("Dormitory Directorate", "مديرية الأقسام الداخلية", "office"),
        848886703: ("Dormitory Block 1", "المجمع 1", "dorm"),
        1104232361: ("Dormitory Block 2", "المجمع 2", "dorm"),
        848886702: ("Dormitory Block 3", "المجمع 3", "dorm"),
        848886701: ("Dormitory Block 4", "المجمع 4", "dorm"),
        848886700: ("Dormitory Block 5", "المجمع 5", "dorm"),
    }
    # Colleges mapped only as points in OSM: the building that contains (or is
    # nearest to) the point receives the name.
    point_names = [
        ((131, -380), ("College of Medicine", "كلية الطب", "college")),
        ((-15, 269), ("College of Languages", "كلية اللغات", "college")),
        ((48, 302), ("College of Arts", "كلية الآداب", "college")),
        ((172, -494), ("Central Library", "المكتبة المركزية", "library")),
        ((32, -381), ("University Restaurant", "مطعم الجامعة", "cafe")),
        ((-6, 622), ("Jabir ibn Hayyan Medical University", "جامعة جابر بن حيان الطبية", "college")),
    ]
    buildings = []
    for way in ways:
        tags = way["tags"]
        if "building" not in tags or len(way["xy"]) < 4:
            continue
        pts = way["xy"][:-1] if math.dist(way["xy"][0], way["xy"][-1]) < .01 else way["xy"]
        if not inside_fence(centroid(pts)):
            continue
        area = polygon_area(pts)
        if area < 20:
            continue
        name = named.get(way["id"])
        levels = tags.get("building:levels")
        levels = int(levels) if levels and levels.isdigit() else (
            3 if tags["building"] in ("college", "university", "dormitory") else 3 if area > 2000 else 2 if area > 380 else 1)
        buildings.append({"id": way["id"], "pts": pts, "area": area, "levels": levels, "name": name})

    for (px, py), name in point_names:
        candidates = [b for b in buildings if not b["name"]]
        best = min(candidates, key=lambda b: 0 if inside((px, py), b["pts"]) else min(
            segment_distance((px, py), b["pts"][i - 1], b["pts"][i]) for i in range(len(b["pts"]))))
        best["name"] = name
        best["levels"] = max(best["levels"], 3)

    # The ring colleges (absent from OSM) were measured on satellite imagery.
    rings = [
        {"key": "csmath", "center": (-192.75, 676.1), "name": ("College of Computer Science & Mathematics", "كلية علوم الحاسوب والرياضيات")},
        {"key": "engineering", "center": (-192.5, 559.0), "name": ("College of Engineering", "كلية الهندسة")},
    ]
    ring_radius = 64
    buildings = [b for b in buildings if all(math.dist(centroid(b["pts"]), r["center"]) > ring_radius for r in rings)]

    def road_clearance(points):
        best = float("inf")
        for edge in edges.values():
            path = edge["path"]
            for p in points:
                for a, b in zip(path, path[1:]):
                    best = min(best, segment_distance(p, a, b) - edge["width"])
            # A road crossing the polygon interior also counts as a conflict.
            for a, b in zip(path, path[1:]):
                if inside(a, points):
                    return -1
        return best

    kept = []
    for b in buildings:
        if road_clearance(b["pts"]) < .4:
            continue   # OSM drawing overlaps the carriageway; skip rather than block the road
        kept.append(b)
    buildings = kept

    # ------------------------------------------------------------ areas
    areas = []
    for way in ways:
        tags = way["tags"]
        kind = None
        if tags.get("leisure") in ("garden", "park") or tags.get("surface") == "grass" or tags.get("garden:type"):
            kind = "garden"
        elif tags.get("leisure") == "pitch":
            kind = "pitch"
        elif tags.get("leisure") in ("stadium", "track"):
            kind = "track"
        elif tags.get("amenity") in ("parking", "parking_space"):
            kind = "parking"
        elif tags.get("amenity") == "bus_station":
            kind = "bus"
        elif tags.get("amenity") == "fountain":
            kind = "fountain"
        elif tags.get("landuse") == "orchard":
            kind = "palms"
        elif tags.get("leisure") == "outdoor_seating" or tags.get("man_made") == "planter":
            kind = "plaza"
        if not kind or len(way["xy"]) < 4 or not inside_fence(centroid(way["xy"])):
            continue
        areas.append({"kind": kind, "pts": [game(p) for p in way["xy"][:-1]]})

    footways = []
    for way in ways:
        tags = way["tags"]
        if tags.get("highway") in FOOT and inside_fence(centroid(way["xy"])):
            footways.append([game(p) for p in douglas_peucker(way["xy"], .4)])

    # The surrounding Najaf neighbourhoods: OSM buildings and streets outside the fence.
    surroundings, streets = [], []
    for way in ways:
        tags = way["tags"]
        if "building" in tags and len(way["xy"]) >= 4 and not inside_fence(centroid(way["xy"])):
            pts = way["xy"][:-1] if math.dist(way["xy"][0], way["xy"][-1]) < .01 else way["xy"]
            if polygon_area(pts) < 15:
                continue
            # The gatehouses straddle the fence; the hand-built Main Gate replaces
            # them. Anything over Kufa Street or the forecourt would block the road.
            if math.dist(centroid(pts), main_gate) < 50 or road_clearance(pts) < .4:
                continue
            levels = tags.get("building:levels")
            surroundings.append({"pts": [game(p) for p in douglas_peucker(pts + [pts[0]], .3)[:-1]],
                                 "levels": int(levels) if levels and levels.isdigit() else (1 if polygon_area(pts) < 120 else 2)})
        highway = tags.get("highway")
        if highway in ("residential", "service", "tertiary", "secondary", "primary", "trunk", "trunk_link", "unclassified",
                       "secondary_link", "tertiary_link", "living_street") and way["id"] not in (487021516, 485569005):
            share = sum(inside_fence(p) for p in way["xy"]) / len(way["xy"])
            if share <= .3:
                half = {"trunk": 7.5, "primary": 7, "secondary": 6, "tertiary": 5}.get(highway, 3.5)
                streets.append({"half": half, "pts": [game(p) for p in douglas_peucker(way["xy"], .8)]})

    walls = []
    for way in ways:
        if way["tags"].get("barrier") == "wall" and inside_fence(centroid(way["xy"])):
            walls.append([game(p) for p in way["xy"]])

    # ------------------------------------------- places: the colleges as stops
    # Every college and landmark gets a stop on the road in front of its
    # entrance; the game's start and destination lists contain only places.
    def outward_normals(pts):
        area = sum(pts[i][0] * pts[(i + 1) % len(pts)][1] - pts[(i + 1) % len(pts)][0] * pts[i][1] for i in range(len(pts)))
        sign = 1 if area > 0 else -1
        normals = []
        for i, a in enumerate(pts):
            b = pts[(i + 1) % len(pts)]
            length = math.dist(a, b) or 1
            normals.append((sign * (b[1] - a[1]) / length, -sign * (b[0] - a[0]) / length))
        return normals

    campus_edges = {pair: e for pair, e in edges.items() if e["width"] != STREET_HALF_WIDTH}

    def nearest_on_roads(p, pool):
        best = None
        for pair, e in pool.items():
            path = e["path"]
            for i in range(1, len(path)):
                q = segment_closest(p, path[i - 1], path[i])
                d = math.dist(p, q)
                if best is None or d < best[0]:
                    best = (d, pair, i, q)
        return best

    def entrance(pts, toward=None):
        """Point in front of the facade that faces a road (or a given point)."""
        normals, centre, best = outward_normals(pts), centroid(pts), None
        for i, a in enumerate(pts):
            b = pts[(i + 1) % len(pts)]
            length = math.dist(a, b)
            if length < 6:
                continue
            mid, n = ((a[0] + b[0]) / 2, (a[1] + b[1]) / 2), normals[i]
            if toward:
                dx, dy = toward[0] - centre[0], toward[1] - centre[1]
                score = -(n[0] * dx + n[1] * dy) / (math.hypot(dx, dy) or 1) - length / 200
            else:
                score = nearest_on_roads((mid[0] + n[0] * 6, mid[1] + n[1] * 6), campus_edges)[0] - length * .15
            if best is None or score < best[0]:
                best = (score, (mid[0] + n[0] * 5, mid[1] + n[1] * 5))
        return best[1] if best else centre

    place_specs = []
    for r in rings:
        a = math.radians(70 + 90)    # main entrance arm, facing the western road and car park
        label = {"csmath": "Computer Science & Math College", "engineering": "Engineering College"}[r["key"]]
        place_specs.append((label, (r["center"][0] + math.cos(a) * 72, r["center"][1] + math.sin(a) * 72), "college"))
    place_label = {"Presidency of the University": "Presidency", "Science Halls & Continuing Education": "Science Halls",
                   "Jabir ibn Hayyan Medical University": "Jabir ibn Hayyan University"}
    order = {"presidency": 0, "college": 1, "library": 2, "deanship": 3, "clinic": 4, "guest": 5, "cafe": 6, "office": 7, "dorm": 8}
    for b in sorted((b for b in buildings if b["name"]), key=lambda b: order.get(b["name"][2], 9)):
        name, _, kind = b["name"]
        if kind in ("dorm", "office") or name in ("Arts Library", "Arts Cafeteria", "Science Cafeteria"):
            continue
        label = place_label.get(name) or (name.replace("College of ", "") + " College" if name.startswith("College of ") else name)
        toward = local(32.0245668, 44.3746682) if b["id"] == 848886711 else None   # the Presidency faces its fountain garden
        place_specs.append((label, entrance(b["pts"], toward), kind))
    dorm = next((b for b in buildings if b["id"] == 848886702), None)
    if dorm:
        place_specs.append(("Student Dormitories", entrance(dorm["pts"]), "dorm"))
    place_specs.append(("Sports Stadium", (-190, 350), "sport"))

    special = {find(key(main_gate)), find(key(forecourt_end))} | {find(key(p)) for p in gate_points}
    places = {}                    # node → place label
    place_points = {}
    for label, point, kind in place_specs:
        hit = nearest_on_roads(point, {pair: e for pair, e in edges.items() if e["width"] != STREET_HALF_WIDTH})
        if not hit or hit[0] > 200:
            continue
        _, pair, i, q = hit
        current = {n for pr in edges for n in pr}
        near = min(current, key=lambda n: math.dist(node_pos[n], q))
        if math.dist(node_pos[near], q) < 16:
            if near in special or near in places:
                continue
            places[near] = label
            place_points[label] = point
            continue
        a, b = pair
        edge = edges.pop(pair)
        path = edge["path"]
        k = key(q)
        node_pos[k] = q
        parent[k] = k
        for end, piece in ((a, path[:i] + [q]), (b, [q] + path[i:])):
            sub = tuple(sorted((end, k)))
            oriented = piece if end == a else piece
            # `piece` runs a→q for the first part and q→b for the second.
            if end == a and sub[0] != a:
                oriented = piece[::-1]
            if end == b and sub[0] != k:
                oriented = piece[::-1]
            edges[sub] = {"path": oriented, "length": polyline_length(oriented), "width": edge["width"]}
        places[k] = label
        place_points[label] = point
    used_nodes = sorted({n for pair in edges for n in pair})

    # ------------------------------------------------------- gates on the fence
    def side_of_campus(p):
        angle = math.degrees(math.atan2(p[1] - 150, p[0])) % 360
        return ["East", "North-East", "North", "North-West", "West", "South-West", "South", "South-East"][int((angle + 22.5) // 45) % 8]

    gates = [{"name": "Main Gate", "pos": main_gate, "kind": "main", "width": 22}]
    gate_nodes = {}
    for p in gate_points:
        node = find(key(p))
        if node in {n for pair in edges for n in pair}:
            label = f"{side_of_campus(p)} Gate"
            gate_nodes[node] = label
            width = max(e["width"] for pair, e in edges.items() if node in pair) * 2 + 4
            gates.append({"name": label, "pos": node_pos[node], "kind": "road", "width": width})
    locked = local(32.0418714, 44.3673331), local(32.0419332, 44.3675021)
    gates.append({"name": "North Service Gate", "pos": centroid(locked), "kind": "locked", "width": 8})
    for g in gates:
        # Gate direction follows the fence.
        best = min(range(len(fence)), key=lambda i: segment_distance(g["pos"], fence[i - 1], fence[i]))
        a, b = fence[best - 1], fence[best]
        g["fenceAngle"] = math.atan2(b[1] - a[1], b[0] - a[0])

    # -------------------------------------------------------------- naming
    # Places keep their own names; other junctions are named after the nearest
    # place ("Science junction"), roundabouts likewise; no city names.
    short = lambda label: label.replace("Computer Science & Math College", "CS & Math").replace(" College", "")
    anchors = [(label, node_pos[node]) for node, label in places.items()] + [("Main Gate", main_gate)]
    for r in roundabouts:
        r["name"] = f"{short(min(anchors, key=lambda l: math.dist(l[1], r['center']))[0])} roundabout"
    eight = ["east", "north-east", "north", "north-west", "west", "south-west", "south", "south-east"]
    names = {}
    for node in used_nodes:
        p = node_pos[node]
        if node == find(key(main_gate)):
            names[node] = "Main Gate"
        elif node == find(key(forecourt_end)):
            names[node] = "Main Gate forecourt"
        elif any(node in pair and edge["width"] == STREET_HALF_WIDTH for pair, edge in edges.items()):
            names[node] = "Kufa Street (west)" if p[0] < forecourt_end[0] else "Kufa Street (east)"
        elif node in gate_nodes:
            names[node] = gate_nodes[node]
        elif node in places:
            names[node] = places[node]
        else:
            ring = next((r for r in roundabouts if any(k in parent and find(k) == node for k in r["keys"])), None)
            if ring:
                bearing = math.degrees(math.atan2(p[1] - ring["center"][1], p[0] - ring["center"][0])) % 360
                names[node] = f"{ring['name']} ({eight[int((bearing + 22.5) // 45) % 8]})"
            else:
                label, where = min(anchors, key=lambda l: math.dist(l[1], p))
                dead_end = sum(node in pair for pair in edges) == 1
                names[node] = (f"{short(label)} junction" if math.dist(where, p) < 260
                               else "North campus road end" if dead_end else "North campus junction")

    # De-duplicate junction names with compass suffixes, then numbers.
    by_name = defaultdict(list)
    for node, label in names.items():
        by_name[label].append(node)
    for label, members in by_name.items():
        if len(members) == 1:
            continue
        anchor = centroid([node_pos[m] for m in members])
        used = set()
        for m in sorted(members, key=lambda m: -math.dist(node_pos[m], anchor)):
            dx, dy = node_pos[m][0] - anchor[0], node_pos[m][1] - anchor[1]
            direction = ("north" if dy > 0 else "south") if abs(dy) > abs(dx) else ("east" if dx > 0 else "west")
            base = label[:-1] + f", {direction})" if label.endswith(")") else f"{label} ({direction})"
            candidate, n = base, 2
            while candidate in used:
                candidate = base[:-1] + f" {n})"
                n += 1
            used.add(candidate)
            names[m] = candidate
    place_names = [places[n] for n in used_nodes if n in places]
    gate_names = ["Main Gate"] + sorted(gate_nodes.values())

    # ----------------------------------------------------------- output
    def norm(p):
        g = game(p)
        return [round(.5 + g[0] / size, 6), round(.5 + g[1] / size, 6)]

    graph_nodes = {names[n]: norm(node_pos[n]) for n in used_nodes}
    roads = []
    for (a, b), edge in sorted(edges.items(), key=lambda item: (names[item[0][0]], names[item[0][1]])):
        path = douglas_peucker(edge["path"], SIMPLIFY)
        roads.append({"a": names[a], "b": names[b], "cost": max(1, round(polyline_length(path))),
                      "halfWidth": edge["width"], "points": [norm(p) for p in path]})

    ring_out = []
    for r in rings:
        ring_out.append({"key": r["key"], "name": r["name"][0], "nameAr": r["name"][1],
                         "center": game(r["center"]), "armAngle": math.radians(70)})

    presidency = next(b for b in buildings if b["id"] == 848886711)
    data = {
        "meta": {
            "title": "University of Kufa — main campus, Najaf",
            "attribution": "Map data © OpenStreetMap contributors, ODbL 1.0. Ring colleges and gate measured from satellite imagery.",
            "origin": {"lat": round(lat0, 7), "lon": round(lon0, 7), "shift": [cx, cy]},
            "units": "metres; x east, z south",
        },
        "size": size,
        "start": "Main Gate",
        "goal": "Computer Science & Math College",
        "places": sorted(place_names, key=lambda n: (0 if n.endswith("College") else 1, n)) + gate_names,
        "junctionRadius": 8,
        "graph": {"nodes": graph_nodes, "roads": roads},
        "fence": [game(p) for p in fence],
        "gates": [{"name": g["name"] or "Gate", "pos": game(g["pos"]), "kind": g["kind"], "width": round(g["width"], 1),
                   "angle": round(-g["fenceAngle"], 4)} for g in gates],
        "mainGate": {"pos": game(main_gate), "angle": round(-gate_axis, 4)},
        "buildings": [{"id": b["id"], "pts": [game(p) for p in b["pts"]], "levels": b["levels"],
                       **({"name": b["name"][0], "nameAr": b["name"][1], "kind": b["name"][2]} if b["name"] else {})}
                      for b in buildings],
        "rings": ring_out,
        "presidency": presidency["id"],
        "areas": areas,
        "footways": footways,
        "walls": walls,
        "surroundings": surroundings,
        "streets": streets,
    }
    assert data["goal"] in graph_nodes and data["start"] in graph_nodes, sorted(graph_nodes)
    assert all(p in graph_nodes for p in data["places"]), data["places"]
    OUT.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")))
    print(f"wrote {OUT.relative_to(ROOT)}: {len(graph_nodes)} junctions, {len(roads)} roads "
          f"({sum(r['cost'] for r in roads) / 1000:.1f} km), {len(buildings)} buildings, "
          f"{len(areas)} areas, {len(footways)} footpaths, {len(gates)} gates, size {size} m; "
          f"{len(surroundings)} neighbourhood buildings, {len(streets)} streets; {len(place_names)} places")


def segment_closest(p, a, b):
    dx, dy = b[0] - a[0], b[1] - a[1]
    length = dx * dx + dy * dy
    t = 0.0 if not length else max(0.0, min(1.0, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / length))
    return (a[0] + t * dx, a[1] + t * dy)


if __name__ == "__main__":
    main()
