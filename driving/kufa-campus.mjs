import * as THREE from './vendor/three.module.min.js';
import { MeshBatch, seededRandom, signTexture } from './materials.mjs';
import { distance, worldGeometry } from './physics.mjs';
import { CollisionWorld } from './walker.mjs';
import { createCampusMaterials } from './campus-materials.mjs';
import { Collector, FLOOR, centroidOf, inflate, insidePolygon, mergeGeometries, outwardNormals, polygonArea, scatterInside, toPoints } from './campus-geometry.mjs';
import { buildRingCollege, buildMainGate, decoratePresidency, glassDome, addFlag } from './kufa-landmarks.mjs';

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
  const areaCollectors = { garden: new Collector(), pitch: new Collector(), track: new Collector(), parking: new Collector(), plaza: new Collector(), fountain: new Collector(), bus: new Collector() };
  const areaHeight = { garden: .03, pitch: .04, track: .032, parking: .036, plaza: .046, fountain: .36, bus: .038 };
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
  const areaMaterial = { garden: m.campusGrass, pitch: m.turf, track: m.track, parking: m.parkingLot, plaza: m.plazaStone, fountain: m.water, bus: m.parkingLot };
  for (const [kind, collector] of Object.entries(areaCollectors)) if (!collector.empty) group.add(collector.mesh(areaMaterial[kind], { cast: false }));
  if (!rim.empty) group.add(rim.mesh(m.cream));

  // ------------------------------------------------------------- roads
  const asphalt = new MeshBatch(group, m.roadAsphalt), paint = new MeshBatch(group, baseMaterials.white);
  const curb = new MeshBatch(group, m.curb), joints = new MeshBatch(group, m.roadAsphalt, new THREE.CylinderGeometry(1, 1, 1, 28));
  const footway = new MeshBatch(group, m.plazaStone), footJoint = new MeshBatch(group, m.plazaStone, new THREE.CylinderGeometry(1, 1, 1, 12));
  const median = new MeshBatch(group, m.median);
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
  [asphalt, paint, curb, joints, footway, footJoint, median].forEach(b => b.flush(false));

  // --------------------------------------------------------- buildings
  const walls = { brick: new Collector(), stone: new Collector(), dorm: new Collector() };
  const wallMaterial = { brick: m.facadeBrick, stone: m.facadeStone, dorm: m.facadeDorm };
  const parapets = new Collector(), roofs = new Collector(), houseWalls = new Collector({ colors: true });
  const plinths = new Collector(), contact = new Collector();
  const tanks = new MeshBatch(group, m.tank, new THREE.CylinderGeometry(.62, .62, 1, 14));
  const tanksBlack = new MeshBatch(group, m.tankBlack, new THREE.CylinderGeometry(.62, .62, 1, 14));
  const acUnits = new MeshBatch(group, m.acUnit), bulkheads = new MeshBatch(group, m.cream);
  const canopy = new MeshBatch(group, m.white), doors = new MeshBatch(group, m.darkGlass);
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

  const presidencyId = data.presidency;
  let presidency = null;
  for (const b of data.buildings) {
    const pts = toPoints(b.pts);
    const area = polygonArea(pts), height = b.levels * FLOOR;
    const style = b.id === presidencyId || b.kind === 'deanship' ? 'stone'
      : b.kind === 'dorm' ? 'dorm' : b.kind === 'college' || b.kind === 'library' ? (b.id % 3 ? 'brick' : 'stone')
      : (b.id % 4 === 1 ? 'stone' : 'brick');
    walls[style].prism(pts, 0, height);
    plinths.prism(inflate(pts, .06), 0, .55, { bay: 2.4, floor: 2.4 });
    contact.skirt(pts, 2.2);
    parapets.prism(pts, height, height + 1, { floor: FLOOR });
    roofs.cap(pts, height + .04, { tile: 5 });
    roofClutter(pts, height, area);
    collision.addPolygon(pts);
    minimap.buildings.push({ pts, name: b.name, college: b.kind === 'college' });
    if (b.id === presidencyId) presidency = { pts, height };
    if (b.kind === 'deanship') {
      // The Engineering Deanship's round hall carries a blue glass dome.
      const anchor = data.rings.find(r => r.key === 'engineering');
      const c = anchor ? { x: anchor.center[0] - 81.2, z: anchor.center[1] - 84 } : centroidOf(pts);
      group.add(glassDome(c.x, c.z, height + .1, 5.6, m));
    }
    if (b.name) signBuilding(b, pts, height);
  }

  function signBuilding(b, pts, height) {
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
    const width = Math.min(best.length * .7, 11), signHeight = width * .2;
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(width, signHeight), new THREE.MeshStandardMaterial({
      map: signTexture([b.nameAr, b.name], { width: 1536, height: 280, background: '#f2e9d4', color: '#3d311d' }), roughness: .55,
    }));
    const y = b.levels > 1 ? Math.min(height - signHeight / 2 - .5, FLOOR * 1.55) : FLOOR * .82;
    sign.position.set(best.mid.x + best.n.x * .14, y, best.mid.z + best.n.z * .14); sign.rotation.y = yaw; group.add(sign);
    const along = { x: (best.c.x - best.a.x) / best.length, z: (best.c.z - best.a.z) / best.length };
    const at = (d, s = 0) => ({ x: best.mid.x + best.n.x * d + along.x * s, z: best.mid.z + best.n.z * d + along.z * s });
    let p = at(.06); doors.add(p.x, 1.35, p.z, 2.6, 2.7, .12, yaw + Math.PI / 2);
    p = at(1.2); canopy.add(p.x, 3.25, p.z, 4.6, .25, 2.4, yaw + Math.PI / 2);
    for (const s of [-2, 2]) { p = at(2.2, s); canopy.add(p.x, 1.6, p.z, .25, 3.2, .25); }
    for (let i = 0; i < 3; i++) { p = at(.4 + i * .4); canopy.add(p.x, .07 + i * .07, p.z, 4.2 - i * .3, .14, .4, yaw + Math.PI / 2); }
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
    roofs.cap(pts, height + .02, { tile: 5 });
    if (area > 40) roofClutter(pts, height, area, true);
    collision.addPolygon(pts);
  }
  for (const [style, collector] of Object.entries(walls)) if (!collector.empty) group.add(collector.mesh(wallMaterial[style]));
  group.add(parapets.mesh(m.parapet), roofs.mesh(m.roofDeck, { cast: false }), houseWalls.mesh(m.facadeHouse), plinths.mesh(m.plinth));
  [tanks, tanksBlack, acUnits, bulkheads, canopy, doors].forEach(b => b.flush());

  // ------------------------------------------------------ ring colleges
  const ringTrees = [];
  for (const ring of data.rings) {
    const college = buildRingCollege({ ...ring, ...RING_TEXT[ring.key] }, m, seal, { detailed: ring.key === 'csmath' });
    group.add(college);
    flags.push(...college.userData.flags);
    for (const polygon of college.userData.colliders) {
      collision.addPolygon(polygon);
      if (polygonArea(polygon) > 20) contact.skirt(polygon, 2.2);
    }
    ringTrees.push(...college.userData.trees);
    minimap.rings.push({ center: { x: ring.center[0], z: ring.center[1] }, name: ring.name, key: ring.key, armAngle: ring.armAngle });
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
  const trees = [...ringTrees];
  for (const area of minimap.areas) if (area.kind === 'garden') {
    for (const p of scatterInside(area.pts, Math.min(40, Math.round(polygonArea(area.pts) / 140)), random, 1.5)) if (!nearRoad(p, 2) && clearOfBuildings(p, 2)) trees.push(p);
  }
  // Desert scrub and eucalyptus across open ground inside the fence.
  const fencePoints = toPoints(data.fence), shrubs = [];
  for (let i = 0; i < 2600; i++) {
    const p = { x: (random() - .5) * 1500 - 20, z: (random() - .5) * 2800 };
    if (!insidePolygon(p, fencePoints) || nearRoad(p, 4) || !clearOfBuildings(p, 4)) continue;
    (random() > .82 ? trees : shrubs).push(p);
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
    const trunks = new MeshBatch(group, m.palmTrunk, new THREE.CylinderGeometry(.2, .32, 1, 7));
    const crowns = new MeshBatch(group, m.palmLeaf, crown);
    for (const p of points.slice(0, 1800)) {
      const h = 7 + random() * 4;
      trunks.add(p.x, h / 2, p.z, 1, h, 1);
      crowns.add(p.x, h, p.z, .9 + random() * .25, .9 + random() * .2, .9 + random() * .25, random() * Math.PI * 2);
      collision.addCircle(p.x, p.z, .35, 6);
    }
    trunks.flush(); crowns.flush();
  }

  function plantTrees(points) {
    // One instance per tree: a main crown and four lobes merged (160 triangles).
    const main = new THREE.IcosahedronGeometry(1, 1), lobe = new THREE.IcosahedronGeometry(1, 0);
    const parts = [{ geometry: main, matrix: new THREE.Matrix4().compose(new THREE.Vector3(0, .78, 0), new THREE.Quaternion(), new THREE.Vector3(.28, .3, .28)) }];
    for (let k = 0; k < 4; k++) {
      const a = k * Math.PI / 2 + .4;
      parts.push({ geometry: lobe, matrix: new THREE.Matrix4().compose(new THREE.Vector3(Math.cos(a) * .18, .66, Math.sin(a) * .18), new THREE.Quaternion(), new THREE.Vector3(.21, .2, .21)) });
    }
    const crown = mergeGeometries(parts); main.dispose(); lobe.dispose();
    const trunks = new MeshBatch(group, m.trunk, new THREE.CylinderGeometry(.18, .32, 1, 6));
    const crowns = new MeshBatch(group, m.leaves, crown);
    const colors = ['#6f8452', '#56703f', '#7e8f5c', '#64794a', '#8a9466'];
    for (const p of points.slice(0, 2200)) {
      const h = 5 + random() * 6, color = colors[Math.floor(random() * colors.length)];
      trunks.add(p.x, h * .3, p.z, 1, h * .6, 1);
      crowns.add(p.x, 0, p.z, h, h, h, random() * 6, color);
      collision.addCircle(p.x, p.z, .3, 6);
    }
    trunks.flush(); crowns.flush();
  }

  function plantShrubs(points) {
    const shrubs = new MeshBatch(group, m.shrub, new THREE.IcosahedronGeometry(1, 0));
    for (const p of points) shrubs.add(p.x, .35, p.z, .9 + random() * .8, .5 + random() * .4, .9 + random() * .8, random() * 6);
    shrubs.flush(false);
  }

  collision.minimap = minimap;
  group.userData = { flags, collision, minimap, busStations, csmath: csmath && { x: csmath.center[0], z: csmath.center[1], armAngle: csmath.armAngle } };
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
