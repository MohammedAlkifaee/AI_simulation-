import * as THREE from './vendor/three.module.min.js';
import { canvasTexture } from './materials.mjs';

// The player's car and the on-foot character. Both face local −Z (the
// direction the game moves for yaw = 0) and stand on y = 0. Units are metres.

// ------------------------------------------------------------------ car
const WHEEL_X = .8, FRONT_AXLE = -1.42, REAR_AXLE = 1.38, WHEEL_R = .34;

function bodyProfile() {
  // Side silhouette below the beltline (x < 0 is the nose), with wheel arches.
  const s = new THREE.Shape();
  const arch = cx => {
    for (let i = 0; i <= 14; i++) {
      const a = Math.PI * i / 14;
      s.lineTo(cx + Math.cos(a) * .43, .3 + Math.sin(a) * .43);
    }
  };
  s.moveTo(2.3, .3);
  s.lineTo(REAR_AXLE + .43, .3); arch(REAR_AXLE);
  s.lineTo(FRONT_AXLE + .43, .3); arch(FRONT_AXLE);
  s.lineTo(-2.28, .3);
  s.quadraticCurveTo(-2.4, .34, -2.4, .58);
  s.quadraticCurveTo(-2.38, .82, -2.2, .87);
  s.lineTo(-1.26, 1.0); s.lineTo(1.42, 1.0);
  s.quadraticCurveTo(2.2, .99, 2.32, .9);
  s.quadraticCurveTo(2.4, .78, 2.38, .55);
  s.closePath();
  return s;
}

function greenhouseProfile() {
  const s = new THREE.Shape();
  s.moveTo(-1.24, .98); s.quadraticCurveTo(-.84, 1.36, -.46, 1.42); s.lineTo(.6, 1.42);
  s.quadraticCurveTo(1.02, 1.39, 1.4, .98); s.closePath();
  return s;
}

function plateTexture() {
  return canvasTexture(256, 64, (ctx, w, h) => {
    ctx.fillStyle = '#f4f4ef'; ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#222'; ctx.lineWidth = 4; ctx.strokeRect(3, 3, w - 6, h - 6);
    ctx.fillStyle = '#1f3a8a'; ctx.fillRect(3, 3, 40, h - 6);
    ctx.fillStyle = '#111'; ctx.font = 'bold 34px Arial'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('KUFA 2008', w / 2 + 18, h / 2 + 2);
  });
}

export function blobTexture() {
  return canvasTexture(64, 128, (ctx, w, h) => {
    const g = ctx.createRadialGradient(w / 2, h / 2, 4, w / 2, h / 2, h / 2);
    g.addColorStop(0, 'rgba(255,255,255,.55)'); g.addColorStop(.7, 'rgba(255,255,255,.25)'); g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
  });
}

export function createCar(color = '#e8ebea') {
  const car = new THREE.Group(); car.name = 'Player car';
  const paint = new THREE.MeshPhysicalMaterial({ color, metalness: .35, roughness: .32, clearcoat: 1, clearcoatRoughness: .08, envMapIntensity: 1.2 });
  const glass = new THREE.MeshPhysicalMaterial({ color: '#0d1418', metalness: .2, roughness: .04, transparent: true, opacity: .82, envMapIntensity: 1.0 });
  const trim = new THREE.MeshStandardMaterial({ color: '#141719', roughness: .6 });
  const chrome = new THREE.MeshStandardMaterial({ color: '#e3e8e8', metalness: 1, roughness: .12 });
  const rubber = new THREE.MeshStandardMaterial({ color: '#1a1b1c', roughness: .95 });
  const alloy = new THREE.MeshStandardMaterial({ color: '#b9c0c3', metalness: .9, roughness: .25 });
  const interior = new THREE.MeshStandardMaterial({ color: '#2a2622', roughness: .9 });
  const lens = new THREE.MeshStandardMaterial({ color: '#f4f8ff', emissive: '#fff6df', emissiveIntensity: .55, roughness: .05 });
  const drl = new THREE.MeshBasicMaterial({ color: '#f2f8ff' });
  const tail = new THREE.MeshStandardMaterial({ color: '#7d0d0d', emissive: '#ff2010', emissiveIntensity: .3, roughness: .2 });
  const add = (geometry, material, x, y, z, rx = 0, ry = 0, rz = 0, parent = car) => {
    const mesh = new THREE.Mesh(geometry, material); mesh.position.set(x, y, z); mesh.rotation.set(rx, ry, rz);
    mesh.castShadow = true; mesh.receiveShadow = true; parent.add(mesh); return mesh;
  };
  const extruded = (shape, depth, bevel, material) => {
    const geometry = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel * .8, bevelSegments: 4, curveSegments: 14 });
    geometry.translate(0, 0, -depth / 2);
    return add(geometry, material, 0, 0, 0, 0, -Math.PI / 2);
  };
  extruded(bodyProfile(), 1.62, .12, paint);
  extruded(greenhouseProfile(), 1.44, .05, glass);
  add(new THREE.BoxGeometry(1.42, .06, 1.08), paint, 0, 1.44, .07);                      // roof panel
  for (const side of [-1, 1]) {
    const x = side * .74;
    add(new THREE.BoxGeometry(.07, .06, .9), paint, x, 1.2, -.84, -.52);                   // A-pillar
    add(new THREE.BoxGeometry(.07, .44, .1), trim, x, 1.2, .1);                            // B-pillar
    add(new THREE.BoxGeometry(.07, .06, .92), paint, x, 1.2, 1.0, .5);                     // C-pillar
    add(new THREE.BoxGeometry(.015, .03, 2.6), chrome, side * .945, .99, -.05);            // window line
    for (const z of [-.5, .62]) add(new THREE.BoxGeometry(.012, .62, .012), trim, side * .955, .66, z);  // door seams
    for (const z of [-.18, .9]) add(new THREE.BoxGeometry(.03, .04, .18), chrome, side * .955, .86, z); // handles
    add(new THREE.BoxGeometry(.012, .03, 3.2), trim, side * .955, .42, 0);                // sill line
    add(new THREE.BoxGeometry(.12, .05, .06), trim, side * .95, 1.0, -.95);                // mirror arm
    add(new THREE.BoxGeometry(.2, .13, .11), paint, side * 1.06, 1.04, -.95, 0, side * .15);
    add(new THREE.BoxGeometry(.42, .13, .1), lens, side * .58, .78, -2.33, 0, side * -.12);   // headlight
    add(new THREE.BoxGeometry(.36, .025, .04), drl, side * .6, .705, -2.36, 0, side * -.12);  // daytime strip
    add(new THREE.BoxGeometry(.36, .14, .08), tail, side * .62, .82, 2.37, 0, side * .14);
    add(new THREE.BoxGeometry(.06, .12, .3), tail, side * .9, .82, 2.22);                      // wraparound
    add(new THREE.CylinderGeometry(.06, .06, .04, 16), lens, side * .62, .44, -2.4, Math.PI / 2);  // fog lights
    for (const z of [FRONT_AXLE, REAR_AXLE]) {                                                     // arch liners
      add(new THREE.CylinderGeometry(.44, .44, .22, 20, 1, true, -Math.PI / 2, Math.PI), trim, side * .72, .3, z, 0, 0, Math.PI / 2);
    }
  }
  add(new THREE.BoxGeometry(1.06, .2, .06), trim, 0, .6, -2.4);                           // grille
  add(new THREE.BoxGeometry(1.1, .03, .07), chrome, 0, .71, -2.41);
  add(new THREE.BoxGeometry(1.9, .14, .12), trim, 0, .33, -2.36);                         // lower lips
  add(new THREE.BoxGeometry(1.9, .14, .12), trim, 0, .34, 2.34);
  add(new THREE.BoxGeometry(1.2, .025, .05), tail, 0, .86, 2.4);                          // light bar
  const plate = new THREE.MeshStandardMaterial({ map: plateTexture(), roughness: .5 });
  add(new THREE.PlaneGeometry(.52, .13), plate, 0, .5, -2.44, 0, Math.PI);
  add(new THREE.PlaneGeometry(.52, .13), plate, 0, .58, 2.415);
  add(new THREE.CylinderGeometry(.035, .035, .16, 10), chrome, .5, .3, 2.36, Math.PI / 2); // exhaust
  // Interior visible through the tinted glass.
  for (const x of [-.36, .36]) {
    add(new THREE.BoxGeometry(.46, .1, .5), interior, x, .74, -.15);
    add(new THREE.BoxGeometry(.46, .58, .1), interior, x, 1.02, .12, -.12);
  }
  add(new THREE.BoxGeometry(1.4, .12, .5), interior, 0, .74, .72);                        // rear bench
  add(new THREE.BoxGeometry(1.5, .2, .4), interior, 0, .96, -.95);                        // dashboard
  add(new THREE.TorusGeometry(.17, .025, 8, 20), trim, -.36, 1.03, -.72, -.4);            // steering wheel
  // Wheels: a pivot per wheel lets the front pair steer while all four roll.
  const tyre = new THREE.CylinderGeometry(WHEEL_R, WHEEL_R, .23, 28); tyre.rotateZ(Math.PI / 2);
  const wall = new THREE.TorusGeometry(WHEEL_R - .05, .05, 8, 28); wall.rotateY(Math.PI / 2);
  const rim = new THREE.CylinderGeometry(.22, .22, .05, 24); rim.rotateZ(Math.PI / 2);
  const disc = new THREE.CylinderGeometry(.17, .17, .05, 20); disc.rotateZ(Math.PI / 2);
  const spoke = new THREE.BoxGeometry(.03, .2, .055); spoke.translate(0, .1, 0);
  const hub = new THREE.CylinderGeometry(.05, .05, .08, 12); hub.rotateZ(Math.PI / 2);
  car.userData.wheels = [];
  for (const [x, z, front] of [[-WHEEL_X, FRONT_AXLE, true], [WHEEL_X, FRONT_AXLE, true], [-WHEEL_X, REAR_AXLE, false], [WHEEL_X, REAR_AXLE, false]]) {
    const pivot = new THREE.Group(); pivot.position.set(x, WHEEL_R, z); car.add(pivot);
    const wheel = new THREE.Group(); pivot.add(wheel);
    add(tyre, rubber, 0, 0, 0, 0, 0, 0, wheel);
    add(wall, rubber, Math.sign(x) * .1, 0, 0, 0, 0, 0, wheel);
    add(disc, trim, 0, 0, 0, 0, 0, 0, wheel);
    const face = new THREE.Group(); face.position.x = Math.sign(x) * .1; wheel.add(face);
    add(rim, alloy, 0, 0, 0, 0, 0, 0, face);
    for (let i = 0; i < 5; i++) add(spoke, alloy, Math.sign(x) * .02, 0, 0, i * Math.PI * 2 / 5, 0, 0, face);
    add(hub, chrome, Math.sign(x) * .02, 0, 0, 0, 0, 0, face);
    car.userData.wheels.push({ pivot, wheel, front });
  }
  const shadow = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 5.2), new THREE.MeshBasicMaterial({ map: blobTexture(), transparent: true, depthWrite: false, color: '#000' }));
  shadow.rotation.x = -Math.PI / 2; shadow.position.y = .03; car.add(shadow);
  car.userData.brake = tail;
  car.userData.roll = 0;
  return car;
}

/** Place the car model on the driving model's state and animate wheels and brake lights. */
export function updateCar(model, car, dt, braking) {
  model.position.set(car.x, 0, car.z);
  model.rotation.y = car.yaw;
  model.userData.roll += car.speed * dt / WHEEL_R;
  for (const { pivot, wheel, front } of model.userData.wheels) {
    wheel.rotation.x = -model.userData.roll;
    pivot.rotation.y = front ? car.steer * .45 : 0;
  }
  model.userData.brake.emissiveIntensity = braking ? 1.8 : .3;
}

// ------------------------------------------------------------- student
/**
 * A university student in the uniform worn on Iraqi campuses: white long-sleeved
 * shirt, dark trousers, black shoes, belt and backpack. Hips, knees, shoulders
 * and elbows are joints for the walk and run cycles.
 */
export function createPerson({ shirt = '#f1f2ef', trousers = '#2e3236', skin = '#b98461', hair = '#16110e', bag = '#22344d', beard = true, glasses = false } = {}) {
  const person = new THREE.Group(); person.name = 'Player';
  const mat = (color, roughness = .8) => new THREE.MeshStandardMaterial({ color, roughness });
  const cloth = mat(shirt, .9), legs = mat(trousers, .85), body = mat(skin, .6), dark = mat(hair, .7);
  const shoe = mat('#0f0f10', .4), belt = mat('#1c1611', .5), pack = mat(bag, .8), white = mat('#f4f1ea', .3);
  const part = (geometry, material, x, y, z, parent) => {
    const mesh = new THREE.Mesh(geometry, material); mesh.position.set(x, y, z); mesh.castShadow = true; parent.add(mesh); return mesh;
  };
  const hips = new THREE.Group(); hips.position.y = .96; person.add(hips);
  const spine = new THREE.Group(); spine.position.y = .04; hips.add(spine);
  // Torso: a lathed shirt shape (waist → chest → shoulders), flattened front-to-back.
  const profile = [[0, 0], [.15, 0], [.16, .1], [.175, .25], [.19, .38], [.19, .46], [.15, .52], [.06, .55], [0, .55]].map(([r, y]) => new THREE.Vector2(r, y));
  part(new THREE.LatheGeometry(profile, 18), cloth, 0, 0, 0, spine).scale.set(1.12, 1, .66);
  part(new THREE.CylinderGeometry(.165, .165, .05, 18), belt, 0, 0, 0, spine).scale.set(1.08, 1, .7);
  part(new THREE.BoxGeometry(.04, .03, .02), mat('#b9a36a', .3), 0, 0, -.12, spine);                // buckle
  part(new THREE.CylinderGeometry(.008, .008, .4, 6), white, 0, .27, -.124, spine);                  // placket
  part(new THREE.TorusGeometry(.075, .022, 6, 16), cloth, 0, .55, -.005, spine).rotation.x = Math.PI / 2 - .2; // collar
  part(new THREE.BoxGeometry(.3, .38, .14), pack, 0, .3, .17, spine);                                // backpack
  for (const x of [-.1, .1]) part(new THREE.BoxGeometry(.035, .4, .03), pack, x, .3, .1, spine).rotation.x = .1;
  part(new THREE.CylinderGeometry(.052, .06, .1, 12), body, 0, .6, 0, spine);                       // neck
  const head = new THREE.Group(); head.position.y = .72; spine.add(head);
  part(new THREE.SphereGeometry(.105, 22, 16), body, 0, 0, 0, head).scale.set(.88, 1.08, 1);
  part(new THREE.SphereGeometry(.08, 16, 12), body, 0, -.05, -.02, head).scale.set(.95, .8, 1);           // jaw
  if (beard) part(new THREE.SphereGeometry(.084, 16, 10, 0, Math.PI * 2, Math.PI * .45, Math.PI * .35), mat('#3a2b22', .9), 0, -.052, -.02, head)
    .scale.set(.96, .82, 1.02);                                                                              // short beard
  if (glasses) {
    const rim = mat('#151617', .3);
    for (const x of [-1, 1]) {
      part(new THREE.TorusGeometry(.024, .004, 6, 16), rim, x * .034, .012, -.106, head).scale.set(1.2, .8, 1);
      part(new THREE.BoxGeometry(.004, .004, .1), rim, x * .066, .016, -.057, head);
    }
    part(new THREE.BoxGeometry(.016, .004, .004), rim, 0, .014, -.108, head);
  }
  part(new THREE.SphereGeometry(.112, 20, 12, 0, Math.PI * 2, 0, Math.PI * .45), dark, 0, .012, .008, head).scale.set(.92, 1.08, 1.02);
  part(new THREE.SphereGeometry(.108, 16, 10, 0, Math.PI * 2, Math.PI * .3, Math.PI * .32), dark, 0, 0, .012, head).rotation.x = .55;
  for (const x of [-1, 1]) {
    part(new THREE.SphereGeometry(.022, 8, 6), body, x * .094, -.005, .005, head).scale.set(.5, 1, .8);   // ears
    part(new THREE.SphereGeometry(.014, 10, 8), white, x * .034, .012, -.093, head);                       // eyes
    part(new THREE.SphereGeometry(.008, 8, 6), dark, x * .034, .012, -.103, head);
    part(new THREE.BoxGeometry(.036, .009, .012), dark, x * .035, .036, -.097, head).rotation.z = -x * .1; // brows
  }
  part(new THREE.ConeGeometry(.017, .045, 8), body, 0, -.01, -.11, head).rotation.x = -Math.PI / 2 + .25;    // nose
  // Limbs with two joints each.
  const limb = (parent, x, y, upper, lower, r, upperMat, lowerMat, end) => {
    const top = new THREE.Group(); top.position.set(x, y, 0); parent.add(top);
    part(new THREE.CapsuleGeometry(r, upper - r * 2, 4, 10), upperMat, 0, -upper / 2, 0, top);
    const joint = new THREE.Group(); joint.position.y = -upper; top.add(joint);
    part(new THREE.CapsuleGeometry(r * .86, lower - r * 1.6, 4, 10), lowerMat, 0, -lower / 2, 0, joint);
    end(joint, -lower);
    return [top, joint];
  };
  const foot = (joint, y) => part(new THREE.BoxGeometry(.1, .07, .26), shoe, 0, y - .03, -.05, joint);
  const hand = (joint, y) => {
    part(new THREE.SphereGeometry(.042, 10, 8), body, 0, y - .02, 0, joint).scale.set(.8, 1.2, .55);
    part(new THREE.CylinderGeometry(.04, .04, .04, 10), cloth, 0, y + .04, 0, joint);                     // cuff
  };
  const [hipL, kneeL] = limb(hips, -.095, 0, .45, .45, .07, legs, legs, foot);
  const [hipR, kneeR] = limb(hips, .095, 0, .45, .45, .07, legs, legs, foot);
  const [shoulderL, elbowL] = limb(spine, -.215, .49, .29, .27, .048, cloth, cloth, hand);
  const [shoulderR, elbowR] = limb(spine, .215, .49, .29, .27, .048, cloth, cloth, hand);
  person.userData.joints = { hips, spine, head, hipL, kneeL, hipR, kneeR, shoulderL, elbowL, shoulderR, elbowR };
  const shadow = new THREE.Mesh(new THREE.CircleGeometry(.42, 20), new THREE.MeshBasicMaterial({ map: blobTexture(), color: '#000', transparent: true, depthWrite: false }));
  shadow.rotation.x = -Math.PI / 2; shadow.position.y = .02; person.add(shadow);
  return person;
}

/** Walk and run cycles: hips swing, knees bend in the swing phase, arms counter-swing. */
export function updatePerson(model, walker, time) {
  model.position.set(walker.x, 0, walker.z);
  model.rotation.y = walker.yaw;
  poseStudent(model.userData.joints, walker.phase, walker.speed, time);
}

export function poseStudent(j, phase, speed, time) {
  const running = speed > 3.2, amount = Math.min(1, speed / 2.1);
  const stride = (running ? .75 : .45) * amount, s = Math.sin(phase), c = Math.cos(phase);
  j.hipL.rotation.x = s * stride; j.hipR.rotation.x = -s * stride;
  // The knee folds while that leg swings forward, and straightens for the stance.
  j.kneeL.rotation.x = -Math.max(0, c) * (running ? 1.4 : .75) * amount;
  j.kneeR.rotation.x = -Math.max(0, -c) * (running ? 1.4 : .75) * amount;
  const arm = (running ? .7 : .38) * amount;
  j.shoulderL.rotation.x = -s * arm; j.shoulderR.rotation.x = s * arm;
  j.shoulderL.rotation.z = -.06; j.shoulderR.rotation.z = .06;
  j.elbowL.rotation.x = running ? 1.3 : .2 + Math.max(0, -s) * .35 * amount;
  j.elbowR.rotation.x = running ? 1.3 : .2 + Math.max(0, s) * .35 * amount;
  j.hips.position.y = .96 + Math.abs(c) * (running ? .05 : .025) * amount + (amount ? 0 : Math.sin(time * .002) * .004);
  j.hips.rotation.y = s * .08 * amount;
  j.spine.rotation.y = -s * .12 * amount;
  j.spine.rotation.x = running ? -.16 : -.02 * amount;
  j.head.rotation.y = s * .05 * amount;
}
