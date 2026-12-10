import * as THREE from './vendor/three.module.min.js';
import { canvasTexture } from './materials.mjs';
import { RUN_SPEED } from './walker.mjs';

// The two students of the group, Mohammad and Hadi. One is played; the other
// rides along in the passenger seat and follows on foot. Q swaps them.

export const TEAM = [
  {
    id: 'mohammad', name: 'Mohammad Abbas Shareef', short: 'Mohammad', nameAr: 'محمد عباس شريف',
    look: { shirt: '#f1f2ef', trousers: '#2e3236', skin: '#b98461', hair: '#16110e', bag: '#22344d', beard: true },
  },
  {
    id: 'hadi', name: 'Hadi Salah Hadi', short: 'Hadi', nameAr: 'هادي صلاح هادي',
    look: { shirt: '#eef2f6', trousers: '#23272d', skin: '#a8764f', hair: '#0f0c0a', bag: '#3a2a20', beard: false, glasses: true },
  },
];

export const FOLLOW_BEHIND = .45, FOLLOW_SIDE = 1.15;  // metres: the friend walks beside you, a half step back, on your right
const CATCH_UP = 3, TELEPORT = 18;

/** The point beside and behind the leader where the friend walks. */
export function followPoint(leader) {
  const forward = { x: -Math.sin(leader.yaw), z: -Math.cos(leader.yaw) }, right = { x: Math.cos(leader.yaw), z: -Math.sin(leader.yaw) };
  return { x: leader.x - forward.x * FOLLOW_BEHIND + right.x * FOLLOW_SIDE, z: leader.z - forward.z * FOLLOW_BEHIND + right.z * FOLLOW_SIDE };
}

/**
 * Walk the friend toward the leader's side with the same Walker physics the
 * player uses (so walls stop him too). He runs to catch up, and if he is left
 * far behind (stuck behind a wall) he rejoins at the leader's side.
 */
export function followLeader(friend, leader, dt) {
  const target = followPoint(leader);
  const d = Math.hypot(target.x - friend.x, target.z - friend.z);
  if (d > TELEPORT) { friend.place(target.x, target.z, leader.yaw); return friend; }
  if (d > .45) {
    // Walker.step moves relative to a camera yaw; aim that "camera" at the target.
    const yaw = Math.atan2(-(target.x - friend.x), -(target.z - friend.z));
    // Walk at the leader's pace, a little faster the further behind he is.
    const pace = Math.min(RUN_SPEED, Math.max(.9, leader.speed + (d - .3) * (d > CATCH_UP ? 2.5 : 1.5)));
    friend.step({ forward: true, pace }, yaw, dt);
  } else {
    friend.step({}, leader.yaw, dt);
    friend.yaw += Math.atan2(Math.sin(leader.yaw - friend.yaw), Math.cos(leader.yaw - friend.yaw)) * Math.min(1, dt * 3);
  }
  return friend;
}

/** A floating name tag; the played student's tag is mint with "(you)". */
export function nameTag(member) {
  const texture = active => canvasTexture(512, 128, (ctx, w, h) => {
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = active ? '#0f2a24e6' : '#0b161ccc';
    ctx.beginPath(); ctx.roundRect(8, 18, w - 16, h - 36, 40); ctx.fill();
    ctx.strokeStyle = active ? '#a3eed1' : '#9baeb5'; ctx.lineWidth = 5; ctx.stroke();
    ctx.fillStyle = active ? '#a3eed1' : '#eff8f2'; ctx.font = '600 46px Inter, Arial, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(active ? `${member.short} (you)` : member.short, w / 2, h / 2 + 2);
  });
  const maps = { true: texture(true), false: texture(false) };
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: maps.false, transparent: true, depthWrite: false }));
  sprite.scale.set(1.1, .275, 1); sprite.position.y = 2.12; sprite.renderOrder = 5;
  sprite.userData.setActive = active => { sprite.material.map = maps[active]; };
  return sprite;
}

/**
 * Sit a person (from createPerson) in a car seat: thighs forward, shins down,
 * driver's hands on the wheel. Scaled a little so heads clear the low roof.
 */
export function seatPerson(person, driver) {
  const j = person.userData.joints;
  person.scale.setScalar(.86);
  person.children.filter(c => c.isMesh && c.geometry.type === 'CircleGeometry').forEach(c => { c.visible = false; });  // ground shadow
  j.hips.position.y = .96; j.spine.rotation.x = .12;
  for (const [hip, knee] of [[j.hipL, j.kneeL], [j.hipR, j.kneeR]]) { hip.rotation.x = 1.45; knee.rotation.x = -1.35; }
  for (const [shoulder, elbow] of [[j.shoulderL, j.elbowL], [j.shoulderR, j.elbowR]]) {
    shoulder.rotation.set(driver ? .95 : .35, 0, 0); elbow.rotation.x = driver ? .55 : 1.1;
  }
  j.head.rotation.y = 0;
  return person;
}
