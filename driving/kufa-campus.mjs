import * as THREE from './vendor/three.module.min.js';
import { MeshBatch, seededRandom, signTexture } from './materials.mjs';
import { distance, worldGeometry } from './physics.mjs';
import { CollisionWorld } from './walker.mjs';
import { TWO_STOREY, createCampusMaterials } from './campus-materials.mjs';
import { Collector, FLOOR, centroidOf, gableRoof, inflate, insidePolygon, mergeGeometries, outwardNormals, polygonArea, scatterInside, toPoints } from './campus-geometry.mjs';
import { archBand, buildRingCollege, buildMainGate, decoratePresidency, glassDome, addFlag, pointedArchShape } from './kufa-landmarks.mjs';

// The University of Kufa main campus in Najaf at real scale, assembled from
// driving/assets/kufa-campus.json (OpenStreetMap + satellite measurements).

let cached = null;
export async function loadCampusData() {
  cached ||= fetch(new URL('./assets/kufa-campus.json', import.meta.url)).then(response => {
    if (!response.ok) throw new Error(`Campus data returned ${response.status}`);
    return response.json();
  });
  return cached;
}

const RING_TEXT = {
  csmath: {
    signEnglish: 'Faculty of Computer Science and Mathematics', monumentEnglish: 'FACULTY OF COMPUTER SCIENCE & MATHEMATICS',
    est: 'تأسست عام 2008 م  ·  Est. 2008',
  },
  engineering: { signEnglish: 'Faculty of Engineering', monumentEnglish: 'FACULTY OF ENGINEERING' },
};

// Sign colours seen on each college's photographs.
const SIGN_STYLE = {
  arts: { background: '#2d2b29', color: '#efe4cb' },
  medicine: { background: '#1f4f8f', color: '#ffffff' },
  nursing: { background: '#5b3b22', color: '#f3e6c9' },
  pharmacy: { background: '#f4efe4', color: '#1d3f73' },
};

/** Storey bands, bottom up, for each facade style (see the photographs in SOURCES.md). */
export function facadeBands(style, levels) {
  const top = Math.max(1, levels), band = (painter, from, to) => ({ painter, from, to });
  let bands;
  switch (style) {
    case 'arts': bands = [band('brickArch', 0, 1), band('whiteRender', 1, top)]; break;
    case 'pharmacy': bands = [band('brickArch', 0, 1), band('brickSmall', 1, top)]; break;
    case 'medicine': bands = [band('medicine', 0, top)]; break;
    case 'nursing': bands = top >= 3 ? [band('whiteRender', 0, top - 2), band('whiteArcade', top - 2, top)] : [band('whiteRender', 0, top)]; break;
    case 'languages': bands = top % 2 ? [band('brick', 0, 1), band('brickArcade', 1, top)] : [band('brickArcade', 0, top)]; break;
    case 'fortress': bands = [band('fortress', 0, top)]; break;
    case 'science': bands = top > 1 ? [band('science', 0, top - 1), band('scienceTop', top - 1, top)] : [band('science', 0, 1)]; break;
    default: bands = [band(style, 0, top)];
  }
  return bands.filter(b => b.to > b.from);
}

export function buildKufaCampus(data, world, baseMaterials, seal, campusMaterials) {
  const m = campusMaterials || createCampusMaterials(baseMaterials);
  const group = new THREE.Group(); group.name = 'University of Kufa campus';
  const random = seededRandom(2008);
  const collision = new CollisionWorld(24);
  const half = data.size / 2;
  collision.bounds = { minX: -half, maxX: half, minZ: -half, maxZ: half };
  const flags = [];
  const geometry = worldGeometry(world);
  const roads = geometry.unique;
  const nearRoad = (p, pad = 0) => roads.some(r => r.distance(p) < r.halfWidth + pad);
  const minimap = { buildings: [], rings: [], fence: toPoints(data.fence), areas: [] };

  // ------------------------------------------------------------ ground
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(9000, 9000), m.sand);
  ground.rotation.x = -Math.PI / 2; ground.position.y = -.02; ground.receiveShadow = true; group.add(ground);

  // ------------------------------------------------------------- areas
  const areaCollectors = { garden: new Collector(), pitch: new Collector(), track: new Collector(), parking: new Collector(), plaza: new Collector(), fountain: new Collector(), bus: new Collector(), redplaza: new Collector() };
  const areaHeight = { garden: .03, pitch: .04, track: .032, parking: .036, plaza: .046, fountain: .36, bus: .038, redplaza: .047 };
  const busStations = [];
  const rim = new Collector();
  const parkingLots = [];
  const orchards = [];
  for (const area of data.areas) {
    const pts = toPoints(area.pts);
    if (pts.length < 3) continue;
    if (area.kind === 'palms') { orchards.push(pts); continue; }
    areaCollectors[area.kind]?.cap(pts, areaHeight[area.kind], { tile: 6 });
    if (area.kind === 'fountain') {
      rim.prism(pts, 0, .5, { bay: 1, floor: 1 });
      collision.addPolygon(pts);
    }
    if (area.kind === 'parking' && polygonArea(pts) > 60) parkingLots.push(pts);
    if (area.kind === 'bus') busStations.push(pts);
    minimap.areas.push({ kind: area.kind, pts });
  }
  const areaMaterial = { garden: m.campusGrass, pitch: m.turf, track: m.track, parking: m.parkingLot, plaza: m.plazaStone, fountain: m.water, bus: m.parkingLot, redplaza: m.redPaving };
  for (const [kind, collector] of Object.entries(areaCollectors)) if (!collector.empty) group.add(collector.mesh(areaMaterial[kind], { cast: false }));
  if (!rim.empty) group.add(rim.mesh(m.cream));

  // ------------------------------------------------------------- roads
  const asphalt = new MeshBatch(group, m.roadAsphalt), paint = new MeshBatch(group, baseMaterials.white);
  const curb = new MeshBatch(group, m.curb), joints = new MeshBatch(group, m.roadAsphalt, new THREE.CylinderGeometry(1, 1, 1, 28));
  const footway = new MeshBatch(group, m.plazaStone), footJoint = new MeshBatch(group, m.plazaStone, new THREE.CylinderGeometry(1, 1, 1, 12));
  const median = new MeshBatch(group, m.median), sidewalk = new MeshBatch(group, m.sidewalk);
  const strip = (batch, a, b, width, y, height) => batch.add((a.x + b.x) / 2, y, (a.z + b.z) / 2, width, height, distance(a, b), Math.atan2(b.x - a.x, b.z - a.z));
  const offset = (a, b, s, side) => {
    const len = distance(a, b) || 1, dx = (b.x - a.x) / len, dz = (b.z - a.z) / len;
    return { x: a.x + dx * s + dz * side, z: a.z + dz * s - dx * side };
  };
  const nodeRadius = new Map();
  for (const road of roads) for (const name of [road.a, road.b]) nodeRadius.set(name, Math.max(nodeRadius.get(name) || 0, road.halfWidth + 1.5));
  const lampSpots = [], avenueEdges = [];
  for (const road of roads) {
    const pts = road.points, w = road.halfWidth;
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1], b = pts[i], len = distance(a, b);
      if (len < .01) continue;
      strip(asphalt, a, b, w * 2, .03, .06);
      if (i < pts.length - 1) joints.add(b.x, .03, b.z, w, .06, w);
      const trimStart = i === 1 ? geometry.junctionRadius + 2 : 0, trimEnd = i === pts.length - 1 ? geometry.junctionRadius + 2 : 0;
      if (len - trimStart - trimEnd < 1) continue;
      for (const side of [-1, 1]) {
        strip(paint, offset(a, b, trimStart, side * (w - .35)), offset(a, b, len - trimEnd, side * (w - .35)), .14, .07, .01);
        strip(curb, offset(a, b, trimStart, side * (w + .15)), offset(a, b, len - trimEnd, side * (w + .15)), .3, .1, .2);
        // Paved sidewalk behind the kerb, as along the campus roads on the imagery.
        strip(sidewalk, offset(a, b, trimStart, side * (w + 1.45)), offset(a, b, len - trimEnd, side * (w + 1.45)), 2.3, .07, .14);
      }
      if (w >= 12) {
        strip(median, offset(a, b, trimStart, 0), offset(a, b, len - trimEnd, 0), 2.4, .12, .24);
        for (const side of [-1, 1]) for (let d = trimStart; d < len - trimEnd - 3; d += 9) {
          strip(paint, offset(a, b, d, side * 6.2), offset(a, b, d + 3, side * 6.2), .14, .07, .01);
        }
      } else if (w >= 6) {
        for (let d = trimStart; d < len - trimEnd - 3; d += 9) strip(paint, offset(a, b, d, 0), offset(a, b, d + 3, 0), .14, .07, .01);
      }
      // Street lamps every ~32 m on avenues; palms along the verges.
      if (w >= 6) {
        avenueEdges.push({ a, b, len, w, trimStart, trimEnd });
        for (let d = trimStart + 8; d < len - trimEnd - 4; d += 32) for (const side of [-1, 1]) lampSpots.push({ p: offset(a, b, d, side * (w + 1.1)), yaw: Math.atan2(b.x - a.x, b.z - a.z), side });
      }
    }
  }
  for (const [name, radius] of nodeRadius) {
    const p = geometry.positions[name];
    joints.add(p.x, .032, p.z, radius, .064, radius);
  }
  for (const path of data.footways) {
    const pts = toPoints(path);
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1], b = pts[i];
      if (distance(a, b) < .05) continue;
      strip(footway, a, b, 2.2, .055, .05);
      footJoint.add(b.x, .055, b.z, 1.1, .05, 1.1);
    }
  }
  // Neighbourhood streets outside the fence (scenery, not part of the graph).
  for (const street of data.streets) {
    const pts = toPoints(street.pts);
    for (let i = 1; i < pts.length; i++) {
      strip(asphalt, pts[i - 1], pts[i], street.half * 2, .012, .02);
      joints.add(pts[i].x, .012, pts[i].z, street.half, .02, street.half);
    }
  }
  roadDetails();
  [asphalt, paint, curb, joints, footway, footJoint, median, sidewalk].forEach(b => b.flush(false));

  function roadDetails() {
    // Zebra crossings and speed bumps on both approaches to every college stop.
    const bumpsYellow = new MeshBatch(group, m.bumpYellow), bumpsBlack = new MeshBatch(group, m.iron);
    for (const place of data.places || []) {
      const node = geometry.positions[place];
      if (!node || /Gate/.test(place)) continue;
      for (const road of geometry.roads.values()) {
        if (road.a !== place || road.length < 34) continue;
        const w = road.halfWidth;
        for (const [d, kind] of [[geometry.junctionRadius + 3, 'zebra'], [geometry.junctionRadius + 9, 'bump']]) {
          const p = road.at(d), q = road.at(d + 1), len = Math.hypot(q.x - p.x, q.z - p.z) || 1;
          const dir = { x: (q.x - p.x) / len, z: (q.z - p.z) / len }, yaw = Math.atan2(dir.x, dir.z);
          for (let t = -w + .9; t <= w - .9; t += kind === 'zebra' ? 1.1 : .6) {
            const c = { x: p.x + dir.z * t, z: p.z - dir.x * t };
            if (kind === 'zebra') paint.add(c.x, .072, c.z, .55, .012, 3.2, yaw);
            else (Math.round((t + w) / .6) % 2 ? bumpsBlack : bumpsYellow).add(c.x, .07, c.z, .6, .1, .55, yaw);
          }
        }
      }
    }
    bumpsYellow.flush(false); bumpsBlack.flush(false);
  }

  // --------------------------------------------------------- buildings
  // Facades are painted per storey band; each named college has the bands seen
  // on its photographs (facadeBands), the rest use a plain style.
  const walls = {};
  const wallsOf = kind => walls[kind] ||= new Collector();
  const wallMaterial = kind => ({ brick: m.facadeBrick, stone: m.facadeStone, dorm: m.facadeDorm })[kind] || m.facadeOf(kind);
  const parapets = new Collector(), whiteParapets = new Collector(), roofs = new Collector({ colors: true }), houseWalls = new Collector({ colors: true });
  const plinths = new Collector(), contact = new Collector(), soffits = new Collector(), whiteBlocks = new Collector();
  const roofColor = hex => new THREE.Color(hex || '#d2c7ae').multiplyScalar(.72);
  const tanks = new MeshBatch(group, m.tank, new THREE.CylinderGeometry(.62, .62, 1, 14));
  const tanksBlack = new MeshBatch(group, m.tankBlack, new THREE.CylinderGeometry(.62, .62, 1, 14));
  const acUnits = new MeshBatch(group, m.acUnit), bulkheads = new MeshBatch(group, m.cream);
  const canopy = new MeshBatch(group, m.white), doors = new MeshBatch(group, m.darkGlass);
  const merlonsBrick = new MeshBatch(group, m.kufaBrick), merlonsWhite = new MeshBatch(group, m.whitePlaster);
  const towers = new MeshBatch(group, m.kufaBrick, new THREE.CylinderGeometry(1, 1, 1, 24));
  const towerBands = new MeshBatch(group, m.cream, new THREE.CylinderGeometry(1, 1, 1, 24));
  const columns = new MeshBatch(group, m.whitePlaster, new THREE.CylinderGeometry(1, 1, 1, 14));
  const roofClutter = (pts, height, area, houses = false) => {
    const count = Math.min(houses ? 3 : 12, Math.max(1, Math.round(area / (houses ? 90 : 160))));
    for (const p of scatterInside(pts, count, random, 1.4)) {
      const black = random() > .5;
      (black ? tanksBlack : tanks).add(p.x, height + .7, p.z, 1, 1.3, 1);
      if (!houses && random() > .4) acUnits.add(p.x + 1.6, height + .4, p.z, 1.1, .8, .55, random() * Math.PI);
    }
    if (!houses && area > 450) {
      const [p] = scatterInside(pts, 1, random, 4);
      if (p) bulkheads.add(p.x, height + 1.4, p.z, 3.2, 2.8, 3.6);
    }
  };
  /** Crenellations: merlons about every 1.3 m along the parapet top. */
  const crenellate = (pts, y, batch) => pts.forEach((a, i) => {
    const c = pts[(i + 1) % pts.length], length = distance(a, c), count = Math.floor(length / 1.3);
    const yaw = Math.atan2(c.x - a.x, c.z - a.z);
    for (let k = 0; k < count; k++) {
      const t = (k + .5) / count;
      batch.add(a.x + (c.x - a.x) * t, y + .32, a.z + (c.z - a.z) * t, .32, .64, .62, yaw);
    }
  });
  /** Round towers on the main convex corners (College of Jurisprudence). */
  const cornerTowers = (pts, height) => {
    let signed = 0;
    pts.forEach((a, i) => { const c = pts[(i + 1) % pts.length]; signed += a.x * c.z - c.x * a.z; });
    const corners = pts.map((v, i) => {
      const a = pts[(i - 1 + pts.length) % pts.length], c = pts[(i + 1) % pts.length];
      const e1 = { x: v.x - a.x, z: v.z - a.z }, e2 = { x: c.x - v.x, z: c.z - v.z };
      const l1 = Math.hypot(e1.x, e1.z), l2 = Math.hypot(e2.x, e2.z);
      const cross = e1.x * e2.z - e1.z * e2.x, turn = Math.acos(Math.max(-1, Math.min(1, (e1.x * e2.x + e1.z * e2.z) / (l1 * l2 || 1))));
      return { v, turn, ok: l1 > 5 && l2 > 5 && Math.sign(cross) === Math.sign(signed) && turn > .85 };
    }).filter(c => c.ok).sort((p, q) => q.turn - p.turn);
    const placed = [];
    for (const { v } of corners) {
      if (placed.length >= 10 || placed.some(p => distance(p, v) < 14)) continue;
      placed.push(v);
      const r = 2.3, top = height + 2.4;
      towers.add(v.x, top / 2, v.z, r, top, r);
      towerBands.add(v.x, height + .5, v.z, r + .12, .35, r + .12);
      for (let k = 0; k < 10; k++) {
        const a = k / 10 * Math.PI * 2;
        merlonsBrick.add(v.x + Math.cos(a) * (r - .2), top + .32, v.z + Math.sin(a) * (r - .2), .32, .64, .62, Math.PI / 2 - a);
      }
      collision.addCircle(v.x, v.z, r, 10);
    }
  };

  const presidencyId = data.presidency;
  let presidency = null;
  const hallWalls = new Collector(), hallRoofs = new Collector();
  for (const b of data.buildings) {
    const pts = toPoints(b.pts);
    const area = polygonArea(pts), height = b.levels * FLOOR, color = roofColor(b.roof);
    if (b.style === 'hall') {
      // Prefabricated halls: white panel walls under a low gable roof.
      hallWalls.prism(pts, 0, 4.2, { bay: 3.4, floor: 4.2 });
      gableRoof(hallRoofs, pts, 4.2, 1.3);
      contact.skirt(pts, 1.6);
      collision.addPolygon(pts);
      minimap.buildings.push({ pts, name: null, college: false });
      continue;
    }
    const style = b.facade || (b.id === presidencyId ? 'stone'
      : b.kind === 'dorm' ? 'dorm' : b.kind === 'college' || b.kind === 'library' ? (b.id % 3 ? 'brick' : 'stone')
      : (b.id % 4 === 1 ? 'stone' : 'brick'));
    for (const band of facadeBands(style, b.levels)) {
      const tile = TWO_STOREY.has(band.painter) ? 2 * FLOOR : FLOOR;
      wallsOf(band.painter).prism(pts, band.from * FLOOR, band.to * FLOOR, { floor: tile, vOffset: -band.from * FLOOR / tile });
    }
    plinths.prism(inflate(pts, .06), 0, .55, { bay: 2.4, floor: 2.4 });
    contact.skirt(pts, 2.2);
    if (style === 'science') {
      // A deep flat roof slab overhangs the College of Science (photographed).
      const eave = inflate(pts, 1.3);
      parapets.prism(pts, height, height + .55, { floor: FLOOR });
      soffits.prism(eave, height + .55, height + 1.05);
      soffits.cap(eave, height + .55, { down: true });
      roofs.cap(eave, height + 1.05, { tile: 5, color });
      roofClutter(pts, height + .9, area);
    } else {
      (style === 'arts' ? whiteParapets : parapets).prism(pts, height, height + 1, { floor: FLOOR });
      roofs.cap(pts, height + .04, { tile: 5, color });
      roofClutter(pts, height, area);
    }
    if (style === 'arts') crenellate(pts, height + 1, merlonsWhite);
    if (style === 'fortress' || b.kind === 'deanship') crenellate(pts, height + 1, merlonsBrick);
    if (style === 'fortress') cornerTowers(pts, height);
    collision.addPolygon(pts);
    minimap.buildings.push({ pts, name: b.name, college: b.kind === 'college' });
    if (b.id === presidencyId) presidency = { pts, height };
    if (b.kind === 'deanship') {
      // The Engineering Deanship's round hall carries a blue glass dome.
      const anchor = data.rings.find(r => r.key === 'engineering');
      const c = anchor ? { x: anchor.center[0] - 81.2, z: anchor.center[1] - 84 } : centroidOf(pts);
      group.add(glassDome(c.x, c.z, height + .1, 5.6, m));
    }
    if (b.name) signBuilding(b, pts, height, style, color);
  }

  for (const dome of data.domes || []) group.add(glassDome(dome.pos[0], dome.pos[1], dome.levels * FLOOR + .1, dome.radius, m));
  if (!hallWalls.empty) group.add(hallWalls.mesh(m.facadeHall), hallRoofs.mesh(m.hallRoof));
  buildCarports(data.carports || []);

  function buildCarports(list) {
    // Open car-park canopies: a light roof on slender posts; only the posts are solid.
    const posts = new MeshBatch(group, m.metal, new THREE.CylinderGeometry(.07, .09, 1, 8)), roofsBatch = new MeshBatch(group, m.canopyRoof);
    for (const corners of list) {
      const pts = toPoints(corners);
      const e1 = distance(pts[0], pts[1]), e2 = distance(pts[1], pts[2]);
      const [a, b] = e1 >= e2 ? [pts[0], pts[1]] : [pts[1], pts[2]];
      const length = Math.max(e1, e2), width = Math.min(e1, e2), c = centroidOf(pts);
      const dir = { x: (b.x - a.x) / length, z: (b.z - a.z) / length }, yaw = Math.atan2(dir.x, dir.z);
      roofsBatch.add(c.x, 3.3, c.z, width + .6, .12, length + .4, yaw);
      const count = Math.max(2, Math.round(length / 6));
      for (let i = 0; i <= count; i++) for (const side of [-1, 1]) {
        const s = -length / 2 + length * i / count;
        const p = { x: c.x + dir.x * s + dir.z * side * width / 2, z: c.z + dir.z * s - dir.x * side * width / 2 };
        posts.add(p.x, 1.62, p.z, 1, 3.25, 1);
        collision.addCircle(p.x, p.z, .16, 6);
      }
    }
    posts.flush(); roofsBatch.flush();
  }

  function signBuilding(b, pts, height, style, color) {
    // The sign and entrance go on the facade closest to a campus road. The
    // Presidency's front faces its fountain garden, as seen on imagery.
    const normals = outwardNormals(pts), centre = centroidOf(pts);
    const fountain = b.id === presidencyId && minimap.areas.filter(a => a.kind === 'fountain').map(a => centroidOf(a.pts))
      .sort((p, q) => distance(p, centre) - distance(q, centre))[0];
    let best = null;
    pts.forEach((a, i) => {
      const c = pts[(i + 1) % pts.length], length = distance(a, c);
      if (length < (fountain ? 3 : 7)) return;
      const mid = { x: (a.x + c.x) / 2, z: (a.z + c.z) / 2 }, n = normals[i];
      const probe = { x: mid.x + n.x * 6, z: mid.z + n.z * 6 };
      let score = Math.min(...roads.map(r => r.distance(probe))) - length * .15;
      if (fountain) {
        // The facade crossed by the line from the building's centre to the fountain.
        const ex = c.x - a.x, ez = c.z - a.z, dx = fountain.x - centre.x, dz = fountain.z - centre.z;
        const den = dx * ez - dz * ex, t = ((a.x - centre.x) * ez - (a.z - centre.z) * ex) / (den || 1e-9);
        const u = ((a.x - centre.x) * dz - (a.z - centre.z) * dx) / (den || 1e-9);
        score = t > 0 && u >= 0 && u <= 1 ? -1000 + t : 1e6;
      }
      if (!best || score < best.score) best = { score, mid, n, length, a, c };
    });
    if (!best) return;
    const yaw = Math.atan2(best.n.x, best.n.z);
    if (b.id === presidencyId) {
      const decor = decoratePresidency({ mid: best.mid, normal: best.n }, height, centroidOf(pts), m, seal);
      group.add(decor.group, decor.dome); flags.push(...decor.flags);
      return;
    }
    const along = { x: (best.c.x - best.a.x) / best.length, z: (best.c.z - best.a.z) / best.length };
    const at = (d, s = 0) => ({ x: best.mid.x + best.n.x * d + along.x * s, z: best.mid.z + best.n.z * d + along.z * s });
    const box = (d0, d1, s0, s1) => [at(d0, s0), at(d0, s1), at(d1, s1), at(d1, s0)];
    let width = Math.min(best.length * .7, 11), y = b.levels > 1 ? null : FLOOR * .82, d = .14;
    if (style === 'pharmacy') {
      // Two brick towers a storey above the wings flank a white panel with a
      // tall pointed-arch window; the name runs across the top (photographed).
      const top = height + FLOOR;
      for (const side of [-1, 1]) {
        const tower = box(-.3, 3.4, side * 3.2, side * 8.4);
        wallsOf('brickSmall').prism(tower, 0, top);
        parapets.prism(tower, top, top + .8, { floor: FLOOR });
        roofs.cap(tower, top + .04, { tile: 5, color });
        collision.addPolygon(tower);
      }
      const panel = box(-.3, 1.4, -3.2, 3.2);
      whiteBlocks.prism(panel, 0, height + 2.6); whiteBlocks.cap(panel, height + 2.6);
      collision.addPolygon(panel);
      const frame = new THREE.Mesh(new THREE.ShapeGeometry(archBand(4.4, height - .2, 3.6, height - .7)), m.cream);
      const glass = new THREE.Mesh(new THREE.ShapeGeometry(pointedArchShape(3.6, height - .7)), m.blueGlass);
      for (const [mesh, depth] of [[frame, 1.44], [glass, 1.42]]) {
        const p = at(depth); mesh.position.set(p.x, .02, p.z); mesh.rotation.y = yaw; group.add(mesh);
      }
      width = 5.8; y = height + 1.45; d = 1.44;
    } else if (style === 'medicine') {
      // A white porch on four columns with a blue name board on its fascia.
      const slab = at(2.3); canopy.add(slab.x, 4.35, slab.z, 10, .5, 4.6, yaw + Math.PI / 2);
      for (const s of [-4.4, -1.5, 1.5, 4.4]) { const p = at(4.1, s); columns.add(p.x, 2.05, p.z, .3, 4.1, .3); collision.addCircle(p.x, p.z, .3, 8); }
      width = 8.6; y = 4.35; d = 4.62;
    } else if (style === 'fortress') {
      // Three nested white pointed arches around the entrance, the outer one
      // standing furthest out, with a dark recess and doors inside.
      const arches = new THREE.Group(); arches.position.set(best.mid.x, 0, best.mid.z); arches.rotation.y = yaw;
      [[8.6, 9.4, .9], [7.1, 8.2, .6], [5.6, 7.0, .3]].forEach(([w, h, out]) => {
        const mesh = new THREE.Mesh(new THREE.ExtrudeGeometry(archBand(w, h, w - 1.1, h - .75), { depth: .3, bevelEnabled: false }), m.whitePlaster);
        mesh.position.z = out - .3; mesh.castShadow = mesh.receiveShadow = true; arches.add(mesh);
      });
      const recess = new THREE.Mesh(new THREE.ShapeGeometry(pointedArchShape(4.5, 6.25)), m.recess); recess.position.z = .02; arches.add(recess);
      group.add(arches);
      width = 7; y = Math.min(height - .9, 10.2);
    }
    const signHeight = width * .2;
    y ??= Math.min(height - signHeight / 2 - .5, FLOOR * 1.55);
    const signStyle = SIGN_STYLE[style] || { background: '#f2e9d4', color: '#3d311d' };
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(width, signHeight), new THREE.MeshStandardMaterial({
      map: signTexture([b.nameAr, b.name], { width: 1536, height: 280, ...signStyle }), roughness: .55,
    }));
    sign.position.set(best.mid.x + best.n.x * d, y, best.mid.z + best.n.z * d); sign.rotation.y = yaw; sign.name = `sign: ${b.name}`; group.add(sign);
    if (style === 'pharmacy') return;
    let p = at(.06); doors.add(p.x, 1.35, p.z, 2.6, 2.7, .12, yaw + Math.PI / 2);
    if (style !== 'medicine' && style !== 'fortress') {
      p = at(1.2); canopy.add(p.x, 3.25, p.z, 4.6, .25, 2.4, yaw + Math.PI / 2);
      for (const s of [-2, 2]) { p = at(2.2, s); canopy.add(p.x, 1.6, p.z, .25, 3.2, .25); }
    }
    const stepsAt = style === 'medicine' ? 4.6 : .4;
    for (let i = 0; i < 3; i++) { p = at(stepsAt + i * .4); canopy.add(p.x, .07 + i * .07, p.z, 4.2 - i * .3, .14, .4, yaw + Math.PI / 2); }
  }

  // Najaf neighbourhoods around the campus: rendered houses with tinted plaster.
  const tints = ['#efe5d2', '#e6d6bb', '#ddd6c9', '#e9d2b5', '#d8cdb8', '#f1ece2', '#e2c7a8', '#cfd3cf'].map(c => new THREE.Color(c));
  for (const house of data.surroundings) {
    const pts = toPoints(house.pts);
    if (pts.length < 3) continue;
    const height = house.levels * 3.3, area = polygonArea(pts);
    const color = tints[Math.floor(random() * tints.length)];
    houseWalls.prism(pts, 0, height + .9, { bay: 3.4, floor: 3.3, color });
    contact.skirt(pts, 1.6);
    roofs.cap(pts, height + .02, { tile: 5, color: roofColor() });
    if (area > 40) roofClutter(pts, height, area, true);
    collision.addPolygon(pts);
  }
  for (const [style, collector] of Object.entries(walls)) if (!collector.empty) group.add(collector.mesh(wallMaterial(style)));
  group.add(parapets.mesh(m.parapet), roofs.mesh(m.roofTint, { cast: false }), houseWalls.mesh(m.facadeHouse), plinths.mesh(m.plinth));
  for (const [collector, material] of [[whiteParapets, m.whitePlaster], [soffits, m.white], [whiteBlocks, m.whitePlaster]]) if (!collector.empty) group.add(collector.mesh(material));
  [tanks, tanksBlack, acUnits, bulkheads, canopy, doors, merlonsBrick, merlonsWhite, towers, towerBands, columns].forEach(b => b.flush());

  // ------------------------------------------------------ ring colleges
  const ringTrees = [];
  let csmathDoor = null;
  for (const ring of data.rings) {
    const college = buildRingCollege({ ...ring, ...RING_TEXT[ring.key] }, m, seal);
    group.add(college);
    flags.push(...college.userData.flags);
    for (const polygon of college.userData.colliders) {
      collision.addPolygon(polygon);
      if (polygonArea(polygon) > 20) contact.skirt(polygon, 2.2);
    }
    ringTrees.push(...college.userData.trees);
    minimap.rings.push({ center: { x: ring.center[0], z: ring.center[1] }, name: ring.name, key: ring.key, armAngle: ring.armAngle, entrance: college.userData.entrance.angle });
    if (ring.key === 'csmath') csmathDoor = college.userData.entrance.door;
  }
  const csmath = data.rings.find(r => r.key === 'csmath');
  if (csmath) csMathSurroundings(csmath);

  function csMathSurroundings(ring) {
    // Features east of the college measured on imagery: a small roundabout garden
    // and a garden of concrete sun umbrellas; a staff car park to the north-west.
    const c = { x: ring.center[0], z: ring.center[1] };
    const roundabout = new THREE.Mesh(new THREE.CylinderGeometry(4.6, 4.8, .35, 32), m.cream);
    roundabout.position.set(c.x + 50.7, .18, c.z - 15.9); group.add(roundabout);
    const flowerBed = new THREE.Mesh(new THREE.CylinderGeometry(4.2, 4.2, .4, 32), m.hedge); flowerBed.position.set(c.x + 50.7, .25, c.z - 15.9); group.add(flowerBed);
    collision.addCircle(c.x + 50.7, c.z - 15.9, 4.8, 14);
    const pad = new Collector(); pad.cap([{ x: c.x + 58, z: c.z - 26 }, { x: c.x + 90, z: c.z - 26 }, { x: c.x + 90, z: c.z + 30 }, { x: c.x + 58, z: c.z + 30 }], .04, { tile: 6 });
    group.add(pad.mesh(m.campusGrass, { cast: false }));
    const stems = new MeshBatch(group, m.cream, new THREE.CylinderGeometry(.18, .24, 1, 10));
    const shades = new MeshBatch(group, m.white, new THREE.ConeGeometry(1, 1, 16));
    for (let x = 62; x <= 86; x += 8) for (let z = -22; z <= 26; z += 8) {
      stems.add(c.x + x, 1.25, c.z + z, 1, 2.5, 1);
      shades.add(c.x + x, 2.75, c.z + z, 1.6, .6, 1.6);
      collision.addCircle(c.x + x, c.z + z, .3, 6);
    }
    stems.flush(); shades.flush();
    parkingLots.push([{ x: c.x - 104, z: c.z - 58 }, { x: c.x - 70, z: c.z - 58 }, { x: c.x - 70, z: c.z - 34 }, { x: c.x - 104, z: c.z - 34 }]);
    const lot = new Collector(); lot.cap(parkingLots.at(-1), .036, { tile: 6 }); group.add(lot.mesh(m.parkingLot, { cast: false }));
  }

  // --------------------------------------------------------- Main Gate
  const gate = buildMainGate(data.mainGate, m, seal);
  group.add(gate); flags.push(...gate.userData.flags);
  for (const polygon of gate.userData.colliders) {
    collision.addPolygon(polygon);
    if (polygonArea(polygon) > 20) contact.skirt(polygon, 1.8);
  }
  {
    // Forecourt car parks on both sides of the approach, as in the aerial photo.
    const c = Math.cos(-data.mainGate.angle), s = Math.sin(-data.mainGate.angle), [gx, gz] = data.mainGate.pos;
    const toWorld = (x, z) => ({ x: gx + c * x + s * z, z: gz - s * x + c * z });
    for (const side of [-1, 1]) {
      const lot = [[-62, 12], [-24, 12], [-24, 52], [-62, 52]].map(([x, z]) => toWorld(x, side * z));
      parkingLots.push(lot);
      const surface = new Collector(); surface.cap(lot, .036, { tile: 6 }); group.add(surface.mesh(m.parkingLot, { cast: false }));
    }
  }

  { const shadows = contact.mesh(m.contactShadow, { cast: false, receive: false }); shadows.traverse(o => { o.renderOrder = 1; }); group.add(shadows); }

  // ------------------------------------------------------ fence & gates
  buildFence();
  function buildFence() {
    const fence = toPoints(data.fence);
    const gates = data.gates.map(g => ({ ...g, p: { x: g.pos[0], z: g.pos[1] }, half: g.kind === 'main' ? 30 : g.width / 2 + 1.5 }));
    const piers = new MeshBatch(group, m.kufaBrick), caps = new MeshBatch(group, m.cream);
    const base = new MeshBatch(group, m.kufaBrick), rails = new MeshBatch(group, m.railing, new THREE.PlaneGeometry(1, 1));
    const inGate = p => gates.find(g => distance(p, g.p) < g.half);
    for (let i = 0; i < fence.length; i++) {
      const a = fence[i], b = fence[(i + 1) % fence.length], len = distance(a, b);
      if (len < .5) continue;
      const count = Math.max(1, Math.round(len / 3.2)), yaw = Math.atan2(b.x - a.x, b.z - a.z);
      let run = null;
      for (let k = 0; k <= count; k++) {
        const t = k / count, p = { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t };
        const blocked = inGate(p);
        if (!blocked) {
          piers.add(p.x, 1.25, p.z, .5, 2.5, .5, yaw);
          caps.add(p.x, 2.55, p.z, .64, .12, .64, yaw);
        }
        if (k) {
          const q = { x: a.x + (b.x - a.x) * (k - 1) / count, z: a.z + (b.z - a.z) * (k - 1) / count };
          if (!blocked && !inGate(q)) {
            const mid = { x: (p.x + q.x) / 2, z: (p.z + q.z) / 2 }, span = distance(p, q);
            base.add(mid.x, .35, mid.z, .3, .7, span, yaw);
            rails.add(mid.x, 1.5, mid.z, span, 1.7, 1, yaw + Math.PI / 2);
            run ||= q;
          } else if (run) { collision.addSegment(run, q, .2); run = null; }
        }
        if (k === count && run) { collision.addSegment(run, p, .2); run = null; }
      }
    }
    [piers, caps, base].forEach(b => b.flush()); rails.flush(false);
    // Side gates: brick gate piers with lamps, an open sliding gate and a guard booth.
    for (const g of gates) {
      if (g.kind === 'main') continue;
      const along = { x: Math.cos(-g.angle), z: -Math.sin(-g.angle) };
      const inward = [{ x: -along.z, z: along.x }, { x: along.z, z: -along.x }].find(v => insidePolygon({ x: g.p.x + v.x * 20, z: g.p.z + v.z * 20 }, fence)) || { x: 0, z: 1 };
      const yaw = Math.atan2(along.x, along.z);
      for (const side of [-1, 1]) {
        const p = { x: g.p.x + along.x * side * (g.half - .2), z: g.p.z + along.z * side * (g.half - .2) };
        const pier = new THREE.Mesh(new THREE.BoxGeometry(1.3, 3.8, 1.3), m.kufaBrick); pier.position.set(p.x, 1.9, p.z); pier.rotation.y = yaw; pier.castShadow = true; group.add(pier);
        const lamp = new THREE.Mesh(new THREE.SphereGeometry(.32, 12, 8), m.lampGlow); lamp.position.set(p.x, 4.15, p.z); group.add(lamp);
        collision.addCircle(p.x, p.z, .8, 8);
      }
      const panel = new THREE.Mesh(new THREE.PlaneGeometry(g.half * 2 - 1.6, 2.2), m.railing);
      if (g.kind === 'locked') {
        panel.position.set(g.p.x, 1.1, g.p.z);
        collision.addSegment({ x: g.p.x - along.x * g.half, z: g.p.z - along.z * g.half }, { x: g.p.x + along.x * g.half, z: g.p.z + along.z * g.half }, .2);
      } else {
        // Slid open beside the opening, just inside the fence.
        panel.position.set(g.p.x + along.x * (g.half * 2 - .6) + inward.x * .8, 1.1, g.p.z + along.z * (g.half * 2 - .6) + inward.z * .8);
      }
      panel.rotation.y = yaw + Math.PI / 2; group.add(panel);
      const booth = { x: g.p.x + inward.x * 5 + along.x * (g.half + 2.2), z: g.p.z + inward.z * 5 + along.z * (g.half + 2.2) };
      const kiosk = new THREE.Mesh(new THREE.BoxGeometry(2.4, 2.7, 2.4), m.whitePlaster); kiosk.position.set(booth.x, 1.35, booth.z); kiosk.rotation.y = yaw; kiosk.castShadow = true; group.add(kiosk);
      const roof = new THREE.Mesh(new THREE.BoxGeometry(3, .2, 3), m.white); roof.position.set(booth.x, 2.8, booth.z); roof.rotation.y = yaw; group.add(roof);
      collision.addCircle(booth.x, booth.z, 1.6, 8);
      const label = new THREE.Mesh(new THREE.PlaneGeometry(5.2, 1.1), new THREE.MeshStandardMaterial({ map: signTexture(['جامعة الكوفة', g.name.toUpperCase()], { width: 1024, height: 220 }) }));
      label.position.set(g.p.x - inward.x * .7, 4.9, g.p.z - inward.z * .7); label.rotation.y = Math.atan2(-inward.x, -inward.z); group.add(label);
      const beam = new THREE.Mesh(new THREE.BoxGeometry(.3, .35, g.half * 2), m.iron); beam.position.set(g.p.x, 4.4, g.p.z); beam.rotation.y = yaw; group.add(beam);
    }
  }

  // ------------------------------------------------------------ walls
  for (const wall of data.walls) {
    const pts = toPoints(wall);
    const batch = new MeshBatch(group, m.kufaBrick);
    for (let i = 1; i < pts.length; i++) strip(batch, pts[i - 1], pts[i], .3, 1.1, 2.2);
    batch.flush();
    collision.addPolyline(pts, .2);
  }

  // ------------------------------------------------------- parked cars
  const bodies = new MeshBatch(group, m.carPaint), cabins = new MeshBatch(group, m.darkGlass), wheels = new MeshBatch(group, baseMaterials.metal);
  const carColors = ['#f4f4f2', '#f4f4f2', '#d9dcdc', '#9ea4a6', '#25282a', '#f4f4f2', '#b3261e', '#e8b737', '#f4f4f2', '#1f3e6b'];
  let parked = 0;
  for (const lot of parkingLots) {
    // Rows along the lot's longest edge.
    let longest = 0, dir = { x: 1, z: 0 };
    lot.forEach((a, i) => { const b = lot[(i + 1) % lot.length], d = distance(a, b); if (d > longest) { longest = d; dir = { x: (b.x - a.x) / d, z: (b.z - a.z) / d }; } });
    const across = { x: -dir.z, z: dir.x }, yaw = Math.atan2(across.x, across.z);
    const c = centroidOf(lot);
    for (let row = -6; row <= 6; row++) for (let i = -14; i <= 14; i++) {
      if (parked > 520 || random() > .72) continue;
      const p = { x: c.x + dir.x * i * 2.7 + across.x * row * 5.6, z: c.z + dir.z * i * 2.7 + across.z * row * 5.6 };
      if (!insidePolygon(p, lot) || scatterEdge(p, lot) < 2.4 || nearRoad(p, 1.5)) continue;
      const color = carColors[Math.floor(random() * carColors.length)];
      bodies.add(p.x, .7, p.z, 1.8, .75, 4.4, yaw, color);
      const q = { x: p.x + across.x * .25, z: p.z + across.z * .25 };
      cabins.add(q.x, 1.3, q.z, 1.6, .55, 2.3, yaw);
      for (const s of [-1.35, 1.35]) wheels.add(p.x + across.x * s, .34, p.z + across.z * s, 1.84, .62, .62, yaw);
      collision.addBox(p.x, p.z, 1.85, 4.45, yaw);
      parked++;
    }
  }
  [bodies, cabins, wheels].forEach(b => b.flush());

  // --------------------------------------------------- lamps and trees
  const poles = new MeshBatch(group, baseMaterials.metal, new THREE.CylinderGeometry(.08, .13, 1, 8));
  const arms = new MeshBatch(group, baseMaterials.metal), heads = new MeshBatch(group, m.lampGlow);
  for (const { p, yaw, side } of lampSpots) {
    if (nearRoad(p, -.5)) continue;
    poles.add(p.x, 4.5, p.z, 1, 9, 1);
    const arm = { x: p.x - Math.cos(yaw) * side * .9, z: p.z + Math.sin(yaw) * side * .9 };
    arms.add(arm.x, 8.95, arm.z, 1.9, .12, .14, yaw);
    heads.add(arm.x - Math.cos(yaw) * side * .7, 8.85, arm.z + Math.sin(yaw) * side * .7, .9, .12, .4, yaw);
    collision.addCircle(p.x, p.z, .2, 6);
  }
  poles.flush(); arms.flush(); heads.flush(false);

  const buildingPolys = data.buildings.map(b => toPoints(b.pts));
  const clearOfBuildings = (p, pad) => !buildingPolys.some(pts => {
    const c = pts[0];
    return Math.abs(p.x - c.x) < 120 && Math.abs(p.z - c.z) < 120 && (insidePolygon(p, pts) || edgeDistance(p, pts) < pad);
  }) && !minimap.rings.some(r => distance(p, r.center) < 64);
  const palms = [];
  for (const { a, b, len, w, trimStart, trimEnd } of avenueEdges) {
    for (let d = trimStart + 3; d < len - trimEnd - 2; d += 11) for (const side of [-1, 1]) {
      const p = offset(a, b, d, side * (w + 3.4));
      if (w >= 12) palms.push(offset(a, b, d, 0));
      if (!nearRoad(p, 1.2) && clearOfBuildings(p, 2)) palms.push(p);
    }
  }
  for (const pts of orchards) palms.push(...scatterInside(pts, Math.min(160, Math.round(polygonArea(pts) / 60)), random, 2).filter(p => !nearRoad(p, 2)));
  // Trees stand where the satellite imagery shows canopy (see SOURCES.md), plus
  // the courtyard trees of the ring colleges; avenue palms keep their place.
  const palmCells = new Set(palms.map(p => `${Math.round(p.x / 3)}:${Math.round(p.z / 3)}`));
  const nearPalm = p => { for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) if (palmCells.has(`${Math.round(p.x / 3) + i}:${Math.round(p.z / 3) + j}`)) return true; return false; };
  const trees = [...ringTrees.map(p => ({ ...p, size: 6 + random() * 3 }))];
  for (const [x, z, size] of data.trees || []) { const p = { x, z, size }; if (!nearPalm(p)) trees.push(p); }
  // Low desert scrub across the remaining open sand inside the fence.
  const fencePoints = toPoints(data.fence), shrubs = [];
  for (let i = 0; i < 1300; i++) {
    const p = { x: (random() - .5) * 1500 - 20, z: (random() - .5) * 2800 };
    if (insidePolygon(p, fencePoints) && !nearRoad(p, 4) && clearOfBuildings(p, 4)) shrubs.push(p);
  }
  plantPalms(palms); plantTrees(trees); plantShrubs(shrubs);

  function plantPalms(points) {
    // One instance per palm: ten arching fronds merged into a single crown mesh.
    const vertices = [], indices = [];
    for (let i = 0; i <= 6; i++) {
      const t = i / 6, width = Math.sin(t * Math.PI) * .6;
      vertices.push(-width, Math.sin(t * Math.PI) * 1.0 - t * t * 1.7, -t * 4.6, width, Math.sin(t * Math.PI) * 1.0 - t * t * 1.7, -t * 4.6);
      if (i < 6) { const j = i * 2; indices.push(j, j + 1, j + 2, j + 1, j + 3, j + 2); }
    }
    const frond = new THREE.BufferGeometry(); frond.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3)); frond.setIndex(indices); frond.computeVertexNormals();
    const crown = mergeGeometries(Array.from({ length: 10 }, (_, i) => ({ geometry: frond, matrix: new THREE.Matrix4().makeRotationY(i * Math.PI / 5 + (i % 3) * .12) })));
    const veg = { chunk: 240, lod: 560 };
    const trunks = new MeshBatch(group, m.palmTrunk, new THREE.CylinderGeometry(.2, .32, 1, 7), veg);
    const crowns = new MeshBatch(group, m.palmLeaf, crown, veg);
    for (const p of points.slice(0, 1800)) {
      const h = 7 + random() * 4;
      trunks.add(p.x, h / 2, p.z, 1, h, 1);
      crowns.add(p.x, h, p.z, .9 + random() * .25, .9 + random() * .2, .9 + random() * .25, random() * Math.PI * 2);
      collision.addCircle(p.x, p.z, .35, 6);
    }
    trunks.flush(); crowns.flush();
  }

  function plantTrees(points) {
    // One instance per tree: a main crown and three lobes merged (140 triangles).
    const main = new THREE.IcosahedronGeometry(1, 1), lobe = new THREE.IcosahedronGeometry(1, 0);
    const parts = [{ geometry: main, matrix: new THREE.Matrix4().compose(new THREE.Vector3(0, .78, 0), new THREE.Quaternion(), new THREE.Vector3(.28, .3, .28)) }];
    for (let k = 0; k < 3; k++) {
      const a = k * Math.PI * 2 / 3 + .4;
      parts.push({ geometry: lobe, matrix: new THREE.Matrix4().compose(new THREE.Vector3(Math.cos(a) * .18, .66, Math.sin(a) * .18), new THREE.Quaternion(), new THREE.Vector3(.21, .2, .21)) });
    }
    const crown = mergeGeometries(parts); main.dispose(); lobe.dispose();
    const veg = { chunk: 240, lod: 560 };
    const trunks = new MeshBatch(group, m.trunk, new THREE.CylinderGeometry(.18, .32, 1, 6), veg);
    const crowns = new MeshBatch(group, m.leaves, crown, veg);
    const colors = ['#6f8452', '#56703f', '#7e8f5c', '#64794a', '#8a9466'];
    for (const p of points) {
      // Height and crown width follow the canopy size measured on the imagery.
      const h = p.size ? Math.min(11, Math.max(4, p.size * 1.15 + random() * 1.5)) : 5 + random() * 6;
      const w = p.size ? Math.min(14, Math.max(h * .8, p.size * 1.45)) : h, color = colors[Math.floor(random() * colors.length)];
      trunks.add(p.x, h * .3, p.z, 1, h * .6, 1);
      crowns.add(p.x, 0, p.z, w, h, w, random() * 6, color);
      collision.addCircle(p.x, p.z, .3, 6);
    }
    trunks.flush(); crowns.flush();
  }

  function plantShrubs(points) {
    const shrubs = new MeshBatch(group, m.shrub, new THREE.IcosahedronGeometry(1, 0), { chunk: 240, lod: 380 });
    for (const p of points) shrubs.add(p.x, .35, p.z, .9 + random() * .8, .5 + random() * .4, .9 + random() * .8, random() * 6);
    shrubs.flush(false);
  }

  collision.minimap = minimap;
  group.userData = { flags, collision, minimap, busStations, csmath: csmath && { x: csmath.center[0], z: csmath.center[1], armAngle: csmath.armAngle, entrance: minimap.rings.find(r => r.key === 'csmath').entrance, door: csmathDoor } };
  return group;
}

function edgeDistance(p, pts) {
  let best = Infinity;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length], dx = b.x - a.x, dz = b.z - a.z;
    const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.z - a.z) * dz) / (dx * dx + dz * dz || 1)));
    best = Math.min(best, Math.hypot(p.x - a.x - t * dx, p.z - a.z - t * dz));
  }
  return best;
}

const scatterEdge = edgeDistance;

export { addFlag };
