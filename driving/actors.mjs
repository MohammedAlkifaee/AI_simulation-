import * as THREE from './vendor/three.module.min.js';

// The player's car and the on-foot character. Both face local -Z (the
// direction the game moves for yaw = 0) and stand on y = 0.

function bodyProfile() {
  // Side silhouette of a compact sedan below the beltline, metres; x < 0 is the nose.
  const s = new THREE.Shape();
  s.moveTo(-2.3, .32);
  s.lineTo(-2.36, .66); s.quadraticCurveTo(-2.32, .86, -2.06, .9);
  s.lineTo(-1.3, 1.0); s.lineTo(1.4, 1.0);
  s.lineTo(2.2, .96); s.quadraticCurveTo(2.36, .9, 2.36, .66);
  s.lineTo(2.3, .32); s.closePath();
  return s;
}

function greenhouseProfile() {
  const s = new THREE.Shape();
  s.moveTo(-1.3, .98); s.quadraticCurveTo(-.86, 1.38, -.5, 1.43); s.lineTo(.62, 1.43);
  s.quadraticCurveTo(1.0, 1.4, 1.42, .98); s.closePath();
  return s;
}

export function createCar(color = '#2f6f73') {
  const car = new THREE.Group(); car.name = 'Player car';
  const paint = new THREE.MeshStandardMaterial({ color, metalness: .62, roughness: .28, envMapIntensity: 1.3 });
  const glass = new THREE.MeshStandardMaterial({ color: '#16242a', metalness: .9, roughness: .08, envMapIntensity: 1.8 });
  const trim = new THREE.MeshStandardMaterial({ color: '#15191b', roughness: .55 });
  const chrome = new THREE.MeshStandardMaterial({ color: '#d6dcdc', metalness: 1, roughness: .18 });
  const rubber = new THREE.MeshStandardMaterial({ color: '#1b1d1e', roughness: .92 });
  const rim = new THREE.MeshStandardMaterial({ color: '#b8c0c2', metalness: .85, roughness: .3 });
  const head = new THREE.MeshStandardMaterial({ color: '#fff9e8', emissive: '#fff3d0', emissiveIntensity: .7 });
  const tail = new THREE.MeshStandardMaterial({ color: '#7a1010', emissive: '#ff1d10', emissiveIntensity: .35 });
  const body = new THREE.Mesh(new THREE.ExtrudeGeometry(bodyProfile(), { depth: 1.62, bevelEnabled: true, bevelThickness: .12, bevelSize: .08, bevelSegments: 3, curveSegments: 10 }), paint);
  body.geometry.translate(0, 0, -.81); body.rotation.y = -Math.PI / 2; body.castShadow = body.receiveShadow = true;
  car.add(body);
  // Greenhouse: windscreen, side and rear glass, capped by a painted roof and pillars.
  const windows = new THREE.Mesh(new THREE.ExtrudeGeometry(greenhouseProfile(), { depth: 1.5, bevelEnabled: true, bevelThickness: .05, bevelSize: .04, bevelSegments: 2, curveSegments: 8 }), glass);
  windows.geometry.translate(0, 0, -.75); windows.rotation.y = -Math.PI / 2; windows.castShadow = true; car.add(windows);
  const roof = new THREE.Mesh(new THREE.BoxGeometry(1.5, .07, 1.16), paint); roof.position.set(0, 1.45, -.06); roof.castShadow = true; car.add(roof);
  for (const side of [-1, 1]) {
    const bPillar = new THREE.Mesh(new THREE.BoxGeometry(.05, .44, .12), paint); bPillar.position.set(side * .79, 1.21, .1); car.add(bPillar);
  }
  const add = (geometry, material, x, y, z, rx = 0, ry = 0, rz = 0) => {
    const mesh = new THREE.Mesh(geometry, material); mesh.position.set(x, y, z); mesh.rotation.set(rx, ry, rz); mesh.castShadow = true; car.add(mesh); return mesh;
  };
  for (const side of [-1, 1]) {
    add(new THREE.BoxGeometry(.32, .14, .06), head, side * .6, .78, -2.44);
    add(new THREE.BoxGeometry(.36, .12, .05), tail, side * .62, .82, 2.44);
    add(new THREE.BoxGeometry(.06, .04, 1.9), chrome, side * .93, .74, .05);          // waist chrome
    const mirror = add(new THREE.BoxGeometry(.2, .12, .1), paint, side * 1.0, 1.08, -.86);
    mirror.rotation.y = side * .25;
    add(new THREE.BoxGeometry(.02, .04, .16), trim, side * .935, .92, -.02);           // door handles
    add(new THREE.BoxGeometry(.02, .04, .16), trim, side * .935, .92, .86);
  }
  add(new THREE.BoxGeometry(1.0, .16, .05), trim, 0, .56, -2.47);   // grille
  add(new THREE.BoxGeometry(1.9, .22, .14), trim, 0, .4, -2.42);    // front bumper
  add(new THREE.BoxGeometry(1.9, .22, .14), trim, 0, .42, 2.42);    // rear bumper
  add(new THREE.BoxGeometry(.52, .12, .02), new THREE.MeshStandardMaterial({ color: '#f1f0e6', roughness: .5 }), 0, .55, 2.5); // plate
  // Wheels: a pivot per wheel lets the front pair steer while all four roll.
  const tyre = new THREE.CylinderGeometry(.36, .36, .26, 24); tyre.rotateZ(Math.PI / 2);
  const hub = new THREE.CylinderGeometry(.22, .22, .27, 12); hub.rotateZ(Math.PI / 2);
  const spoke = new THREE.BoxGeometry(.28, .05, .4);
  car.userData.wheels = [];
  for (const [x, z, front] of [[-.84, -1.42, true], [.84, -1.42, true], [-.84, 1.38, false], [.84, 1.38, false]]) {
    const pivot = new THREE.Group(); pivot.position.set(x, .36, z); car.add(pivot);
    const wheel = new THREE.Group(); pivot.add(wheel);
    const t = new THREE.Mesh(tyre, rubber); t.castShadow = true; wheel.add(t);
    wheel.add(new THREE.Mesh(hub, rim));
    for (let i = 0; i < 3; i++) { const s = new THREE.Mesh(spoke, rim); s.rotation.x = i * Math.PI / 3; wheel.add(s); }
    car.userData.wheels.push({ pivot, wheel, front });
  }
  const shadow = new THREE.Mesh(new THREE.PlaneGeometry(2.3, 5), new THREE.MeshBasicMaterial({ color: '#000', transparent: true, opacity: .28, depthWrite: false }));
  shadow.rotation.x = -Math.PI / 2; shadow.position.y = .03; car.add(shadow);
  car.userData.brake = tail;
  car.userData.roll = 0;
  return car;
}

/** Place the car model on the driving model's state and animate wheels and brake lights. */
export function updateCar(model, car, dt, braking) {
  model.position.set(car.x, 0, car.z);
  model.rotation.y = car.yaw;
  model.userData.roll += car.speed * dt / .36;
  for (const { pivot, wheel, front } of model.userData.wheels) {
    wheel.rotation.x = -model.userData.roll;
    pivot.rotation.y = front ? car.steer * .45 : 0;
  }
  model.userData.brake.emissiveIntensity = braking ? 1.6 : .35;
}

export function createPerson({ shirt = '#dfe7ea', trousers = '#2b3640', skin = '#c08a63', hair = '#1b1612' } = {}) {
  const person = new THREE.Group(); person.name = 'Player';
  const mat = color => new THREE.MeshStandardMaterial({ color, roughness: .8 });
  const cloth = mat(shirt), legs = mat(trousers), body = mat(skin), dark = mat(hair), shoe = mat('#141414'), belt = mat('#3a2a1d');
  const part = (geometry, material, x, y, z, parent = person) => {
    const mesh = new THREE.Mesh(geometry, material); mesh.position.set(x, y, z); mesh.castShadow = true; parent.add(mesh); return mesh;
  };
  const torso = part(new THREE.CapsuleGeometry(.19, .4, 4, 12), cloth, 0, 1.29, 0); torso.scale.set(1.12, 1, .68);
  part(new THREE.CylinderGeometry(.205, .2, .07, 14), belt, 0, 1.0, 0).scale.set(1.08, 1, .7);
  part(new THREE.TorusGeometry(.085, .025, 6, 14), cloth, 0, 1.6, 0).rotation.x = Math.PI / 2;
  part(new THREE.CylinderGeometry(.065, .075, .11, 10), body, 0, 1.63, 0);
  const head = part(new THREE.SphereGeometry(.125, 18, 14), body, 0, 1.775, 0); head.scale.set(.9, 1.1, 1);
  const hairCap = part(new THREE.SphereGeometry(.133, 18, 12, 0, Math.PI * 2, 0, Math.PI * .4), dark, 0, 1.79, .012); hairCap.scale.set(.94, 1.05, 1.02);
  part(new THREE.SphereGeometry(.128, 14, 10, 0, Math.PI * 2, Math.PI * .3, Math.PI * .4), dark, 0, 1.78, .02).rotation.x = .5;  // back of the hair
  for (const x of [-.042, .042]) part(new THREE.SphereGeometry(.015, 8, 6), dark, x, 1.79, -.117);  // eyes
  for (const x of [-.042, .042]) part(new THREE.BoxGeometry(.04, .012, .02), dark, x, 1.814, -.115);  // brows
  part(new THREE.ConeGeometry(.018, .05, 6), body, 0, 1.765, -.122).rotation.x = -Math.PI / 2;
  const limb = (x, y, upper, lower, radius, upperMaterial, lowerMaterial, footMaterial) => {
    const pivot = new THREE.Group(); pivot.position.set(x, y, 0); person.add(pivot);
    part(new THREE.CapsuleGeometry(radius, upper, 4, 8), upperMaterial, 0, -upper / 2 - radius * .3, 0, pivot);
    part(new THREE.CapsuleGeometry(radius * .9, lower, 4, 8), lowerMaterial, 0, -upper - lower / 2 - radius * .7, 0, pivot);
    if (footMaterial) part(new THREE.BoxGeometry(.11, .07, .26), footMaterial, 0, -upper - lower - radius - .03, -.05, pivot);
    return pivot;
  };
  const legL = limb(-.1, .95, .38, .36, .078, legs, legs, shoe), legR = limb(.1, .95, .38, .36, .078, legs, legs, shoe);
  const armL = limb(-.275, 1.53, .24, .24, .056, cloth, body), armR = limb(.275, 1.53, .24, .24, .056, cloth, body);
  person.userData.limbs = { legL, legR, armL, armR, torso };
  const shadow = new THREE.Mesh(new THREE.CircleGeometry(.4, 16), new THREE.MeshBasicMaterial({ color: '#000', transparent: true, opacity: .25, depthWrite: false }));
  shadow.rotation.x = -Math.PI / 2; shadow.position.y = .02; person.add(shadow);
  return person;
}

export function updatePerson(model, walker, time) {
  model.position.set(walker.x, 0, walker.z);
  model.rotation.y = walker.yaw;
  const { legL, legR, armL, armR, torso } = model.userData.limbs;
  const swing = Math.min(1, walker.speed / 2.2) * (walker.speed > 3 ? .85 : .6);
  const phase = walker.phase;
  legL.rotation.x = Math.sin(phase) * swing; legR.rotation.x = -Math.sin(phase) * swing;
  armL.rotation.x = -Math.sin(phase) * swing * .9; armR.rotation.x = Math.sin(phase) * swing * .9;
  armL.rotation.z = -.08; armR.rotation.z = .08;
  const idle = walker.moving ? 0 : Math.sin(time * .002) * .008;
  model.position.y = Math.abs(Math.cos(phase)) * swing * .05 + idle;
  torso.rotation.x = walker.speed > 3 ? -.12 : 0;
}
