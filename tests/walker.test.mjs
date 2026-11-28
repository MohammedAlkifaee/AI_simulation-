import test from 'node:test';
import assert from 'node:assert/strict';
import { CollisionWorld, Walker, canEnter, driverDoor, carFootprint, PLAYER_RADIUS, WALK_SPEED, RUN_SPEED } from '../driving/walker.mjs';
import { DrivingModel, Road } from '../driving/physics.mjs';

const walk = (walker, input, yaw, seconds) => { for (let t = 0; t < seconds; t += 1 / 60) walker.step(input, yaw, 1 / 60); };

test('walking speed, running speed, and camera-relative directions', () => {
  const walker = new Walker(new CollisionWorld());
  walker.place(0, 0);
  walk(walker, { forward: true }, 0, 2);
  assert.ok(Math.abs(walker.speed - WALK_SPEED) < .05);
  assert.ok(walker.z < -3 && Math.abs(walker.x) < .01);        // yaw 0 faces −Z
  walk(walker, { forward: true, run: true }, 0, 1);
  assert.ok(walker.speed > RUN_SPEED - .1);
  const before = walker.x;
  walk(walker, { right: true }, 0, 1);
  assert.ok(walker.x > before + 1);                              // strafe right is +X
  walk(walker, { forward: true }, Math.PI / 2, 1);              // camera turned left
  assert.ok(Math.abs(walker.yaw - Math.PI / 2) < .1);
  walk(walker, {}, 0, 1);
  assert.equal(walker.moving, false);
});

test('a building stops the player, who slides along its wall instead of passing through', () => {
  const collision = new CollisionWorld();
  collision.addBox(0, -10, 20, 4);                              // a wall-like block across the path
  const walker = new Walker(collision);
  walker.place(0, 0);
  walk(walker, { forward: true, run: true }, 0, 4);
  assert.ok(walker.z > -8 + PLAYER_RADIUS - .01, `stopped in front of the block (${walker.z})`);
  walk(walker, { forward: true, right: true }, 0, 4);
  assert.ok(walker.x > 6, 'slides sideways along the face');
  assert.ok(walker.z > -8 + PLAYER_RADIUS - .01);
});

test('a teleport into a footprint is resolved outward, and the camera ray stops at walls', () => {
  const collision = new CollisionWorld();
  collision.addBox(0, 0, 6, 6);
  const walker = new Walker(collision);
  walker.place(.5, .2);
  assert.ok(Math.max(Math.abs(walker.x), Math.abs(walker.z)) >= 3);
  const t = collision.raycast({ x: 0, z: 10 }, { x: 0, z: -10 });
  assert.ok(t > .3 && t < .36, `ray hits the near face at 7 m of 20 (${t})`);
  assert.equal(collision.raycast({ x: 10, z: 10 }, { x: 20, z: 10 }), 1);
});

test('getting out beside the driver door and back in only when close to the car', () => {
  const world = { nodes: { A: [.2, .5], B: [.4, .5] }, edges: { A: { B: 10 }, B: { A: 10 } } };
  const car = new DrivingModel(world, 'A', 'B');
  const collision = new CollisionWorld();
  collision.setDynamic([carFootprint(car)]);
  const walker = new Walker(collision);
  const door = driverDoor(car);
  walker.place(door.x, door.z, car.yaw);
  assert.ok(canEnter(walker, car));
  // The parked car is solid: walking into it from the door side stops at its flank.
  const toCar = Math.atan2(-(car.x - walker.x), -(car.z - walker.z));
  walk(walker, { forward: true }, toCar, 2);
  assert.ok(Math.hypot(walker.x - car.x, walker.z - car.z) > .9);
  walk(walker, { reverse: true }, toCar, 4);
  assert.equal(canEnter(walker, car), false);
});

test('curved roads: progress follows the arc and points are found along it', () => {
  const road = new Road('A', 'B', [{ x: 0, z: 0 }, { x: 10, z: 0 }, { x: 10, z: 10 }], 4.5);
  assert.equal(road.length, 20);
  assert.ok(Math.abs(road.progress({ x: 10.5, z: 5 }) - .75) < .01);
  assert.deepEqual(road.at(15), { x: 10, z: 5 });
  assert.ok(road.distance({ x: 5, z: 3 }) === 3);
  const back = road.reversed();
  assert.deepEqual(back.points[0], { x: 10, z: 10 });
  assert.ok(Math.abs(back.progress({ x: 10.5, z: 5 }) - .25) < .01);
});
