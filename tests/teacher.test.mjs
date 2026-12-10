import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../driving/vendor/three.module.min.js';
import { GIVE_DISTANCE, Teacher } from '../driving/teacher.mjs';

// A stand-in for the teacher's mesh (canvas textures need a browser).
function fakeModel() {
  const model = new THREE.Group(), joints = {};
  for (const name of ['spine', 'head', 'shoulderL', 'elbowL', 'shoulderR', 'elbowR']) joints[name] = new THREE.Object3D();
  model.userData = { joints, paper: new THREE.Object3D() };
  return model;
}

test('teacher: turns to the student, hands the paper once per visit, and is solid', () => {
  const circles = [];
  const collision = { addCircle: (x, z, r) => circles.push({ x, z, r }) };
  const teacher = new Teacher(new THREE.Group(), { x: 10, z: 20, facing: { x: 1, z: 0 } }, collision, fakeModel());
  assert.deepEqual(circles.map(c => [c.x, c.z]), [[10, 20]]);
  // She faces outward along the approach until someone comes near.
  assert.ok(Math.abs(teacher.yaw - Math.atan2(-1, 0)) < 1e-9);
  const student = { x: 14, z: 20 };
  for (let i = 0; i < 120; i++) teacher.update(1 / 60, i * 16, student);
  assert.ok(teacher.offer > .9, 'holds out the paper');
  assert.equal(teacher.hands(student), false, 'too far to take it');
  student.x = 10 + GIVE_DISTANCE - .3;
  assert.equal(teacher.hands(student), true);
  assert.equal(teacher.hands(student), false, 'only once');
  teacher.update(1 / 60, 0, student);
  assert.equal(teacher.model.userData.paper.visible, false);
  // Walking away and coming back starts a new visit.
  teacher.update(1 / 60, 0, { x: 40, z: 20 });
  assert.equal(teacher.given, false);
  assert.equal(teacher.hands(student), true);
  // In the car she is not offering anything.
  for (let i = 0; i < 120; i++) teacher.update(1 / 60, 0, null);
  assert.ok(teacher.offer < .05);
});
