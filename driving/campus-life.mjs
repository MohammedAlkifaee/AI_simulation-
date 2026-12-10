import * as THREE from './vendor/three.module.min.js';
import { canvasTexture, seededRandom } from './materials.mjs';
import { mergeGeometries } from './campus-geometry.mjs';
import { boxCorners } from './walker.mjs';

// Life on campus: students walking the footpaths, campus traffic on the real
// roads, and university buses at the bus stations. Everything near the player
// is simulated; anything that falls far behind is respawned closer.

const STUDENTS = 52, CARS = 9;
const NEAR = 190, FAR = 260, CAR_FAR = 420;

// ---------------------------------------------------------------- students
const SKIN = ['#c18e6a', '#b07a55', '#9d6b49', '#c99a76', '#8e5f40'];
const SHIRTS = ['#f2f3f0', '#f2f3f0', '#f2f3f0', '#e6eef4', '#f4f1ea'];
const TROUSERS = ['#2a2e33', '#1f2328', '#33363a', '#262b36'];
const SKIRTS = ['#24272b', '#2f3336', '#1e2126', '#3a3d41'];
const SCARVES = ['#141414', '#1c2233', '#f0ede6', '#6b5847', '#2d3d55', '#7a2d3a', '#141414'];
const HAIR = ['#120e0b', '#1d1611', '#2a2018'];
const BAGS = ['#22344d', '#3b2a22', '#1e1e1e', '#4b4f3a'];

function studentGeometries() {
  const lathe = (points, segments = 14) => new THREE.LatheGeometry(points.map(([r, y]) => new THREE.Vector2(r, y)), segments);
  const torso = lathe([[0, 0], [.145, 0], [.155, .1], [.17, .25], [.18, .38], [.18, .45], [.14, .51], [.055, .54], [0, .54]]);
  torso.scale(1.1, 1, .66); torso.translate(0, 1.0, 0);
  const head = new THREE.SphereGeometry(.105, 14, 10); head.scale(.88, 1.08, 1); head.translate(0, 1.71, 0);
  const neck = new THREE.CylinderGeometry(.05, .058, .1, 8); neck.translate(0, 1.6, 0);
  const hair = new THREE.SphereGeometry(.112, 14, 8, 0, Math.PI * 2, 0, Math.PI * .5); hair.scale(.92, 1.08, 1.02); hair.translate(0, 1.722, .008);
  // A hijab: a hood that frames the face and drapes over the shoulders.
  const hood = new THREE.SphereGeometry(.125, 16, 12, Math.PI * 1.72, Math.PI * 1.56, 0, Math.PI * .78);  // open over the face (−Z) hood.scale(.9, 1.08, 1); hood.translate(0, 1.71, .01);
  const drape = lathe([[.07, .25], [.11, .18], [.2, .05], [.21, 0], [0, 0]]); drape.scale(1.1, 1, .78); drape.translate(0, 1.36, 0);
  const hijab = mergeGeometries([{ geometry: hood }, { geometry: drape }]);
  const skirt = lathe([[.15, .86], [.2, .5], [.24, .08], [.25, 0], [0, 0]], 16); skirt.scale(1, 1, .82); skirt.translate(0, .06, 0);
  const leg = mergeGeometries([
    { geometry: new THREE.CapsuleGeometry(.068, .78, 3, 8), matrix: new THREE.Matrix4().makeTranslation(0, -.46, 0) },
    { geometry: new THREE.BoxGeometry(.1, .07, .25), matrix: new THREE.Matrix4().makeTranslation(0, -.92, -.05) },
  ]);
  const arm = mergeGeometries([
    { geometry: new THREE.CapsuleGeometry(.046, .5, 3, 8), matrix: new THREE.Matrix4().makeTranslation(0, -.29, 0) },
    { geometry: new THREE.SphereGeometry(.042, 8, 6), matrix: new THREE.Matrix4().makeTranslation(0, -.6, 0) },
  ]);
  const bag = new THREE.BoxGeometry(.28, .36, .13); bag.translate(0, 1.3, .17);
  const books = new THREE.BoxGeometry(.2, .26, .06); books.translate(.06, 1.12, -.16);
  return { torso: mergeGeometries([{ geometry: torso }, { geometry: neck }]), head, hair, hijab, skirt, leg, arm, bag, books };
}

export class Students {
  constructor(group, footways, random) {
    this.random = random;
    this.paths = footways.map(path => {
      const pts = path.map(([x, z]) => ({ x, z }));
      const cumulative = [0];
      for (let i = 1; i < pts.length; i++) cumulative.push(cumulative[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z));
      return { pts, cumulative, length: cumulative.at(-1) };
    }).filter(p => p.length > 25);
    const g = studentGeometries();
    const material = new THREE.MeshStandardMaterial({ roughness: .85 });
    const make = (geometry, count) => {
      const mesh = new THREE.InstancedMesh(geometry, material, count);
      mesh.castShadow = true; mesh.receiveShadow = true; mesh.frustumCulled = false;
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      group.add(mesh); return mesh;
    };
    this.parts = {
      torso: make(g.torso, STUDENTS), head: make(g.head, STUDENTS), hair: make(g.hair, STUDENTS), hijab: make(g.hijab, STUDENTS),
      skirt: make(g.skirt, STUDENTS), legs: make(g.leg, STUDENTS * 2), arms: make(g.arm, STUDENTS * 2), bag: make(g.bag, STUDENTS), books: make(g.books, STUDENTS),
    };
    this.people = Array.from({ length: STUDENTS }, (_, i) => this.person(i));
    const color = new THREE.Color();
    for (const p of this.people) {
      const i = p.index, pick = list => list[Math.floor(random() * list.length)];
      this.parts.torso.setColorAt(i, color.set(pick(SHIRTS)));
      this.parts.head.setColorAt(i, color.set(pick(SKIN)));
      this.parts.hair.setColorAt(i, color.set(pick(HAIR)));
      this.parts.hijab.setColorAt(i, color.set(pick(SCARVES)));
      this.parts.skirt.setColorAt(i, color.set(pick(SKIRTS)));
      const legs = color.set(p.female ? '#2a2420' : pick(TROUSERS)).clone();
      this.parts.legs.setColorAt(i * 2, legs); this.parts.legs.setColorAt(i * 2 + 1, legs);
      const sleeve = color.set(this.parts.torso.getColorAt(i, new THREE.Color())).clone();
      this.parts.arms.setColorAt(i * 2, sleeve); this.parts.arms.setColorAt(i * 2 + 1, sleeve);
      this.parts.bag.setColorAt(i, color.set(pick(BAGS)));
      this.parts.books.setColorAt(i, color.set(pick(['#2d4f7a', '#7a2d2d', '#e9e4d8', '#3d5a3a'])));
    }
    for (const mesh of Object.values(this.parts)) mesh.instanceColor.needsUpdate = true;
    this.matrix = new THREE.Matrix4(); this.local = new THREE.Matrix4(); this.out = new THREE.Matrix4(); this.zero = new THREE.Matrix4().makeScale(0, 0, 0);
  }

  person(index) {
    const r = this.random;
    return { index, female: r() < .45, bag: r() < .6, books: r() < .35, speed: 1.05 + r() * .5, phase: r() * 6, active: false, path: null, s: 0, dir: 1, x: 0, z: 0, yaw: 0, pause: 0 };
  }

  spawn(p, focus) {
    const candidates = this.paths.filter(path => {
      const mid = path.pts[Math.floor(path.pts.length / 2)];
      return Math.hypot(mid.x - focus.x, mid.z - focus.z) < NEAR;
    });
    if (!candidates.length) { p.active = false; return; }
    p.path = candidates[Math.floor(this.random() * candidates.length)];
    p.s = this.random() * p.path.length; p.dir = this.random() < .5 ? 1 : -1; p.active = true;
  }

  at(path, s) {
    let i = 1;
    while (i < path.pts.length - 1 && path.cumulative[i] < s) i++;
    const a = path.pts[i - 1], b = path.pts[i], span = path.cumulative[i] - path.cumulative[i - 1] || 1, t = (s - path.cumulative[i - 1]) / span;
    return { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t, dx: b.x - a.x, dz: b.z - a.z };
  }

  update(dt, focus, hazards) {
    const { parts } = this;
    for (const p of this.people) {
      if (!p.active || Math.hypot(p.x - focus.x, p.z - focus.z) > FAR) this.spawn(p, focus);
      if (!p.active) { for (const mesh of Object.values(parts)) this.hide(mesh, p.index); continue; }
      // Wait for a moving car or the player directly ahead.
      const ahead = { x: p.x - Math.sin(p.yaw) * 1.2, z: p.z - Math.cos(p.yaw) * 1.2 };
      const blocked = hazards.some(h => Math.hypot(h.x - ahead.x, h.z - ahead.z) < h.r);
      const speed = blocked ? 0 : p.speed;
      p.s += p.dir * speed * dt;
      if (p.s < 0 || p.s > p.path.length) { p.dir *= -1; p.s = Math.max(0, Math.min(p.path.length, p.s)); }
      const q = this.at(p.path, p.s);
      // Keep to the right-hand side of the path.
      const len = Math.hypot(q.dx, q.dz) || 1, side = (.45 + (p.index % 3) * .25) * p.dir;
      p.x = q.x - q.dz / len * side; p.z = q.z + q.dx / len * side;
      p.yaw = Math.atan2(-q.dx * p.dir, -q.dz * p.dir);
      p.phase += speed * dt * 2.9;
      this.pose(p, speed);
    }
    for (const mesh of Object.values(parts)) mesh.instanceMatrix.needsUpdate = true;
  }

  hide(mesh, index) {
    if (mesh.count === STUDENTS * 2) { mesh.setMatrixAt(index * 2, this.zero); mesh.setMatrixAt(index * 2 + 1, this.zero); }
    else mesh.setMatrixAt(index, this.zero);
  }

  pose(p, speed) {
    const { parts, matrix, local, out } = this;
    const bob = Math.abs(Math.cos(p.phase)) * .025 * Math.min(1, speed);
    matrix.makeRotationY(p.yaw).setPosition(p.x, bob, p.z);
    for (const name of ['torso', 'head']) parts[name].setMatrixAt(p.index, matrix);
    parts.hair.setMatrixAt(p.index, p.female ? this.zero : matrix);
    parts.hijab.setMatrixAt(p.index, p.female ? matrix : this.zero);
    parts.skirt.setMatrixAt(p.index, p.female ? matrix : this.zero);
    parts.bag.setMatrixAt(p.index, p.bag ? matrix : this.zero);
    parts.books.setMatrixAt(p.index, p.books && !p.bag ? matrix : this.zero);
    const swing = Math.sin(p.phase) * .42 * Math.min(1, speed);
    for (const [k, sign] of [[0, -1], [1, 1]]) {
      local.makeRotationX(sign * swing).setPosition(sign * .095, .96, 0);
      parts.legs.setMatrixAt(p.index * 2 + k, out.multiplyMatrices(matrix, local));
      local.makeRotationX(-sign * swing * .8).setPosition(sign * .21, 1.48, 0);
      parts.arms.setMatrixAt(p.index * 2 + k, out.multiplyMatrices(matrix, local));
    }
  }

  obstacles() {
    return this.people.filter(p => p.active).map(p => boxCorners(p.x, p.z, .5, .5, p.yaw));
  }
}

// --------------------------------------------------------------- traffic
function trafficCarGeometry() {
  const body = new THREE.Shape();
  body.moveTo(-2.25, .3); body.lineTo(-2.3, .62); body.quadraticCurveTo(-2.25, .85, -2.05, .88);
  body.lineTo(-1.2, .98); body.lineTo(1.35, .98); body.quadraticCurveTo(2.15, .96, 2.28, .86); body.lineTo(2.3, .3); body.closePath();
  const cabin = new THREE.Shape();
  cabin.moveTo(-1.18, .96); cabin.quadraticCurveTo(-.8, 1.34, -.42, 1.4); cabin.lineTo(.55, 1.4); cabin.quadraticCurveTo(.95, 1.37, 1.32, .96); cabin.closePath();
  const extrude = (shape, depth) => {
    const g = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: true, bevelThickness: .08, bevelSize: .06, bevelSegments: 2, curveSegments: 6 });
    g.translate(0, 0, -depth / 2); g.rotateY(-Math.PI / 2); return g;
  };
  const wheels = [];
  for (const [x, z] of [[-.8, -1.4], [.8, -1.4], [-.8, 1.36], [.8, 1.36]]) {
    const w = new THREE.CylinderGeometry(.33, .33, .22, 16); w.rotateZ(Math.PI / 2); w.translate(x, .33, z); wheels.push({ geometry: w });
  }
  return { body: extrude(body, 1.6), cabin: extrude(cabin, 1.42), wheels: mergeGeometries(wheels) };
}

const CAR_COLORS = ['#f2f2ee', '#f2f2ee', '#d8dbdc', '#9fa5a8', '#1e2124', '#f2f2ee', '#8a1f1f', '#e3a92b', '#2b4a7a', '#f2f2ee'];

export class Traffic {
  constructor(group, geometry, random) {
    this.random = random; this.roads = geometry.unique.filter(r => r.length > 30); this.allRoads = geometry.roads;
    this.adjacency = new Map();
    for (const road of geometry.roads.values()) {
      if (!this.adjacency.has(road.a)) this.adjacency.set(road.a, []);
      this.adjacency.get(road.a).push(road);
    }
    // Open street ends (Kufa Street runs on past the modelled area): cars drive
    // off the map there instead of turning round where the player may be waiting.
    this.exits = new Set([...this.adjacency].filter(([, out]) => out.length === 1 && out[0].halfWidth >= 12).map(([name]) => name));
    const g = trafficCarGeometry();
    const glass = new THREE.MeshStandardMaterial({ color: '#141c20', metalness: .5, roughness: .15 });
    const tyres = new THREE.MeshStandardMaterial({ color: '#18191a', roughness: .9 });
    this.cars = Array.from({ length: CARS }, (_, i) => {
      const model = new THREE.Group();
      const paint = new THREE.MeshPhysicalMaterial({ color: CAR_COLORS[i % CAR_COLORS.length], metalness: .4, roughness: .35, clearcoat: .8 });
      for (const [geometry, material] of [[g.body, paint], [g.cabin, glass], [g.wheels, tyres]]) {
        const mesh = new THREE.Mesh(geometry, material); mesh.castShadow = true; model.add(mesh);
      }
      model.visible = false; group.add(model);
      return { model, road: null, s: 0, speed: 0, cruise: 8 + random() * 4, x: 0, z: 0, yaw: 0, active: false };
    });
  }

  spawn(car, focus, others) {
    const near = this.roads.filter(r => {
      const mid = r.at(r.length / 2), d = Math.hypot(mid.x - focus.x, mid.z - focus.z);
      return d > 60 && d < 320;
    });
    if (!near.length) return;
    const road = near[Math.floor(this.random() * near.length)];
    car.road = this.random() < .5 ? road : this.allRoads.get(`${road.b}\u0000${road.a}`);
    car.s = 10 + this.random() * Math.max(1, car.road.length - 20);
    const p = this.place(car);
    if (others.some(o => o !== car && o.active && Math.hypot(o.x - p.x, o.z - p.z) < 12)) return;
    car.active = true; car.speed = car.cruise * .6; car.model.visible = true;
  }

  place(car) {
    const road = car.road, a = road.at(car.s - 1), b = road.at(car.s + 1), p = road.at(car.s);
    const dx = b.x - a.x, dz = b.z - a.z, len = Math.hypot(dx, dz) || 1;
    // Drive on the right; on Kufa Street (two carriageways) in the middle of the right-hand one.
    const lane = road.halfWidth >= 12 ? (road.halfWidth + 1.2) / 2 : Math.min(2.3, road.halfWidth * .45);
    car.x = p.x - dz / len * lane; car.z = p.z + dx / len * lane; car.yaw = Math.atan2(-dx, -dz);
    return car;
  }

  update(dt, focus, hazards) {
    for (const car of this.cars) {
      if (car.active && Math.hypot(car.x - focus.x, car.z - focus.z) > CAR_FAR) { car.active = false; car.model.visible = false; }
      if (!car.active) { this.spawn(car, focus, this.cars); continue; }
      // Slow down behind anything in the lane ahead: the player, students, other cars.
      const fx = -Math.sin(car.yaw), fz = -Math.cos(car.yaw);
      let gap = Infinity;
      for (const h of [...hazards, ...this.cars.filter(o => o !== car && o.active)]) {
        const dx = h.x - car.x, dz = h.z - car.z, along = dx * fx + dz * fz, side = Math.abs(dx * fz - dz * fx);
        if (along > 0 && along < 18 && side < 2.6) gap = Math.min(gap, along);
      }
      const target = gap < 7 ? 0 : gap < 14 ? car.cruise * (gap - 7) / 7 : car.cruise;
      car.speed += Math.max(-8 * dt, Math.min(3 * dt, target - car.speed));
      car.s += car.speed * dt;
      if (car.s > car.road.length && this.exits.has(car.road.b)) { car.active = false; car.model.visible = false; continue; }
      while (car.s > car.road.length) {
        car.s -= car.road.length;
        const options = (this.adjacency.get(car.road.b) || []).filter(r => r.b !== car.road.a);
        const next = options.length ? options[Math.floor(this.random() * options.length)] : this.allRoads.get(`${car.road.b}\u0000${car.road.a}`);
        car.road = next;
      }
      this.place(car);
      car.model.position.set(car.x, 0, car.z); car.model.rotation.y = car.yaw;
    }
  }

  obstacles() { return this.cars.filter(c => c.active).map(c => boxCorners(c.x, c.z, 1.9, 4.6, c.yaw)); }

  /** Send away every campus car within `radius` metres of `p` (they respawn further off). */
  clearAround(p, radius) {
    for (const car of this.cars) if (car.active && Math.hypot(car.x - p.x, car.z - p.z) < radius) { car.active = false; car.model.visible = false; }
  }
}

// ------------------------------------------------------------------ buses
function busTexture(side) {
  return canvasTexture(1024, 256, (ctx, w, h) => {
    ctx.fillStyle = '#f3f3ef'; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#1c4e8c'; ctx.fillRect(0, h * .72, w, h * .1);
    ctx.fillStyle = '#0f6b48'; ctx.fillRect(0, h * .84, w, h * .04);
    if (side) {
      ctx.fillStyle = '#1b262c';
      for (let x = 40; x < w - 60; x += 118) ctx.fillRect(x, h * .14, 104, h * .38);
      ctx.fillStyle = '#1c4e8c'; ctx.font = 'bold 44px "Geeza Pro", Arial'; ctx.textAlign = 'center';
      ctx.fillText('جامعة الكوفة  ·  UNIVERSITY OF KUFA', w / 2, h * .66);
    } else {
      ctx.fillStyle = '#1b262c'; ctx.fillRect(w * .08, h * .1, w * .84, h * .45);
    }
  });
}

function parkBuses(group, stations, collision) {
  if (!stations.length) return;
  const sideMaterial = new THREE.MeshStandardMaterial({ map: busTexture(true), roughness: .5 });
  const endMaterial = new THREE.MeshStandardMaterial({ map: busTexture(false), roughness: .5 });
  const roof = new THREE.MeshStandardMaterial({ color: '#e9e9e4', roughness: .6 });
  const body = new THREE.BoxGeometry(2.5, 2.9, 10.5); body.translate(0, 1.85, 0);
  // Box faces are +x, −x, +y, −y, +z, −z; the sides of a bus are ±x here.
  const sides = [sideMaterial, sideMaterial, roof, roof, endMaterial, endMaterial];
  const wheels = [];
  for (const [x, z] of [[-1.1, -3.4], [1.1, -3.4], [-1.1, 3.6], [1.1, 3.6]]) {
    const w = new THREE.CylinderGeometry(.5, .5, .3, 16); w.rotateZ(Math.PI / 2); w.translate(x, .5, z); wheels.push({ geometry: w });
  }
  const wheelGeometry = mergeGeometries(wheels), tyre = new THREE.MeshStandardMaterial({ color: '#18191a', roughness: .9 });
  for (const pts of stations) {
    let longest = 0, dir = { x: 1, z: 0 };
    pts.forEach((a, i) => { const b = pts[(i + 1) % pts.length], d = Math.hypot(b.x - a.x, b.z - a.z); if (d > longest) { longest = d; dir = { x: (b.x - a.x) / d, z: (b.z - a.z) / d }; } });
    const c = pts.reduce((s, p) => ({ x: s.x + p.x / pts.length, z: s.z + p.z / pts.length }), { x: 0, z: 0 });
    const across = { x: -dir.z, z: dir.x }, yaw = Math.atan2(dir.x, dir.z);
    const count = Math.max(1, Math.min(3, Math.floor(longest / 12)));
    for (let i = 0; i < count; i++) {
      const offset = (i - (count - 1) / 2) * 3.6;
      const x = c.x + across.x * offset, z = c.z + across.z * offset;
      const bus = new THREE.Group(); bus.position.set(x, 0, z); bus.rotation.y = yaw;
      const shell = new THREE.Mesh(body, sides); shell.castShadow = shell.receiveShadow = true; bus.add(shell);
      const w = new THREE.Mesh(wheelGeometry, tyre); w.castShadow = true; bus.add(w);
      group.add(bus);
      collision.addBox(x, z, 2.6, 10.6, yaw);
    }
  }
}

// ------------------------------------------------------------------- life
export class CampusLife {
  constructor(group, campus, geometry, collision) {
    const random = seededRandom(1977);
    this.group = new THREE.Group(); this.group.name = 'Campus life'; group.add(this.group);
    this.students = new Students(this.group, campus.footways, random);
    this.traffic = new Traffic(this.group, geometry, random);
    parkBuses(this.group, group.userData.busStations || [], collision);
  }

  /** The car and, on foot, both students are hazards for everyone else. */
  update(dt, focus, car, walker, onFoot, companions = []) {
    dt = Math.min(dt, .1);
    const hazards = [{ x: car.x, z: car.z, r: Math.abs(car.speed) > .5 ? 6 : 3 }];
    if (onFoot && walker) hazards.push({ x: walker.x, z: walker.z, r: 1.1 });
    for (const friend of companions) hazards.push({ x: friend.x, z: friend.z, r: 1.1 });
    this.traffic.update(dt, focus, hazards);
    const carHazards = this.traffic.cars.filter(c => c.active && c.speed > .5).map(c => ({ x: c.x, z: c.z, r: 4 }));
    this.students.update(dt, focus, [...hazards, ...carHazards]);
  }

  obstacles() { return [...this.traffic.obstacles(), ...this.students.obstacles()]; }

  /** A clear road around the player when a drive begins. */
  clearAround(p, radius = 60) { this.traffic.clearAround(p, radius); }

  /** True if the player's car overlaps a campus car (used for a gentle bump). */
  blocks(car) {
    return this.traffic.cars.some(c => c.active && Math.hypot(c.x - car.x, c.z - car.z) < 4.1);
  }
}
