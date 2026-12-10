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
import heapq
import math
import sys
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
# The neighbourhood streets outside the fence join the driving graph up to this
# distance from the fence, so trips can start outside and the searches have a
# larger, realistic network to explore.
OUTSIDE_DRIVABLE = {"residential", "tertiary", "unclassified", "secondary", "primary", "living_street",
                    "tertiary_link", "secondary_link", "primary_link", "trunk_link"}
OUTSIDE_HALF_WIDTH = {"primary": 7.0, "secondary": 6.0, "tertiary": 5.0}   # others 4 m
OUTSIDE_REACH = 650.0
START_SIDES = ("West", "South-West", "North-West")   # the drive starts west of the campus
KUFA_STREET_WAYS = (487021516, 485569005)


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


# ------------------------------------------------------- relation buildings
RELATION_NAMES = {
    "14661096": ("College of Arts", "كلية الآداب", "college"),
    "14661098": ("College of Languages", "كلية اللغات", "college"),
    "14664900": ("Central Library", "المكتبة المركزية", "library"),
}


# Facades and storeys of the colleges, taken from photographs of each building
# (college websites and galleries, see driving/assets/SOURCES.md). The renderer
# paints each facade style; buildings without photographs keep the default.
PHOTO_PROFILES = {
    "College of Arts": ("arts", 2),            # brick arcade below, white upper floor, crenellations
    "Arts Library": ("arts", 2),
    "Arts Cafeteria": ("arts", 1),
    "College of Languages": ("languages", 2),  # white pointed-arch panels between brick piers
    "College of Pharmacy": ("pharmacy", 3),    # brick towers flanking a tall arched entrance
    "College of Medicine": ("medicine", 3),    # white render, dark windows, brick piers, portico
    "College of Nursing": ("nursing", 3),      # white render with tall pointed-arch arcades
    "College of Jurisprudence": ("fortress", 3),  # brick, round corner towers, crenellations
    "College of Science": ("science", 3),      # brick, tall arched windows, round windows, deep roof
    "Science Halls & Continuing Education": ("science", 2),
    "Engineering Deanship": ("languages", 3),  # brick drum with tall white pointed-arch panels
    "Central Library": ("stone", 2),
}


def relation_buildings(local):
    """Building multipolygons from the raw OSM file, outer ways joined into rings."""
    import xml.etree.ElementTree as ET
    root = ET.parse(REF / "osm-campus.osm").getroot()
    nodes = {n.get("id"): (float(n.get("lat")), float(n.get("lon"))) for n in root.iter("node")}
    way_nodes = {w.get("id"): [nd.get("ref") for nd in w.iter("nd")] for w in root.iter("way")}
    result = []
    for relation in root.iter("relation"):
        tags = {t.get("k"): t.get("v") for t in relation.iter("tag")}
        if tags.get("type") != "multipolygon" or "building" not in tags or tags.get("building") == "land":
            continue
        segments = [way_nodes[m.get("ref")][:] for m in relation.iter("member")
                    if m.get("type") == "way" and m.get("role") in ("outer", "") and m.get("ref") in way_nodes]
        if not segments:
            continue
        ring = segments.pop(0)
        while segments:
            for i, seg in enumerate(segments):
                if seg[0] == ring[-1]: ring += seg[1:]
                elif seg[-1] == ring[-1]: ring += seg[::-1][1:]
                elif seg[-1] == ring[0]: ring = seg + ring[1:]
                elif seg[0] == ring[0]: ring = seg[::-1] + ring[1:]
                else: continue
                segments.pop(i)
                break
            else:
                break
        pts = [local(*nodes[n]) for n in ring if n in nodes]
        if len(pts) > 3 and math.dist(pts[0], pts[-1]) < .01:
            pts = pts[:-1]
        if len(pts) < 3:
            continue
        levels = tags.get("building:levels")
        result.append({"id": int(relation.get("id")), "pts": pts, "area": polygon_area(pts),
                       "levels": int(levels) if levels and levels.isdigit() else 2, "name": RELATION_NAMES.get(relation.get("id"))})
    return result


# ------------------------------------------------------------- traced data
def rect(cx, cy, length, width, angle):
    """A rectangle in local metres: `length` along `angle` (degrees from east), `width` across."""
    a = math.radians(angle)
    u, v = (math.cos(a), math.sin(a)), (-math.sin(a), math.cos(a))
    return [(cx + u[0] * su * length / 2 + v[0] * sv * width / 2, cy + u[1] * su * length / 2 + v[1] * sv * width / 2)
            for su, sv in ((-1, -1), (1, -1), (1, 1), (-1, 1))]


def arts_block(u0, u1, v0, v1):
    """A block of the College of Arts in its 19°-rotated frame."""
    a = math.radians(19)
    cu, cv = (u0 + u1) / 2, (v0 + v1) / 2
    return (cu * math.cos(a) - cv * math.sin(a), cu * math.sin(a) + cv * math.cos(a), u1 - u0, v1 - v0, 19)


def hall_row():
    """Fourteen prefab halls in seven pairs north of the Presidency, perpendicular to the road."""
    start, end = (7.5, 121.25), (115, 167.5)
    road = math.radians(23.6)
    halls = []
    for k in range(7):
        cx, cy = start[0] + (end[0] - start[0]) * k / 6, start[1] + (end[1] - start[1]) * k / 6
        for side in (-1, 1):
            halls.append({"kind": "hall", "rect": (cx + math.cos(road) * side * 3.35, cy + math.sin(road) * side * 3.35, 36, 6.4, 23.6 + 90), "levels": 1})
    return halls


A = arts_block
TRACED = [
    # The long annex of the College of Languages by the road (t1); OSM lacks it.
    {"kind": "building", "rect": (-40, 262, 44, 8, -61.5), "levels": 1},
    *hall_row(),                                                        # t2
    {"kind": "hall", "rect": (-57, -344.5, 40, 7.5, -73.8)},           # t3: long sheds by the west road
    {"kind": "hall", "rect": (-43, -343.75, 48, 6.5, -73.8)},
    {"kind": "carport", "rect": (197.5, -427.5, 49, 6.5, 16)},        # t4: Medicine college car park
    {"kind": "carport", "rect": (182, -412.5, 32, 3.5, 13)},
    {"kind": "hall", "rect": (212.5, -442.5, 27.5, 7, -60)},
    {"kind": "hall", "rect": (226, -435, 27, 6, -60)},
    {"kind": "hall", "rect": (237.5, -498.75, 28.5, 7, -74.7)},
    {"kind": "hall", "rect": (252, -494, 27, 6, -74.7)},
    {"kind": "hall", "rect": (38, -196.75, 37.5, 10, 25.7)},           # t5: east of the Pharmacy college
    {"kind": "hall", "rect": (71, -183, 35, 8.5, 21)},
    {"kind": "building", "rect": (-9, -215, 6, 6, 20)},
    {"kind": "building", "rect": (-20, -225, 6, 6, 20)},
    {"kind": "building", "rect": (97, -265, 12, 8, 20)},
    {"kind": "building", "rect": (81, -285, 18, 8, -70)},
    {"kind": "carport", "rect": (-228, 203.75, 47.6, 8, 23)},          # t6a: west of the College of Science
    {"kind": "carport", "rect": (-213.75, 183.75, 61, 7.5, 19)},
    {"kind": "building", "rect": (-197, 226, 24, 6, 12)},
    {"kind": "building", "rect": (-192.5, 195, 15, 7, -71)},
    {"kind": "hall", "rect": (-305, -25, 21, 9, -62)},                 # t6b
    {"kind": "hall", "rect": (-295.5, -50, 20, 9, -62)},
    {"kind": "hall", "rect": (-277.5, -27.5, 43, 10, -67.9)},
    {"kind": "building", "rect": (-260, -102, 8, 8, 20)},
    {"kind": "building", "rect": (-247, -97, 8, 8, 20)},
    {"kind": "building", "pts": [(-281.25, 367.5), (-230, 381.25), (-206.25, 327.5), (-250, 311.25)], "levels": 2},   # t7: large hall
    {"kind": "carport", "rect": (-270.75, 454.25, 44.6, 8, -78.7)},    # t7: bus sheds
    {"kind": "carport", "rect": (-258, 452, 52, 7, -78.7)},
    {"kind": "building", "rect": (-283, 441, 22, 8, -78.7)},
    {"kind": "building", "rect": (-272, 426, 18, 7, 11.3)},
    {"kind": "building", "rect": (-358.75, 377.5, 52.5, 8, -64.6)},
    # t8: new colleges in the north cluster.
    {"kind": "college", "levels": 3, "pts": [(-172.5, 1113.75), (-157.5, 1112.5), (-156.25, 1090), (-151.25, 1065), (-152.5, 1055),
                                              (-167.5, 1055), (-171.25, 1077.5), (-180, 1097.5), (-175, 1110)]},
    {"kind": "college", "levels": 3, "pts": [(-130, 1113.75), (-113.75, 1111.25), (-120, 1092.5), (-130, 1077.5), (-131.25, 1055),
                                              (-145, 1056.25), (-146.25, 1072.5), (-137.5, 1092.5), (-132.5, 1110)]},
    {"kind": "college", "levels": 3, "pts": [(-97.5, 1093.75), (-73.75, 1086.25), (-87.5, 1062.5), (-102.5, 1042.5), (-116.25, 1047.5),
                                              (-112.5, 1065), (-102.5, 1085)]},
    {"kind": "college", "levels": 2, "pts": [(-160, 1053.75), (-131.25, 1052.5), (-133.75, 1033.75), (-157.5, 1035)]},
]
DOMES = [
    {"pos": (51.25, 306.25), "radius": 5.5, "levels": 2},     # College of Arts, centre of the cross plan
    {"pos": (-11.25, 277.5), "radius": 4.5, "levels": 2},     # College of Languages
]


def circle(cx, cy, r, n=32):
    return [(cx + math.cos(i / n * math.tau) * r, cy + math.sin(i / n * math.tau) * r) for i in range(n)]


def hall_parking():
    road, start = math.radians(23.6), (7.5, 78.75)
    u, v = (math.cos(road), math.sin(road)), (-math.sin(road), math.cos(road))
    at = (lambda s, d: (start[0] + u[0] * s + v[0] * d, start[1] + u[1] * s + v[1] * d))
    return [at(-8, 8), at(125, 8), at(125, 20), at(-8, 20)]


TRACED_AREAS = [
    ("plaza", circle(124.5, -5.5, 23)),                                                       # Presidency forecourt
    ("redplaza", [(120, -485), (200, -455), (220, -495), (212.5, -530), (140, -530)]),        # Medicine college paving
    ("parking", [(165, -415), (220, -400), (223.75, -420), (172.5, -441)]),
    ("parking", hall_parking()),
    ("parking", [(-248.75, 197.5), (-207.5, 215), (-200, 195), (-241.25, 180)]),
]


def imagery_trees(fence, buildings, rings, edges, areas, game, carports, cap=9000):
    """Trees detected on imagery, filtered against the built model and thinned for rendering."""
    source = REF / "trees-from-imagery.json"
    if not source.exists():
        return []
    cell = 12.0
    grid = defaultdict(list)

    def index(poly, tag):
        xs, ys = [p[0] for p in poly], [p[1] for p in poly]
        for gx in range(int(min(xs) // cell) - 1, int(max(xs) // cell) + 2):
            for gy in range(int(min(ys) // cell) - 1, int(max(ys) // cell) + 2):
                grid[(gx, gy)].append((tag, poly))

    for b in buildings:
        index(b["pts"], "solid")
    for pts in carports:
        index(pts, "solid")
    for a in areas:
        if a["kind"] in ("pitch", "track", "fountain", "parking", "bus", "palms", "redplaza"):
            # areas are already in game coordinates; convert back to local for the test.
            index([to_local(game, p) for p in a["pts"]], "area")
    segments = defaultdict(list)
    for edge in edges.values():
        path = edge["path"]
        for a, b in zip(path, path[1:]):
            for gx in range(int(min(a[0], b[0]) // cell) - 1, int(max(a[0], b[0]) // cell) + 2):
                for gy in range(int(min(a[1], b[1]) // cell) - 1, int(max(a[1], b[1]) // cell) + 2):
                    segments[(gx, gy)].append((a, b, edge["width"]))
    fence_box = (min(p[0] for p in fence) - 120, max(p[0] for p in fence) + 120, min(p[1] for p in fence) - 120, max(p[1] for p in fence) + 120)
    detections = json.loads(source.read_text())["trees"]
    kept, taken = [], set()
    for x, y, size in sorted(detections, key=lambda t: -t[2]):
        if not (fence_box[0] < x < fence_box[1] and fence_box[2] < y < fence_box[3]):
            continue
        if any(math.dist((x, y), r["center"]) < 64 for r in rings):
            continue
        key = (int(x // cell), int(y // cell))
        blocked = False
        for tag, poly in grid.get(key, ()):
            if inside((x, y), poly) or (tag == "solid" and min(segment_distance((x, y), poly[i - 1], poly[i]) for i in range(len(poly))) < 1.8):
                blocked = True
                break
        if blocked or any(segment_distance((x, y), a, b) < w + 1.6 for a, b, w in segments.get(key, ())):
            continue
        # Thin dense canopy to one tree per ~4.6 m cell for rendering.
        slot = (int(x // 4.6), int(y // 4.6))
        if slot in taken:
            continue
        taken.add(slot)
        g = game((x, y))
        kept.append([g[0], g[1], size])
    if len(kept) > cap:
        # Spread the budget evenly over the campus rather than keeping only the largest.
        step = len(kept) / cap
        kept = [kept[int(i * step)] for i in range(cap)]
    print(f"imagery trees: {len(detections)} detected, kept {len(kept)}")
    return kept


def to_local(game, p):
    """Inverse of game(): game metres (x east, z south) back to local (east, north)."""
    origin = game((0, 0))
    return (p[0] - origin[0], origin[1] - p[1])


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
    def fence_distance(p):
        return 0.0 if inside_fence(p) else min(segment_distance(p, fence[i - 1], fence[i]) for i in range(len(fence)))

    road_ways, outside_ways = [], []
    for way in ways:
        tags = way["tags"]
        highway = tags.get("highway")
        if highway in OUTSIDE_DRIVABLE and way["id"] not in KUFA_STREET_WAYS:
            share = sum(inside_fence(p) for p in way["xy"]) / len(way["xy"])
            if share <= .3 and any(fence_distance(p) < OUTSIDE_REACH for p in way["xy"]):
                outside_ways.append(way)
                continue
        if highway not in DRIVABLE or tags.get("service") == "parking_aisle":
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
    street = [p for p in street if fence_distance(p) < OUTSIDE_REACH]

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

    def outside_runs(points):
        """Runs of a polyline that lie outside the fence and within reach of it."""
        runs, current = [], []
        for p in points:
            if not inside_fence(p) and fence_distance(p) < OUTSIDE_REACH:
                current.append(p)
            else:
                if len(current) >= 2:
                    runs.append(current)
                current = []
        if len(current) >= 2:
            runs.append(current)
        return runs

    for way in road_ways:
        width = AVENUE_HALF_WIDTH if way["id"] in (47762003, 443216865, 443216867, 443216868, 531339153, 531338782) else SERVICE_HALF_WIDTH
        # Clip at the fence: a crossing becomes a gate. The road carries on
        # outside the gate into the neighbourhood streets.
        pieces, outside, current, beyond = [], [], [], []
        for i, p in enumerate(way["xy"]):
            p_in = inside_fence(p)
            if i:
                q = way["xy"][i - 1]
                if p_in != inside_fence(q):
                    hit = fence_hit(q, p)
                    gate_points.append(hit)
                    if p_in:
                        current = [hit]
                        beyond.append(hit); outside.append(beyond); beyond = []
                    else:
                        current.append(hit)
                        pieces.append(current)
                        current = []
                        beyond = [hit]
            if p_in:
                current.append(p)
            elif fence_distance(p) < OUTSIDE_REACH:
                beyond.append(p)
        if len(current) >= 2:
            pieces.append(current)
        if len(beyond) >= 2:
            outside.append(beyond)
        roundabout = way["tags"].get("junction") == "roundabout" or (math.dist(way["xy"][0], way["xy"][-1]) < .01 and polyline_length(way["xy"]) < 200)
        for piece in pieces:
            polylines.append((piece, max(width, ROUNDABOUT_HALF_WIDTH) if roundabout else width, roundabout))
        for piece in outside:
            if len(piece) >= 2 and polyline_length(piece) > 1:
                polylines.append((piece, width, False))
    # Neighbourhood streets outside the fence.
    graph_street_ids = set()
    for way in outside_ways:
        width = OUTSIDE_HALF_WIDTH.get(way["tags"]["highway"], 4.0)
        runs = outside_runs(way["xy"])
        if runs and sum(len(r) for r in runs) == len(way["xy"]):
            graph_street_ids.add(way["id"])
        for run in runs:
            polylines.append((run, width, False))
    # The extract does not always share a vertex where outside streets meet:
    # insert a junction where two of them cross, and join a dead end that stops
    # within a few metres of another road.
    outside_lines = [points for points, *_ in polylines if not all(inside_fence(p) for p in points)]
    # The extract's Kufa Street stops 240 m west of the forecourt; the street runs on
    # west to the dual-carriageway road along the west fence. Carry its centre line
    # on (up to 400 m) to that road, so the west neighbourhood reaches the Main Gate
    # outside the fence.
    west = 0 if street[0][0] < street[-1][0] else -1
    end, inner = street[west], street[1 if west == 0 else -2]
    length = math.dist(end, inner) or 1
    ray = (end[0] + (end[0] - inner[0]) / length * 400, end[1] + (end[1] - inner[1]) / length * 400)
    meets = [hit for line in outside_lines for u, v in zip(line, line[1:]) for hit in [segment_intersection(end, ray, u, v)] if hit]
    if meets:
        joint = min(meets, key=lambda h: h[1])[0]
        street.insert(0, joint) if west == 0 else street.append(joint)
    heal_streets(outside_lines + [street])
    # Side streets meet Kufa Street (drawn as one centre line): snap their
    # vertices that reach a carriageway onto the centre line, as junctions.
    joins = []
    for points, *_ in polylines:
        for i, p in enumerate(points):
            q, a, b = min(((segment_closest(p, a, b), a, b) for a, b in zip(street, street[1:])), key=lambda c: math.dist(p, c[0]))
            if math.dist(p, q) < 22 and fence_distance(q) < OUTSIDE_REACH:
                points[i] = q
                joins.append(q)
    for q in joins:
        for i, (a, b) in enumerate(zip(street, street[1:])):
            if segment_distance(q, a, b) < .01 and q not in (a, b):
                street.insert(i + 1, q)
                break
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
    for q in joins:
        uses[key(q)] += 2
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
    # The world grows to hold the neighbourhood streets.
    span = max(abs(c) for e in edges.values() for p in e["path"] for c in game(p))
    size = max(size, math.ceil((2 * span + 300) / 100) * 100)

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

    # Buildings mapped as multipolygon relations (outer rings joined): the College
    # of Arts, the College of Languages, the Central Library and others.
    for rel in relation_buildings(local):
        centre = centroid(rel["pts"])
        if not inside_fence(centre) or any(math.dist(centre, r) < 70 for r in ((-192.75, 676.1), (-192.5, 559.0))):
            continue
        buildings = [b for b in buildings if not inside(centroid(b["pts"]), rel["pts"])]
        buildings.append(rel)

    # Buildings and carports missing from OSM, traced on 0.25 m satellite imagery.
    carports = []
    for index, t in enumerate(TRACED):
        pts = t.get("pts") or rect(*t["rect"])
        if t["kind"] == "carport":
            carports.append(pts)
            continue
        centre = centroid(pts)
        if any(inside(centre, b["pts"]) for b in buildings):
            continue
        # OSM slivers inside a traced complex are replaced by it.
        buildings = [b for b in buildings if not inside(centroid(b["pts"]), pts)]
        buildings.append({"id": 9_000_000_000 + index, "pts": pts, "area": polygon_area(pts), "levels": t.get("levels", 1),
                          "name": t.get("name"), "kind": t["kind"]})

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

    for kind, pts in TRACED_AREAS:
        areas.append({"kind": kind, "pts": [game(p) for p in pts]})

    footways = []
    for way in ways:
        tags = way["tags"]
        if tags.get("highway") in FOOT and inside_fence(centroid(way["xy"])):
            footways.append([game(p) for p in douglas_peucker(way["xy"], .4)])

    # Trees where the imagery shows canopy, kept off buildings, roads, fields and car parks.
    trees = imagery_trees(fence, buildings, rings, edges, areas, game, carports)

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
                       "secondary_link", "tertiary_link", "living_street") and way["id"] not in (487021516, 485569005) \
                and way["id"] not in graph_street_ids:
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
        a = math.radians(200)        # main entrance through the ring, facing the western road
        label = {"csmath": "Computer Science & Math College", "engineering": "Engineering College"}[r["key"]]
        place_specs.append((label, (r["center"][0] + math.cos(a) * 70, r["center"][1] + math.sin(a) * 70), "college"))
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
            # Kufa Street junctions are named by their distance from the Main Gate forecourt.
            along = lambda q: min(((sum(math.dist(u, v) for u, v in zip(street[:i + 1], street[1:i + 1])) + math.dist(street[i], segment_closest(q, street[i], street[i + 1])),
                                    segment_distance(q, street[i], street[i + 1])) for i in range(len(street) - 1)), key=lambda c: c[1])[0]
            metres = along(p) - along(forecourt_end)
            side = "east" if p[0] > forecourt_end[0] else "west"
            ends = sum(node in pair for pair in edges) == 1
            names[node] = f"Kufa Street ({side} end)" if ends else f"Kufa Street, {int(round(abs(metres), -1))} m {side}"
        elif not inside_fence(p) and node not in gate_nodes:
            names[node] = None             # neighbourhood junction: numbered below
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

    # Neighbourhood junctions: by side of the campus, numbered outward.
    centre = centroid(fence)
    for sector in {side_of_campus(node_pos[n]) for n, label in names.items() if label is None}:
        members = sorted((n for n, label in names.items() if label is None and side_of_campus(node_pos[n]) == sector),
                         key=lambda n: math.dist(node_pos[n], centre))
        for k, n in enumerate(members, 1):
            names[n] = f"{sector} neighbourhood {'road end' if sum(n in pair for pair in edges) == 1 else 'junction'} {k}"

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

    # The drive starts outside the university, at the point farthest by road from
    # the goal, so the four algorithms' routes differ as much as the campus allows.
    goal_name = "Computer Science & Math College"
    links = {}
    for r in roads:
        links.setdefault(r["a"], {})[r["b"]] = r["cost"]
        links.setdefault(r["b"], {})[r["a"]] = r["cost"]
    by_road, queue = {goal_name: 0}, [(0, goal_name)]
    while queue:
        d, n = heapq.heappop(queue)
        if d > by_road[n]:
            continue
        for m, w in links[n].items():
            if d + w < by_road.get(m, float("inf")):
                by_road[m] = d + w
                heapq.heappush(queue, (d + w, m))
    outside = sorted((names[n] for n in used_nodes if not inside_fence(node_pos[n])
                      and names[n] not in gate_names and names[n] not in place_names), key=lambda n: -by_road[n])
    start_name = outside[0]
    # Start choices outside: the farthest point on each side, the ends of Kufa
    # Street and the Main Gate forecourt.
    by_label = {names[n]: n for n in used_nodes}
    farthest_per_side = {}
    for label in outside:
        farthest_per_side.setdefault(side_of_campus(node_pos[by_label[label]]), label)
    outside = sorted({*farthest_per_side.values(), *(l for l in outside if l.endswith(" end)") or l == "Main Gate forecourt")},
                     key=lambda n: -by_road[n])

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
        "start": start_name,
        "goal": goal_name,
        "places": sorted(place_names, key=lambda n: (0 if n.endswith("College") else 1, n)) + gate_names + outside,
        "junctionRadius": 8,
        "graph": {"nodes": graph_nodes, "roads": roads},
        "fence": [game(p) for p in fence],
        "gates": [{"name": g["name"] or "Gate", "pos": game(g["pos"]), "kind": g["kind"], "width": round(g["width"], 1),
                   "angle": round(-g["fenceAngle"], 4)} for g in gates],
        "mainGate": {"pos": game(main_gate), "angle": round(-gate_axis, 4)},
        "buildings": [{"id": b["id"], "pts": [game(p) for p in b["pts"]], "levels": b["levels"],
                       **({"name": b["name"][0], "nameAr": b["name"][1], "kind": b["name"][2]} if b["name"] else {}),
                       **({"style": b["kind"]} if b.get("kind") in ("hall", "building") else {})}
                      for b in buildings],
        "rings": ring_out,
        "presidency": presidency["id"],
        "areas": areas,
        "footways": footways,
        "walls": walls,
        "carports": [[game(p) for p in pts] for pts in carports],
        "trees": trees,
        "domes": [{"pos": game(d["pos"]), "radius": d["radius"], "levels": d["levels"]} for d in DOMES],
        "surroundings": surroundings,
        "streets": streets,
    }
    roofs = json.loads((REF / "roof-colours.json").read_text())["roofs"]
    for b, out in zip(buildings, data["buildings"]):
        if str(b["id"]) in roofs:
            out["roof"] = roofs[str(b["id"])]
        profile = PHOTO_PROFILES.get(out.get("name"))
        if profile:
            out["facade"], out["levels"] = profile
    assert data["goal"] in graph_nodes and data["start"] in graph_nodes, sorted(graph_nodes)
    assert all(p in graph_nodes for p in data["places"]), data["places"]
    OUT.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")))
    # The start, in the neighbourhood west of the campus (from where you can drive
    # in through the West Gate or round to the Main Gate): the point where the four
    # algorithms' routes have the most different lengths (at most three: A* and UCS
    # are both optimal), most clearly apart (in 50 m steps), and then the farthest.
    # Uses the project's own searches.
    sys.path.insert(0, str(ROOT))
    from driving_server import benchmark as _benchmark
    import driving_server
    from environment import create_kufa_environment
    env = create_kufa_environment()
    driving_server.benchmark = lambda *a, **k: dict.fromkeys(driving_server.ALGORITHMS, 0.0)   # routes only
    candidates = [names[n] for n in used_nodes if not inside_fence(node_pos[n]) and names[n] not in gate_names
                  and side_of_campus(node_pos[n]) in START_SIDES]

    def variety(name):
        lengths = sorted({r["cost"] for r in driving_server.search_results(env, name, goal_name)})
        return len(lengths), round(min((b - a for a, b in zip(lengths, lengths[1:])), default=0) / 50)
    variety = {n: variety(n) for n in candidates}
    driving_server.benchmark = _benchmark
    start_name = max(candidates, key=lambda n: (*variety[n], by_road[n]))
    data["start"] = start_name
    if start_name not in data["places"]:
        data["places"].insert(len(data["places"]) - len(outside), start_name)
    OUT.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")))
    print(f"start: {start_name} ({by_road[start_name]} m from {goal_name}, {variety[start_name][0]} different route lengths)")
    print(f"wrote {OUT.relative_to(ROOT)}: {len(graph_nodes)} junctions, {len(roads)} roads "
          f"({sum(r['cost'] for r in roads) / 1000:.1f} km), {len(buildings)} buildings, "
          f"{len(areas)} areas, {len(footways)} footpaths, {len(gates)} gates, size {size} m; "
          f"{len(surroundings)} neighbourhood buildings, {len(streets)} streets; {len(place_names)} places; "
          f"{len(carports)} carports, {len(trees)} imagery trees")


def heal_streets(lines, reach=25.0):
    """Insert shared vertices where polylines cross, and snap dangling ends onto a
    nearby road (in place). Lines are lists of (x, y) points."""
    def insert(line, q):
        best = min(range(len(line) - 1), key=lambda i: segment_distance(q, line[i], line[i + 1]))
        if all(math.dist(q, p) > .01 for p in line):
            line.insert(best + 1, q)
    # Crossings.
    found = []
    for i, a in enumerate(lines):
        for j in range(i + 1, len(lines)):
            b = lines[j]
            for u, v in zip(a, a[1:]):
                for w, z in zip(b, b[1:]):
                    hit = segment_intersection(u, v, w, z)
                    if hit and min(math.dist(hit[0], e) for e in (u, v, w, z)) > .5:
                        found.append((i, j, hit[0]))
    for i, j, q in found:
        insert(lines[i], q)
        insert(lines[j], q)
    # Dangling ends.
    ends = {}
    for line in lines:
        for e in (line[0], line[-1]):
            ends[(round(e[0], 2), round(e[1], 2))] = ends.get((round(e[0], 2), round(e[1], 2)), 0) + 1
    for i, line in enumerate(lines):
        for at in (0, -1):
            e = line[at]
            shared = sum(1 for other in lines for p in other if math.dist(p, e) < .01)
            if shared > 1:
                continue
            best = None
            for j, other in enumerate(lines):
                if j == i:
                    continue
                for u, v in zip(other, other[1:]):
                    q = segment_closest(e, u, v)
                    d = math.dist(e, q)
                    if d < reach and (best is None or d < best[0]):
                        best = (d, j, q)
            if not best:
                # Nothing close: carry the road straight on (up to 60 m) to the next road it meets.
                inner = line[1] if at == 0 else line[-2]
                length = math.dist(inner, e) or 1
                ray = (e[0] + (e[0] - inner[0]) / length * 60, e[1] + (e[1] - inner[1]) / length * 60)
                for j, other in enumerate(lines):
                    if j == i:
                        continue
                    for u, v in zip(other, other[1:]):
                        hit = segment_intersection(e, ray, u, v)
                        if hit and (best is None or hit[1] < best[0]):
                            best = (hit[1], j, hit[0])
            if best:
                _, j, q = best
                insert(lines[j], q)
                if at == 0:
                    line.insert(0, q)
                else:
                    line.append(q)


def segment_closest(p, a, b):
    dx, dy = b[0] - a[0], b[1] - a[1]
    length = dx * dx + dy * dy
    t = 0.0 if not length else max(0.0, min(1.0, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / length))
    return (a[0] + t * dx, a[1] + t * dy)


if __name__ == "__main__":
    main()
