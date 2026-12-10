import test from 'node:test';
import assert from 'node:assert/strict';
import { CollisionWorld, Walker, passengerDoor, driverDoor } from '../driving/walker.mjs';
import { FOLLOW_BEHIND, FOLLOW_SIDE, TEAM, followLeader, followPoint } from '../driving/team.mjs';

test('team: the group is Mohammad Abbas Shareef and Hadi Salah Hadi', () => {
  assert.deepEqual(TEAM.map(m => m.name), ['Mohammad Abbas Shareef', 'Hadi Salah Hadi']);
  assert.deepEqual(TEAM.map(m => m.short), ['Mohammad', 'Hadi']);
});

test('team: the friend walks behind and to the right of the student you play', () => {
  const p = followPoint({ x: 0, z: 0, yaw: 0 });            // facing −Z
  assert.ok(Math.abs(p.x - FOLLOW_SIDE) < 1e-9 && Math.abs(p.z - FOLLOW_BEHIND) < 1e-9);
  const leader = new Walker(null), friend = new Walker(null);
  leader.place(0, 0, 0); friend.place(0, 7, 0);
  for (let i = 0; i < 300; i++) {                           // five seconds of walking north
    leader.step({ forward: true }, 0, 1 / 60);
    followLeader(friend, leader, 1 / 60);
  }
  const target = followPoint(leader);
  assert.ok(leader.z < -9, 'the leader walked');
  assert.ok(Math.hypot(friend.x - target.x, friend.z - target.z) < 1.6, `friend kept up: ${friend.x}, ${friend.z}`);
  // Standing still, the friend settles beside the leader and faces the same way.
  for (let i = 0; i < 240; i++) { leader.step({}, 0, 1 / 60); followLeader(friend, leader, 1 / 60); }
  assert.ok(Math.hypot(friend.x - followPoint(leader).x, friend.z - followPoint(leader).z) < .6);
  assert.ok(Math.abs(friend.yaw - leader.yaw) < .1);
});

test('team: walls stop the friend, and a friend left far behind rejoins', () => {
  const world = new CollisionWorld();
  world.addSegment({ x: -20, z: 3 }, { x: 20, z: 3 });       // a long wall between them
  const leader = new Walker(world), friend = new Walker(world);
  leader.place(0, 0, 0); friend.place(0, 6, 0);
  for (let i = 0; i < 120; i++) followLeader(friend, leader, 1 / 60);
  assert.ok(friend.z > 3, 'the wall holds the friend back');
  leader.place(0, -30, 0);
  followLeader(friend, leader, 1 / 60);
  assert.ok(Math.hypot(friend.x - leader.x, friend.z - leader.z) < 2.5, 'rejoined at the side');
});

test('team: the two get out on opposite sides of the car', () => {
  const car = { x: 0, z: 0, yaw: 0 };
  const left = driverDoor(car), right = passengerDoor(car);
  assert.ok(left.x < -1.5 && right.x > 1.5);
  assert.ok(Math.abs(left.z - right.z) < 1e-9);
});
