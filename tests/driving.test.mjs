import test from 'node:test';
import assert from 'node:assert/strict';
import { DrivingModel, heading, distance } from '../driving/physics.mjs';

const world = {
  nodes: { A: [.2, .5], B: [.4, .5], C: [.4, .7], D: [.6, .5] },
  edges: { A: { B: 10 }, B: { A: 10, C: 25, D: 30 }, C: { B: 25 }, D: { B: 30 } },
};
const advance = (car, input, seconds) => {
  const arrived = [];
  for (let t = 0; t < seconds; t += 1 / 60) arrived.push(...car.step(input, 1 / 60));
  return arrived;
};

test('W accelerates, S brakes and reverses, space brakes', () => {
  const car = new DrivingModel(world, 'A', 'B');
  const originalX = car.x;
  advance(car, { forward: true }, 1);
  assert.ok(car.speed > 10);
  assert.ok(car.x > originalX);
  advance(car, { reverse: true }, 1.5);
  assert.ok(car.speed < 0);
  const reverseX = car.x;
  advance(car, { reverse: true }, .3);
  assert.ok(car.x < reverseX);
  advance(car, { brake: true }, 1);
  assert.equal(car.speed, 0);
});

test('A/D steer in opposite directions and road edges stop the car', () => {
  const left = new DrivingModel(world, 'A', 'B'), right = new DrivingModel(world, 'A', 'B');
  const yaw = left.yaw;
  advance(left, { left: true }, .5); advance(right, { right: true }, .5);
  assert.ok(left.yaw > yaw); assert.ok(right.yaw < yaw);
  left.yaw = 0;
  advance(left, { forward: true }, 5);
  assert.ok(distance(left, left.positions.A) < 13);
  assert.equal(left.cost, 0);
  assert.equal(left.blocked, true);
});

test('arriving at a junction charges exactly one edge, including a return trip', () => {
  const car = new DrivingModel(world, 'A', 'B');
  for (let i = 0; i < 900 && car.current !== 'B'; i++) car.step({ forward: true }, 1 / 60);
  assert.equal(car.current, 'B'); assert.equal(car.cost, 10);
  car.speed = 0;
  advance(car, {}, 2);
  assert.equal(car.cost, 10);
  car.yaw = heading(car, car.positions.A);
  for (let i = 0; i < 900 && car.current !== 'A'; i++) car.step({ forward: true }, 1 / 60);
  assert.equal(car.current, 'A'); assert.equal(car.cost, 20);
  assert.deepEqual(car.history, ['A', 'B', 'A']);
});

test('driver can choose a turn at an intersection and reset the trip', () => {
  const car = new DrivingModel(world, 'A', 'B');
  for (let i = 0; i < 900 && car.current !== 'B'; i++) car.step({ forward: true }, 1 / 60);
  car.speed = 0; car.yaw = heading(car, car.positions.C);
  for (let i = 0; i < 1400 && car.current !== 'C'; i++) car.step({ forward: true }, 1 / 60);
  assert.equal(car.current, 'C'); assert.equal(car.cost, 35);
  car.reset('D', 'B');
  assert.equal(car.current, 'D'); assert.equal(car.cost, 0); assert.equal(car.speed, 0);
  assert.deepEqual(car.history, ['D']); assert.equal(car.segment, null);
});

test('crossing roads without a graph node cannot become a shortcut', () => {
  const crossing = {
    nodes: { A: [.2, .5], B: [.8, .5], C: [.5, .2], D: [.5, .8] },
    edges: { A: { B: 1 }, B: { A: 1 }, C: { D: 1 }, D: { C: 1 } },
  };
  const car = new DrivingModel(crossing, 'A', 'B');
  while (car.x < -1) car.step({ forward: true }, 1 / 60);
  car.speed = 0; car.yaw = 0;
  advance(car, { forward: true }, 10);
  assert.ok(Math.abs(car.z) < 9);
  assert.equal(car.current, 'A'); assert.equal(car.cost, 0);
});

test('city arrival works in either lane, without crossing the center point', () => {
  for (const offset of [-7, 7]) {
    const car = new DrivingModel(world, 'A', 'B');
    car.z += offset;
    const arrivals = [];
    for (let i = 0; i < 900 && car.current !== 'B'; i++) arrivals.push(...car.step({ forward: true }, 1 / 60));
    assert.equal(car.current, 'B');
    assert.equal(car.cost, 10);
    assert.deepEqual(arrivals, ['B']);
    assert.ok(Math.abs(car.z - car.positions.B.z) > 5);
  }
});

test('every road can be chosen at a city, regardless of the initial heading', () => {
  for (const target of ['A', 'C', 'D']) {
    const car = new DrivingModel(world, 'B', 'A');
    // The model receives only steering/throttle; there is no algorithm restriction.
    car.yaw = heading(car, car.positions[target]);
    for (let i = 0; i < 900 && car.current !== target; i++) car.step({ forward: true }, 1 / 60);
    assert.equal(car.current, target);
    assert.equal(car.cost, world.edges.B[target]);
    assert.deepEqual(car.history, ['B', target]);
  }
});
