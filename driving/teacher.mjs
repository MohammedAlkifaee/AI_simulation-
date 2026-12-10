import * as THREE from './vendor/three.module.min.js';
import { canvasTexture } from './materials.mjs';
import { blobTexture } from './actors.mjs';

// The teacher who waits at the main entrance of the College of Computer
// Science & Mathematics. She wears black, a blue-and-rose patterned headscarf
// and glasses, and hands Mohammad and Hadi their group's marked paper: 30/30, A++.

export const GIVE_DISTANCE = 2.4;     // metres: close enough to take the paper
const NOTICE_DISTANCE = 14;           // she turns to face the student from here
const REARM_DISTANCE = 12;            // walk this far away and she has the paper ready again

/** A watercolour silk print in blues, white and dusty rose. */
function scarfTexture() {
  return canvasTexture(512, 512, (ctx, w, h) => {
    ctx.fillStyle = '#e9eef3'; ctx.fillRect(0, 0, w, h);
    const blots = [['#2f56a3', 26], ['#6f95cc', 22], ['#a9c6e3', 20], ['#c98f93', 14], ['#8a99ad', 10], ['#f7f8fa', 16], ['#1d3f86', 10]];
    let seed = 7;
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (const [color, count] of blots) for (let i = 0; i < count; i++) {
      const x = random() * w, y = random() * h, r = 30 + random() * 90;
      const g = ctx.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, color + 'dd'); g.addColorStop(.6, color + '66'); g.addColorStop(1, color + '00');
      ctx.fillStyle = g; ctx.beginPath(); ctx.ellipse(x, y, r, r * (.5 + random() * .6), random() * Math.PI, 0, Math.PI * 2); ctx.fill();
    }
  });
}

/** The marked paper: the grade circled in red ink. */
export function paperTexture() {
  return canvasTexture(420, 594, (ctx, w, h) => {
    ctx.fillStyle = '#fbfaf5'; ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#c9d6e6'; ctx.lineWidth = 2;
    for (let y = 150; y < h - 30; y += 26) { ctx.beginPath(); ctx.moveTo(30, y); ctx.lineTo(w - 30, y); ctx.stroke(); }
    ctx.fillStyle = '#2a3550'; ctx.font = 'bold 22px Arial'; ctx.textAlign = 'center';
    ctx.fillText('University of Kufa', w / 2, 40);
    ctx.font = '16px Arial'; ctx.fillText('Computer Science & Mathematics', w / 2, 64);
    ctx.fillStyle = '#45526a'; ctx.font = '15px Arial'; ctx.fillText('Mohammad Abbas Shareef  ·  Hadi Salah Hadi', w / 2, 100);
    ctx.fillStyle = '#d0262d';
    ctx.fillStyle = '#d0262d'; ctx.strokeStyle = '#d0262d'; ctx.lineWidth = 6;
    ctx.beginPath(); ctx.ellipse(w / 2, 300, 150, 92, -.08, 0, Math.PI * 2); ctx.stroke();
    ctx.font = 'bold 92px Georgia, serif'; ctx.fillText('30/30', w / 2, 300);
    ctx.font = 'bold 64px Georgia, serif'; ctx.fillText('A++', w / 2, 372);
    ctx.font = 'italic 30px Georgia, serif'; ctx.fillText('Excellent!', w / 2, 480);
  });
}

/** Black clothes, patterned headscarf, glasses; joints for the head and arms. */
export function createTeacher() {
  const teacher = new THREE.Group(); teacher.name = 'Teacher';
  const mat = (color, roughness = .8) => new THREE.MeshStandardMaterial({ color, roughness });
  const black = mat('#141416', .75), skin = mat('#d6a688', .6), frame = mat('#0c0c0d', .3), white = mat('#f4f1ea', .3);
  const scarf = new THREE.MeshStandardMaterial({ map: scarfTexture(), roughness: .45, side: THREE.DoubleSide });
  const lathe = (points, segments = 20) => new THREE.LatheGeometry(points.map(([r, y]) => new THREE.Vector2(r, y)), segments);
  const part = (geometry, material, x, y, z, parent) => {
    const mesh = new THREE.Mesh(geometry, material); mesh.position.set(x, y, z); mesh.castShadow = true; parent.add(mesh); return mesh;
  };
  // Long black skirt to the ankles, with shoes showing at the hem.
  part(lathe([[.15, .98], [.19, .7], [.24, .2], [.26, .04], [0, .04]]), black, 0, 0, 0, teacher).scale.set(1, 1, .82);
  for (const x of [-.08, .08]) part(new THREE.BoxGeometry(.09, .06, .22), mat('#0a0a0b', .4), x, .03, -.06, teacher);
  const spine = new THREE.Group(); spine.position.y = .98; teacher.add(spine);
  // Black jacket, buttoned, a little longer than the waist.
  part(lathe([[0, -.12], [.18, -.12], [.165, .05], [.17, .25], [.18, .38], [.18, .45], [.14, .51], [.05, .54], [0, .54]]), black, 0, 0, 0, spine).scale.set(1.12, 1, .68);
  for (let i = 0; i < 3; i++) part(new THREE.SphereGeometry(.012, 8, 6), mat('#3b3b3e', .3), 0, .08 + i * .1, -.125, spine);
  const head = new THREE.Group(); head.position.y = .72; spine.add(head);
  part(new THREE.CylinderGeometry(.068, .078, .14, 14), scarf, 0, -.11, .005, head);                    // scarf over the neck
  part(new THREE.SphereGeometry(.1, 22, 16), skin, 0, 0, 0, head).scale.set(.86, 1.08, 1);
  for (const x of [-1, 1]) {
    part(new THREE.SphereGeometry(.013, 10, 8), white, x * .033, .014, -.09, head);
    part(new THREE.SphereGeometry(.0075, 8, 6), mat('#2a1d16', .5), x * .033, .014, -.1, head);
    part(new THREE.BoxGeometry(.034, .007, .01), mat('#3a2a22', .7), x * .034, .04, -.094, head).rotation.z = -x * .08;
    // Glasses: dark rectangular-rounded rims and temples to the scarf.
    const rim = part(new THREE.TorusGeometry(.026, .0048, 6, 18), frame, x * .034, .013, -.104, head); rim.scale.set(1.15, .78, 1);
    part(new THREE.BoxGeometry(.005, .005, .1), frame, x * .064, .018, -.055, head);
  }
  part(new THREE.BoxGeometry(.016, .005, .005), frame, 0, .016, -.106, head);                          // bridge
  part(new THREE.ConeGeometry(.016, .042, 8), skin, 0, -.008, -.104, head).rotation.x = -Math.PI / 2 + .25; // nose
  part(new THREE.BoxGeometry(.03, .007, .006), mat('#a2625a', .5), 0, -.05, -.093, head);                 // lips
  // The headscarf: a hood framing the face, folds under the chin and a drape over the shoulders.
  part(new THREE.SphereGeometry(.122, 22, 14, Math.PI * 1.72, Math.PI * 1.56, 0, Math.PI * .8), scarf, 0, .004, .008, head).scale.set(.94, 1.1, 1.04);
  part(lathe([[.075, .27], [.12, .2], [.2, .07], [.215, 0], [.2, -.01]]), scarf, 0, .37, 0, spine).scale.set(1.12, 1, .84);
  part(new THREE.PlaneGeometry(.15, .3), scarf, -.06, .3, -.128, spine).rotation.set(-.1, 0, .1);      // front fold
  // Arms in black sleeves; the right hand holds the paper.
  const arm = (x) => {
    const shoulder = new THREE.Group(); shoulder.position.set(x, .48, 0); spine.add(shoulder);
    part(new THREE.CapsuleGeometry(.05, .2, 4, 10), black, 0, -.15, 0, shoulder);
    const elbow = new THREE.Group(); elbow.position.y = -.29; shoulder.add(elbow);
    part(new THREE.CapsuleGeometry(.044, .19, 4, 10), black, 0, -.13, 0, elbow);
    part(new THREE.SphereGeometry(.04, 10, 8), skin, 0, -.29, 0, elbow).scale.set(.8, 1.15, .55);
    return [shoulder, elbow];
  };
  const [shoulderL, elbowL] = arm(-.215), [shoulderR, elbowR] = arm(.215);
  const paper = new THREE.Mesh(new THREE.PlaneGeometry(.21, .297), new THREE.MeshStandardMaterial({ map: paperTexture(), roughness: .9, side: THREE.DoubleSide }));
  paper.position.set(0, -.41, -.03); paper.rotation.set(0, Math.PI, 0); paper.castShadow = true; elbowR.add(paper);
  teacher.userData = { joints: { spine, head, shoulderL, elbowL, shoulderR, elbowR }, paper };
  const shadow = new THREE.Mesh(new THREE.CircleGeometry(.42, 20), new THREE.MeshBasicMaterial({ map: blobTexture(), color: '#000', transparent: true, depthWrite: false }));
  shadow.rotation.x = -Math.PI / 2; shadow.position.y = .02; teacher.add(shadow);
  return teacher;
}

const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));

/**
 * The teacher standing at `spot` ({x, z, facing: outward unit vector}). She
 * turns to a student who comes near, holds out the paper, and reports when the
 * student is close enough to take it (once per visit).
 */
export class Teacher {
  constructor(group, spot, collision, model = createTeacher()) {
    this.x = spot.x; this.z = spot.z;
    this.homeYaw = Math.atan2(-spot.facing.x, -spot.facing.z);
    this.yaw = this.homeYaw; this.offer = 0; this.given = false;
    this.model = model; this.model.position.set(this.x, 0, this.z); this.model.rotation.y = this.yaw;
    group.add(this.model);
    collision?.addCircle(this.x, this.z, .34, 10);
  }

  distanceTo(p) { return Math.hypot(p.x - this.x, p.z - this.z); }

  /** Animate toward `student` (the walker on foot, or null in the car). */
  update(dt, time, student) {
    const d = student ? this.distanceTo(student) : Infinity;
    if (this.given && d > REARM_DISTANCE) this.given = false;
    const target = d < NOTICE_DISTANCE ? Math.atan2(-(student.x - this.x), -(student.z - this.z)) : this.homeYaw;
    this.yaw += wrap(target - this.yaw) * Math.min(1, dt * 3);
    this.offer += ((d < 5 && !this.given ? 1 : 0) - this.offer) * Math.min(1, dt * 4);
    const j = this.model.userData.joints;
    this.model.rotation.y = this.yaw;
    j.spine.position.y = .98 + Math.sin(time * .0018) * .004;                       // breathing
    j.head.rotation.x = -.06 * this.offer;
    j.shoulderR.rotation.set(1.05 * this.offer, 0, .06);
    j.elbowR.rotation.x = .15 + .45 * this.offer;
    j.shoulderL.rotation.set(.12, 0, -.08); j.elbowL.rotation.x = .35;
    this.model.userData.paper.visible = !this.given;
  }

  /** True once when the student is close enough to take the paper. */
  hands(student) {
    if (this.given || !student || this.distanceTo(student) > GIVE_DISTANCE) return false;
    this.given = true;
    return true;
  }
}
