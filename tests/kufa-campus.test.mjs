import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { DrivingModel, heading, distance, worldGeometry } from '../driving/physics.mjs';
import { CollisionWorld, Walker } from '../driving/walker.mjs';
import { facadeBands } from '../driving/kufa-campus.mjs';
import { TWO_STOREY } from '../driving/campus-materials.mjs';

const root = new URL('..', import.meta.url);
const world = JSON.parse(execFileSync('python3', ['-c', 'import json; from driving_server import world_data; print(json.dumps(world_data("kufa")))'], { cwd: root, encoding: 'utf8' }));
const campus = JSON.parse(readFileSync(new URL('driving/assets/kufa-campus.json', root), 'utf8'));
const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));

test('campus graph: real-scale roads join named junctions, costs are their lengths in metres', () => {
  const geometry = worldGeometry(world);
  assert.equal(geometry.size, campus.size);
  assert.ok(geometry.realScale);
  assert.ok(Object.keys(world.nodes).length >= 30);
  for (const road of geometry.unique) {
    assert.ok(world.nodes[road.a] && world.nodes[road.b]);
    const cost = world.edges[road.a][road.b];
    assert.equal(cost, world.edges[road.b][road.a]);
    assert.ok(Math.abs(cost - road.length) <= 1, `${road.a} → ${road.b}: ${cost} vs ${road.length}`);
    assert.ok(road.halfWidth >= 4 && road.halfWidth <= 12);
  }
  for (const [name, [x, y]] of Object.entries(world.nodes)) assert.ok(x > 0 && x < 1 && y > 0 && y < 1, name);
  // Junction zones never overlap, so every arrival is a single, clear decision.
  const positions = Object.entries(geometry.positions);
  for (const [a, p] of positions) for (const [b, q] of positions) if (a < b) assert.ok(distance(p, q) > 2 * (world.junctionRadius - 1), `${a} / ${b}`);
});

test('campus landmarks: fenced, gated, with the CS & Math college and its twin', () => {
  assert.ok(campus.fence.length > 40);
  const kinds = campus.gates.map(g => g.kind);
  assert.ok(kinds.includes('main') && kinds.filter(k => k === 'road').length >= 2);
  assert.deepEqual(campus.rings.map(r => r.key).sort(), ['csmath', 'engineering']);
  const names = campus.buildings.filter(b => b.name).map(b => b.name);
  for (const name of ['Presidency of the University', 'College of Science', 'College of Pharmacy', 'Central Library', 'Engineering Deanship']) assert.ok(names.includes(name), name);
  assert.ok(campus.places.includes(campus.start) && campus.start.includes('neighbourhood'));
  assert.equal(campus.goal, 'Computer Science & Math College');
});

test('places: the colleges are the stops, and no city names remain', () => {
  const places = world.places;
  for (const name of ['Computer Science & Math College', 'Engineering College', 'Science College', 'Pharmacy College', 'Presidency', 'Central Library', 'Main Gate']) assert.ok(places.includes(name), name);
  assert.ok(places.filter(p => p.endsWith('College')).length >= 10);
  for (const place of places) assert.ok(world.nodes[place], place);
  for (const name of Object.keys(world.nodes)) assert.doesNotMatch(name, /Najaf|Arad|Bucharest|→|Road near/);
});

/** A careful keyboard driver: follow the lane 8 m ahead, slowing for bends. */
function drive(from, to) {
  const car = new DrivingModel(world, from, to);
  const road = car.road(from, to);
  let blockedFrames = 0;
  for (let i = 0; i < (road.length / 3 + 30) * 60 && car.current === from; i++) {
    const aim = road.at(road.progress(car) * road.length + 8);
    const error = wrap(heading(car, aim) - car.yaw);
    const target = Math.abs(error) > .35 ? 3 : 10;
    car.step({ forward: car.speed < target, brake: car.speed > target + 2, left: error > .03, right: error < -.03 }, 1 / 60);
    if (car.blocked) blockedFrames++;
  }
  return { car, blockedFrames };
}

test('every campus road can be driven in both directions, and arrival charges its length', () => {
  const geometry = worldGeometry(world);
  const failures = [];
  for (const road of geometry.unique) for (const [a, b] of [[road.a, road.b], [road.b, road.a]]) {
    const { car, blockedFrames } = drive(a, b);
    if (car.current !== b || car.cost !== world.edges[a][b] || blockedFrames > 30) failures.push(`${a} → ${b} (at ${car.current}, blocked ${blockedFrames})`);
  }
  assert.deepEqual(failures, []);
});

test('the default trip from the Main Gate reaches the Computer Science & Math College', () => {
  const path = ['Main Gate'];
  // Follow the server's shortest path, one junction at a time.
  const route = JSON.parse(execFileSync('python3', ['-c', 'import json; from driving_server import compare_routes; print(json.dumps(compare_routes("kufa", "Main Gate", "Computer Science & Math College")))'], { cwd: root, encoding: 'utf8' }));
  const best = route.results.find(r => r.algorithm === 'A*');
  assert.equal(best.path.at(-1), 'Computer Science & Math College');
  let total = 0;
  for (let i = 0; i < best.path.length - 1; i++) {
    const { car } = drive(best.path[i], best.path[i + 1]);
    assert.equal(car.current, best.path[i + 1]);
    total += car.cost; path.push(car.current);
  }
  assert.deepEqual(path, best.path);
  assert.equal(total, best.cost);
});

test('walker: buildings block, walls can be followed, and campus footprints are solid', () => {
  const collision = new CollisionWorld();
  for (const b of campus.buildings.slice(0, 40)) collision.addPolygon(b.pts.map(([x, z]) => ({ x, z })));
  const building = campus.buildings[0].pts.map(([x, z]) => ({ x, z }));
  const centre = building.reduce((c, p) => ({ x: c.x + p.x / building.length, z: c.z + p.z / building.length }), { x: 0, z: 0 });
  const walker = new Walker(collision);
  // Start outside the footprint and run straight at its centre for five seconds.
  const away = { x: centre.x + 80, z: centre.z };
  walker.place(away.x, away.z);
  const yaw = heading(walker, centre);
  for (let i = 0; i < 300; i++) walker.step({ forward: true, run: true }, yaw, 1 / 60);
  const inside = (p, pts) => pts.reduce((c, a, i) => { const b = pts[(i + 1) % pts.length]; return (a.z > p.z) !== (b.z > p.z) && p.x < (b.x - a.x) * (p.z - a.z) / (b.z - a.z) + a.x ? !c : c; }, false);
  assert.equal(inside(walker, building), false);
});

test('satellite detail: imagery trees stay off roads and out of buildings; traced buildings are present', () => {
  const geometry = worldGeometry(world);
  assert.ok(campus.trees.length > 3000, 'trees from imagery');
  const inside = (p, pts) => pts.reduce((c, a, i) => { const b = pts[(i + 1) % pts.length]; return (a[1] > p.z) !== (b[1] > p.z) && p.x < (b[0] - a[0]) * (p.z - a[1]) / (b[1] - a[1]) + a[0] ? !c : c; }, false);
  for (const [x, z] of campus.trees.filter((_, i) => i % 7 === 0)) {
    const p = { x, z };
    for (const road of geometry.unique) assert.ok(road.distance(p) > road.halfWidth, `tree on ${road.a} → ${road.b}`);
    assert.ok(!campus.buildings.some(b => Math.abs(b.pts[0][0] - x) < 150 && Math.abs(b.pts[0][1] - z) < 150 && inside(p, b.pts)), 'tree inside a building');
  }
  const names = campus.buildings.filter(b => b.name).map(b => b.name);
  for (const name of ['College of Arts', 'College of Languages', 'Central Library']) assert.ok(names.includes(name), name);
  assert.ok(campus.buildings.filter(b => b.style === 'hall').length >= 14, 'prefab halls traced north of the Presidency');
  assert.ok(campus.carports.length >= 4);
  assert.ok(campus.areas.some(a => a.kind === 'redplaza'));
});

test('photographed colleges: each has its own facade and storeys, and roofs carry measured colours', () => {
  const byName = Object.fromEntries(campus.buildings.filter(b => b.name).map(b => [b.name, b]));
  for (const [name, facade] of [['College of Arts', 'arts'], ['College of Pharmacy', 'pharmacy'], ['College of Medicine', 'medicine'],
    ['College of Nursing', 'nursing'], ['College of Jurisprudence', 'fortress'], ['College of Science', 'science'], ['College of Languages', 'languages']]) {
    assert.equal(byName[name]?.facade, facade, name);
  }
  assert.ok(campus.buildings.filter(b => /^#[0-9a-f]{6}$/.test(b.roof || '')).length > campus.buildings.length * .9);
  for (const b of campus.buildings) {
    // Storey bands run from the ground to the roof without gaps, and the
    // two-storey arcades always span whole pairs of floors.
    const bands = facadeBands(b.facade || 'brick', b.levels);
    assert.equal(bands[0].from, 0, b.name);
    assert.equal(bands.at(-1).to, Math.max(1, b.levels), b.name);
    bands.slice(1).forEach((band, i) => assert.equal(band.from, bands[i].to, b.name));
    for (const band of bands) if (TWO_STOREY.has(band.painter)) assert.equal((band.to - band.from) % 2, 0, b.name);
  }
});

test('the drive starts outside the university, farthest from the goal, where all four routes differ', () => {
  const geometry = worldGeometry(world), start = geometry.positions[campus.start];
  const fence = campus.fence.map(([x, z]) => ({ x, z }));
  let inside = false;
  for (let i = 0, j = fence.length - 1; i < fence.length; j = i++) {
    const a = fence[i], b = fence[j];
    if ((a.z > start.z) !== (b.z > start.z) && start.x < (b.x - a.x) * (start.z - a.z) / (b.z - a.z) + a.x) inside = !inside;
  }
  assert.equal(inside, false, `${campus.start} should be outside the fence`);
  assert.ok(world.places.includes(campus.start));
  const route = JSON.parse(execFileSync('python3', ['-c', `import json; from driving_server import compare_routes; print(json.dumps(compare_routes("kufa", ${JSON.stringify(campus.start)}, ${JSON.stringify(campus.goal)})))`], { cwd: root, encoding: 'utf8' }));
  const costs = Object.fromEntries(route.results.map(r => [r.algorithm, r.cost]));
  assert.ok(route.results.every(r => r.found && r.path[0] === campus.start && r.path.at(-1) === campus.goal));
  assert.equal(costs['A*'], costs.UCS);
  assert.ok(costs.BFS > costs['A*'] && costs.DFS > costs.BFS, JSON.stringify(costs));
});
