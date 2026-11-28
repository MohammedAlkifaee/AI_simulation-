import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import * as THREE from '../driving/vendor/three.module.min.js';
import { worldGeometry } from '../driving/physics.mjs';
import { seededRandom } from '../driving/materials.mjs';
import { Students, Traffic } from '../driving/campus-life.mjs';

const root = new URL('..', import.meta.url);
const world = JSON.parse(execFileSync('python3', ['-c', 'import json; from driving_server import world_data; print(json.dumps(world_data("kufa")))'], { cwd: root, encoding: 'utf8' }));
const campus = JSON.parse(readFileSync(new URL('driving/assets/kufa-campus.json', root), 'utf8'));
const geometry = worldGeometry(world);
const gate = geometry.positions['Main Gate'];

test('campus cars drive the real roads in the right-hand lane', () => {
  const traffic = new Traffic(new THREE.Group(), geometry, seededRandom(3));
  for (let i = 0; i < 60 * 40; i++) {
    traffic.update(1 / 60, gate, []);
    for (const car of traffic.cars.filter(c => c.active)) {
      const off = car.road.distance(car);
      assert.ok(off <= car.road.halfWidth, `car ${off.toFixed(2)} m from the centre of a ${car.road.halfWidth} m half-width road`);
    }
  }
  const active = traffic.cars.filter(c => c.active);
  assert.ok(active.length >= 5);
  assert.ok(active.some(c => c.speed > 4), 'cars are moving');
});

test('a campus car stops for the player in its lane', () => {
  const traffic = new Traffic(new THREE.Group(), geometry, seededRandom(5));
  for (let i = 0; i < 120; i++) traffic.update(1 / 60, gate, []);
  const car = traffic.cars.find(c => c.active);
  for (let i = 0; i < 60 * 4; i++) {
    // The player stands 6 m ahead of the car, wherever it is.
    const hazard = { x: car.x - Math.sin(car.yaw) * 6, z: car.z - Math.cos(car.yaw) * 6, r: 3 };
    traffic.update(1 / 60, gate, [hazard]);
  }
  assert.ok(car.speed < .2, `stopped (${car.speed.toFixed(2)} m/s)`);
});

test('students walk the campus footpaths near the player', () => {
  const students = new Students(new THREE.Group(), campus.footways, seededRandom(7));
  const focus = geometry.positions['Science College'];
  for (let i = 0; i < 60 * 20; i++) students.update(1 / 60, focus, []);
  const active = students.people.filter(p => p.active);
  assert.ok(active.length > 30);
  for (const p of active) {
    let near = Infinity;
    for (let i = 1; i < p.path.pts.length; i++) {
      const a = p.path.pts[i - 1], b = p.path.pts[i], dx = b.x - a.x, dz = b.z - a.z;
      const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.z - a.z) * dz) / (dx * dx + dz * dz || 1)));
      near = Math.min(near, Math.hypot(p.x - a.x - t * dx, p.z - a.z - t * dz));
    }
    assert.ok(near < 1.2, `student ${near.toFixed(2)} m from their path`);
    assert.ok(Math.hypot(p.x - focus.x, p.z - focus.z) < 320);
  }
});
