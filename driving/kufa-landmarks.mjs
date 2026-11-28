import * as THREE from './vendor/three.module.min.js';
import { MeshBatch, canvasTexture, signTexture } from './materials.mjs';
import { collegeSign, cofferTexture } from './campus-materials.mjs';
import { FLOOR } from './campus-geometry.mjs';

// Hand-built landmarks of the University of Kufa, measured from satellite
// imagery and photographs (see driving/assets/SOURCES.md).

// ------------------------------------------------------------------ helpers
export function pointedArchShape(width, height, y0 = 0) {
  const s = new THREE.Shape();
  s.moveTo(-width / 2, y0); s.lineTo(-width / 2, y0 + height * .6);
  s.bezierCurveTo(-width / 2, y0 + height * .84, -width * .24, y0 + height * .96, 0, y0 + height);
  s.bezierCurveTo(width * .24, y0 + height * .96, width / 2, y0 + height * .84, width / 2, y0 + height * .6);
  s.lineTo(width / 2, y0); s.closePath();
  return s;
}

function archPath(width, height) {
  return pointedArchShape(width, height).getPoints(14).reverse();
}

/** Trace an arch opening from (−w/2, y0) up, over the point, and down to (w/2, y0). */
function traceArch(s, width, height, y0 = 0) {
  s.lineTo(-width / 2, y0 + height * .6);
  s.bezierCurveTo(-width / 2, y0 + height * .84, -width * .24, y0 + height * .96, 0, y0 + height);
  s.bezierCurveTo(width * .24, y0 + height * .96, width / 2, y0 + height * .84, width / 2, y0 + height * .6);
  s.lineTo(width / 2, y0);
}

/**
 * A pointed arch band (outer arch minus inner opening) drawn as one contour.
 * A hole touching the outer contour would triangulate across the opening.
 */
export function archBand(width, height, openWidth, openHeight) {
  const s = new THREE.Shape();
  s.moveTo(-width / 2, 0);
  traceArch(s, width, height);
  s.lineTo(openWidth / 2, 0); s.lineTo(openWidth / 2, openHeight * .6);
  s.bezierCurveTo(openWidth / 2, openHeight * .84, openWidth * .24, openHeight * .96, 0, openHeight);
  s.bezierCurveTo(-openWidth * .24, openHeight * .96, -openWidth / 2, openHeight * .84, -openWidth / 2, openHeight * .6);
  s.lineTo(-openWidth / 2, 0); s.closePath();
  return s;
}

/** A wall panel of width × height with a pointed arch cut through it. */
function archPanel(width, height, openWidth, openHeight, depth) {
  const s = new THREE.Shape();
  s.moveTo(-width / 2, 0); s.lineTo(-openWidth / 2, 0);
  traceArch(s, openWidth, openHeight);
  s.lineTo(width / 2, 0); s.lineTo(width / 2, height); s.lineTo(-width / 2, height); s.closePath();
  const geometry = new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: false, curveSegments: 8 });
  geometry.translate(0, 0, -depth / 2);
  return geometry;
}

/** A segmental (shallow round) arch ring of radial bricks, like the CS & Math passage. */
function segmentalArch(span, rise, thickness, depth) {
  const radius = (span * span / 4 + rise * rise) / (2 * rise), cy = rise - radius, half = Math.asin(span / 2 / radius);
  const s = new THREE.Shape();
  const steps = 18;
  for (let i = 0; i <= steps; i++) {
    const a = Math.PI / 2 + half - 2 * half * i / steps;
    const p = [Math.cos(a) * (radius + thickness), cy + Math.sin(a) * (radius + thickness)];
    i ? s.lineTo(...p) : s.moveTo(...p);
  }
  for (let i = steps; i >= 0; i--) {
    const a = Math.PI / 2 + half - 2 * half * i / steps;
    s.lineTo(Math.cos(a) * radius, cy + Math.sin(a) * radius);
  }
  s.closePath();
  const geometry = new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: false });
  geometry.translate(0, 0, -depth / 2);
  return { geometry, radius, cy, half };
}

function flagTexture(kind) {
  return canvasTexture(512, 256, (ctx, w, h) => {
    if (kind === 'iraq') {
      ['#ce1126', '#ffffff', '#000000'].forEach((c, i) => { ctx.fillStyle = c; ctx.fillRect(0, i * h / 3, w, h / 3); });
      ctx.fillStyle = '#007a3d'; ctx.font = 'bold 58px "Geeza Pro", Arial'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText('الله أكبر', w / 2, h / 2);
    } else {
      ctx.fillStyle = '#0f5d3b'; ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#e9d9a6'; ctx.font = '600 44px "Geeza Pro", Arial'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText('جامعة الكوفة', w / 2, h * .42); ctx.font = '500 26px Arial'; ctx.fillText('UNIVERSITY OF KUFA', w / 2, h * .68);
    }
  });
}

export function addFlag(group, flags, x, z, height, kind, materials) {
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(.06, .09, height, 8), materials.white);
  pole.position.set(x, height / 2, z); pole.castShadow = true; group.add(pole);
  const flag = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 1.2, 12, 4), new THREE.MeshStandardMaterial({ map: flagTexture(kind), side: THREE.DoubleSide, roughness: .9 }));
  flag.geometry.translate(1.2, 0, 0);
  flag.position.set(x, height - .75, z);
  flag.userData.original = flag.geometry.attributes.position.array.slice();
  group.add(flag); flags.push(flag);
  return flag;
}

function sealMaterial(seal) {
  const texture = seal.clone();
  // UV window around the complete circular emblem in the official image.
  texture.repeat.set(830 / 1772, 830 / 1181); texture.offset.set(470 / 1772, (1181 - 175 - 830) / 1181); texture.needsUpdate = true;
  return new THREE.MeshStandardMaterial({ map: texture, roughness: .5, metalness: .1 });
}

function emblem(group, seal, materials, x, y, z, radius, rotationY) {
  const holder = new THREE.Group(); holder.position.set(x, y, z); holder.rotation.y = rotationY; group.add(holder);
  const medal = new THREE.Mesh(new THREE.CircleGeometry(radius, 48), sealMaterial(seal)); medal.position.z = .04; holder.add(medal);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(radius + .05, .08, 8, 48), materials.gold); ring.position.z = .04; holder.add(ring);
  return holder;
}

function plaqueMesh(texture, width, height) {
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, height), new THREE.MeshStandardMaterial({ map: texture, roughness: .55 }));
  return mesh;
}

// ---------------------------------------------------------- ring colleges
// Dimensions measured on satellite imagery of the CS & Math college (and its
// twin, the College of Engineering): a 76 m circular two-storey arcade threads
// four radial arms. Each arm is an inner block inside the ring and a wider
// three-storey wing outside it.
export const RING = { inner: 34, outer: 38, arcade: 4.6, top: 8.6 };
export const ARM = {
  inner: { x0: 14, x1: 33.6, z0: -8.5, z1: 8.5, floors: 3 },
  wing: { x0: 38.4, x1: 60, z0: -15, z1: 17, floors: 3 },
  annex: { x0: 51, x1: 60, z0: 17, z1: 23.5, floors: 1 },
  passage: 2.7,          // half width of the passage through each wing
  passageHeight: 4.9,
};
export const MAIN_ARM = 1;   // the arm facing the western campus road and parking

export function buildRingCollege(spec, materials, seal, { detailed = false } = {}) {
  const m = materials;
  const group = new THREE.Group(); group.name = spec.name;
  group.position.set(spec.center[0], 0, spec.center[1]);
  const flags = [];
  const colliders = [];      // polygons in world coordinates
  const brick = new MeshBatch(group, m.kufaBrick), cream = new MeshBatch(group, m.cream);
  const frame = new MeshBatch(group, m.frame), glass = new MeshBatch(group, m.darkGlass);
  const roof = new MeshBatch(group, m.roofDeck), white = new MeshBatch(group, m.white);
  const ac = new MeshBatch(group, m.acUnit), tank = new MeshBatch(group, m.tank, new THREE.CylinderGeometry(.5, .5, 1, 14));
  const arms = [0, 1, 2, 3].map(k => spec.armAngle + k * Math.PI / 2);
  const world = (x, z) => ({ x: spec.center[0] + x, z: spec.center[1] + z });
  // Arm-local (x radial, z tangential) → college-local, as three.js rotation.y does.
  const local = (theta, x, z) => ({ x: Math.cos(theta) * x + Math.sin(theta) * z, z: -Math.sin(theta) * x + Math.cos(theta) * z });
  const box = (batch, theta, x, y, z, sx, sy, sz, color) => {
    const p = local(theta, x, z); batch.add(p.x, y, p.z, sx, sy, sz, theta, color);
  };
  const collideBox = (theta, x0, x1, z0, z1) => {
    colliders.push([[x0, z0], [x1, z0], [x1, z1], [x0, z1]].map(([x, z]) => { const p = local(theta, x, z); return world(p.x, p.z); }));
  };

  // Windows along a straight face of an arm block. `along` is the face's
  // tangent axis, `normal` points outward in arm-local coordinates.
  const facade = (theta, x0, z0, x1, z1, normal, floors, skip = () => false, from = 0) => {
    const length = Math.hypot(x1 - x0, z1 - z0), count = Math.floor((length - 1.2) / 3.4);
    const ux = (x1 - x0) / length, uz = (z1 - z0) / length;
    const yaw = Math.atan2(-uz, ux);   // box width along the face
    for (let floor = from; floor < floors; floor++) {
      const y = floor * FLOOR + 1.95;
      for (let i = 0; i < count; i++) {
        const s = (length - count * 3.4) / 2 + 3.4 * (i + .5);
        const cx = x0 + ux * s, cz = z0 + uz * s;
        if (skip(cx, cz, floor)) continue;
        const at = (d, along = 0) => local(theta, cx + normal[0] * d + ux * along, cz + normal[1] * d + uz * along);
        let p = at(.04); frame.add(p.x, y, p.z, 1.95, 2.25, .14, theta + yaw);
        p = at(.08); glass.add(p.x, y, p.z, 1.7, 2.0, .06, theta + yaw);
        p = at(.1); frame.add(p.x, y + .3, p.z, 1.7, .06, .05, theta + yaw);
        frame.add(p.x, y, p.z, .06, 2.0, .05, theta + yaw);
        p = at(.18); cream.add(p.x, y + 1.32, p.z, 2.3, .26, .3, theta + yaw);          // lintel
        cream.add(p.x, y - 1.15, p.z, 2.2, .12, .36, theta + yaw);                        // sill
        // Brick pilasters between bays, the college's signature relief.
        if (floor === from) for (const side of [-1.7, 1.7]) {
          p = at(.16, side); brick.add(p.x, floors * FLOOR / 2, p.z, .55, floors * FLOOR, .32, theta + yaw);
        }
      }
    }
  };

  const block = (theta, b, height, { passage = false, windows = true } = {}) => {
    const { x0, x1, z0, z1 } = b, w = x1 - x0, d = z1 - z0;
    if (passage) {
      const p = ARM.passage, ph = ARM.passageHeight;
      box(brick, theta, (x0 + x1) / 2, height / 2, (z0 - p) / 2, w, height, -p - z0);
      box(brick, theta, (x0 + x1) / 2, height / 2, (z1 + p) / 2, w, height, z1 - p);
      box(brick, theta, (x0 + x1) / 2, (ph + height) / 2, 0, w, height - ph, p * 2);
      collideBox(theta, x0, x1, z0, -p); collideBox(theta, x0, x1, p, z1);
    } else {
      box(brick, theta, (x0 + x1) / 2, height / 2, (z0 + z1) / 2, w, height, d);
      collideBox(theta, x0, x1, z0, z1);
    }
    // Parapet with cream coping and roof deck.
    box(roof, theta, (x0 + x1) / 2, height + .02, (z0 + z1) / 2, w - .4, .06, d - .4);
    for (const [cx, cz, sx, sz] of [[(x0 + x1) / 2, z0 + .15, w, .3], [(x0 + x1) / 2, z1 - .15, w, .3], [x0 + .15, (z0 + z1) / 2, .3, d], [x1 - .15, (z0 + z1) / 2, .3, d]]) {
      box(brick, theta, cx, height + .5, cz, sx, 1, sz);
      box(cream, theta, cx, height + 1.04, cz, sx + .12, .1, sz + .12);
    }
    for (let f = 1; f < Math.round(height / FLOOR); f++) {
      const y = f * FLOOR - .05;
      box(cream, theta, (x0 + x1) / 2, y, z0 - .02, w + .14, .22, .14);
      box(cream, theta, (x0 + x1) / 2, y, z1 + .02, w + .14, .22, .14);
      for (const x of [x0 - .02, x1 + .02]) {
        if (passage && y < ARM.passageHeight) {
          box(cream, theta, x, y, (z0 - ARM.passage) / 2, .14, .22, -ARM.passage - z0);
          box(cream, theta, x, y, (z1 + ARM.passage) / 2, .14, .22, z1 - ARM.passage);
        } else box(cream, theta, x, y, (z0 + z1) / 2, .14, .22, d + .14);
      }
    }
    if (!windows) return;
    const floors = Math.round(height / FLOOR);
    const passageSkip = (cx, cz, floor) => passage && floor === 0 && Math.abs(cz) < ARM.passage + 1.2;
    facade(theta, x0, z0, x1, z0, [0, -1], floors);
    facade(theta, x0, z1, x1, z1, [0, 1], floors);
    facade(theta, x1, z0, x1, z1, [1, 0], floors, passageSkip);
    facade(theta, x0, z0, x0, z1, [-1, 0], floors, passageSkip);
    // Rooftop plant: split AC condensers and water tanks.
    for (let i = 0; i < 3; i++) box(ac, theta, x0 + 2.5 + i * 2.2, height + .45, z0 + 1.6, 1.2, .8, .6);
    box(tank, theta, x1 - 2.5, height + .6, z1 - 2.5, 1.5, 1.2, 1.5);
  };

  arms.forEach((theta, k) => {
    block(theta, ARM.inner, ARM.inner.floors * FLOOR);
    block(theta, ARM.wing, ARM.wing.floors * FLOOR, { passage: true });
    block(theta, ARM.annex, ARM.annex.floors * FLOOR + .6);
    // Coffered ceiling and lights inside each passage.
    const ceiling = new THREE.Mesh(new THREE.PlaneGeometry(ARM.wing.x1 - ARM.wing.x0, ARM.passage * 2), new THREE.MeshStandardMaterial({ map: cofferTexture(), roughness: .6 }));
    ceiling.material.map.repeat.set((ARM.wing.x1 - ARM.wing.x0) / 2.6, ARM.passage * 2 / 2.6);
    const c = local(theta, (ARM.wing.x0 + ARM.wing.x1) / 2, 0);
    ceiling.position.set(c.x, ARM.passageHeight - .02, c.z); ceiling.rotation.set(Math.PI / 2, 0, -theta); group.add(ceiling);
    box(white, theta, (ARM.wing.x0 + ARM.wing.x1) / 2, .04, 0, ARM.wing.x1 - ARM.wing.x0, .08, ARM.passage * 2);
    // Segmental brick arch on both ends of the passage, with a cream panel above.
    const arch = segmentalArch(ARM.passage * 2 + .3, 1.1, .55, .5);
    for (const [x, flip] of [[ARM.wing.x1 + .2, 1], [ARM.wing.x0 - .2, -1]]) {
      const mesh = new THREE.Mesh(arch.geometry, m.kufaBrick);
      const p = local(theta, x, 0);
      mesh.position.set(p.x, ARM.passageHeight - 1.1, p.z);
      mesh.rotation.y = theta + Math.PI / 2 * flip; mesh.castShadow = true; group.add(mesh);
      box(cream, theta, x + flip * .05, ARM.passageHeight + 1.25, 0, .3, 1.1, 8.4);
    }
    // Paths into the courtyard and out to the gardens.
    box(cream, theta, ARM.wing.x1 + 6, .05, 0, 12, .1, 5.4);
    if (k === MAIN_ARM) mainEntrance(theta);
  });

  function mainEntrance(theta) {
    const x = ARM.wing.x1;
    // The banner above the arch, as photographed: red Arabic name, blue English band.
    const sign = plaqueMesh(collegeSign(spec.nameAr, spec.signEnglish || spec.name, spec.est), 10.5, 2.9);
    let p = local(theta, x + .34, 0);
    sign.position.set(p.x, ARM.passageHeight + 3.35, p.z); sign.rotation.y = theta + Math.PI / 2; group.add(sign);
    box(white, theta, x + .26, ARM.passageHeight + 3.35, 0, .12, 3.15, 10.8);
    for (const z of [-4.5, 4.5]) {
      const e = local(theta, x + .42, z);
      emblem(group, seal, m, e.x, ARM.passageHeight + 3.6, e.z, .72, theta + Math.PI / 2);
    }
    // Roof terrace railing with white pointed-arch balusters.
    const railing = new MeshBatch(group, m.white, archRailGeometry());
    for (let z = ARM.wing.z0 + .8; z < ARM.wing.z1 - .4; z += 1.05) {
      p = local(theta, x - .15, z); railing.add(p.x, ARM.wing.floors * FLOOR + 1.65, p.z, 1, 1, 1, theta + Math.PI / 2);
    }
    railing.flush();
    // Entrance lamps, forecourt paving, flag and name monument.
    for (const side of [-1, 1]) {
      box(white, theta, x + .3, 3.1, side * (ARM.passage + .8), .25, .5, .25);
      p = local(theta, x + .45, side * (ARM.passage + .8));
      const lamp = new THREE.Mesh(new THREE.SphereGeometry(.16, 10, 8), m.lampGlow); lamp.position.set(p.x, 2.75, p.z); group.add(lamp);
    }
    box(cream, theta, x + 9, .07, 0, 18, .14, 14);
    p = local(theta, x + 2.5, ARM.wing.z0 + 4);
    addFlag(group, flags, p.x, p.z, ARM.wing.floors * FLOOR + 6, 'iraq', m);
    p = local(theta, x + 2.5, ARM.wing.z0 + 7);
    addFlag(group, flags, p.x, p.z, ARM.wing.floors * FLOOR + 5, 'university', m);
    // A stone name monument at the edge of the forecourt.
    box(cream, theta, x + 16, .9, -8.5, .9, 1.8, 5.2);
    const monument = plaqueMesh(signTexture([spec.nameAr, spec.monumentEnglish || spec.name], { width: 1536, height: 384, background: '#2b3a6b', color: '#f4efe0' }), 4.8, 1.25);
    p = local(theta, x + 16.47, -8.5); monument.position.set(p.x, 1.05, p.z); monument.rotation.y = theta + Math.PI / 2; group.add(monument);
    colliders.push([[x + 15.5, -11.1], [x + 16.5, -11.1], [x + 16.5, -5.9], [x + 15.5, -5.9]].map(([a, b]) => { const q = local(theta, a, b); return world(q.x, q.z); }));
  }

  // ---- the circular arcade
  const segments = 56, step = Math.PI * 2 / segments;
  const attached = (phi, halfWidth, radius) => arms.some(theta => {
    const d = Math.atan2(Math.sin(phi - theta), Math.cos(phi - theta));
    return Math.abs(d) < Math.asin(Math.min(1, halfWidth / radius)) + step * .3;
  });
  const outerChord = 2 * RING.outer * Math.sin(step / 2), innerChord = 2 * RING.inner * Math.sin(step / 2);
  const outerPanel = new MeshBatch(group, m.kufaBrick, archPanel(outerChord + .02, RING.arcade, outerChord - 1.0, RING.arcade - .9, .5));
  const innerPanel = new MeshBatch(group, m.kufaBrick, archPanel(innerChord + .02, RING.arcade, innerChord - 1.0, RING.arcade - .9, .5));
  const upperOuter = new MeshBatch(group, m.kufaBrick), upperGlass = new MeshBatch(group, m.darkGlass);
  for (let i = 0; i < segments; i++) {
    const phi = i * step + step / 2;
    const yaw = phi + Math.PI / 2;
    const dir = { x: Math.cos(phi), z: -Math.sin(phi) };
    const wingBlocks = attached(phi, Math.max(-ARM.wing.z0, ARM.wing.z1) - 1, RING.outer);
    const innerBlocks = attached(phi, -ARM.inner.z0, RING.inner);
    const piers = [];
    if (!wingBlocks) {
      outerPanel.add(dir.x * (RING.outer - .25), 0, dir.z * (RING.outer - .25), 1, 1, 1, yaw);
      piers.push(RING.outer - .25);
    }
    if (!innerBlocks) {
      innerPanel.add(dir.x * (RING.inner + .25), 0, dir.z * (RING.inner + .25), 1, 1, 1, yaw);
      piers.push(RING.inner + .25);
    }
    // Pier colliders at both ends of each arch.
    for (const r of piers) for (const edge of [-1, 1]) {
      const a = phi + edge * step / 2, c = { x: Math.cos(a) * r, z: -Math.sin(a) * r };
      const corners = [[-.45, -.3], [.45, -.3], [.45, .3], [-.45, .3]].map(([u, v]) => ({
        x: spec.center[0] + c.x + Math.cos(a + Math.PI / 2) * u + Math.cos(a) * v,
        z: spec.center[1] + c.z - Math.sin(a + Math.PI / 2) * u - Math.sin(a) * v,
      }));
      colliders.push(corners);
    }
    // Upper corridor windows on both faces.
    for (const [r, n] of [[RING.outer, 1], [RING.inner, -1]]) {
      if ((n > 0 && wingBlocks) || (n < 0 && innerBlocks)) continue;
      upperGlass.add(dir.x * (r + n * .08), RING.arcade + 2.05, dir.z * (r + n * .04), (r > 36 ? outerChord : innerChord) - 1.6, 1.7, .08, yaw);
      upperOuter.add(dir.x * (r + n * .1), RING.arcade + 1.12, dir.z * (r + n * .1), (r > 36 ? outerChord : innerChord) - 1.2, .14, .3, yaw);
    }
  }
  [outerPanel, innerPanel, upperOuter, upperGlass].forEach(b => b.flush());
  // Ring body: upper corridor walls, slabs, parapet and coping.
  const shell = (radius, y0, y1, material, side = THREE.FrontSide) => {
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, y1 - y0, 96, 1, true), side === THREE.BackSide ? material.clone() : material);
    if (side === THREE.BackSide) mesh.material.side = THREE.BackSide;
    mesh.position.y = (y0 + y1) / 2; mesh.castShadow = mesh.receiveShadow = true; group.add(mesh); return mesh;
  };
  shell(RING.outer, RING.arcade, RING.top + .8, m.kufaBrick);
  shell(RING.inner, RING.arcade, RING.top + .8, m.kufaBrick, THREE.BackSide);
  const annulus = (y, inner, outer, material, down = false) => {
    const mesh = new THREE.Mesh(new THREE.RingGeometry(inner, outer, 96, 1), material);
    mesh.rotation.x = down ? Math.PI / 2 : -Math.PI / 2; mesh.position.y = y; mesh.receiveShadow = true; group.add(mesh); return mesh;
  };
  annulus(RING.arcade - .01, RING.inner, RING.outer, m.cream, true);           // arcade ceiling
  annulus(RING.top + .05, RING.inner + .3, RING.outer - .3, m.roofDeck);
  annulus(RING.top + .82, RING.inner, RING.inner + .32, m.cream);
  annulus(RING.top + .82, RING.outer - .32, RING.outer, m.cream);
  annulus(.03, RING.inner, RING.outer, m.plazaStone);
  for (const [r, n] of [[RING.outer + .08, 1], [RING.inner - .08, -1]]) {
    const band = new THREE.Mesh(new THREE.CylinderGeometry(r, r, .28, 96, 1, true), m.cream);
    if (n < 0) { band.material = m.cream.clone(); band.material.side = THREE.BackSide; }
    band.position.y = RING.arcade + .05; group.add(band);
  }

  // ---- courtyard: plaza, radial paths, lawns and trees
  annulus(.02, 0, RING.inner, m.campusGrass);
  const plaza = annulus(.05, 0, 11, m.plazaStone);
  annulus(.06, 13, 15, m.plazaStone);
  const fountain = new THREE.Mesh(new THREE.CylinderGeometry(3.2, 3.4, .6, 32), m.cream); fountain.position.y = .3; group.add(fountain);
  const water = new THREE.Mesh(new THREE.CircleGeometry(2.9, 32), m.water); water.rotation.x = -Math.PI / 2; water.position.y = .62; group.add(water);
  colliders.push(Array.from({ length: 12 }, (_, i) => world(Math.cos(i / 12 * Math.PI * 2) * 3.4, Math.sin(i / 12 * Math.PI * 2) * 3.4)));
  const trees = [];
  for (const theta of arms) {
    box(cream, theta + Math.PI / 4, 24, .07, 0, 20, .1, 3);
    for (const [offset, r] of [[-.3, 24], [.3, 24], [0, 29]]) {
      const a = theta + Math.PI / 4 + offset;
      trees.push({ x: Math.cos(a) * r, z: -Math.sin(a) * r });
    }
    // Benches around the plaza.
    for (const s of [-1, 1]) {
      const a = theta + s * .35;
      const p = { x: Math.cos(a) * 12, z: -Math.sin(a) * 12 };
      cream.add(p.x, .45, p.z, 1.8, .12, .55, a + Math.PI / 2);
      white.add(p.x, .22, p.z, 1.6, .44, .3, a + Math.PI / 2);
    }
  }
  [brick, cream, frame, glass, roof, white, ac, tank].forEach(b => b.flush());
  group.userData = { flags, colliders, trees: trees.map(t => world(t.x, t.z)), plaza };
  return group;
}

function archRailGeometry() {
  // One white baluster bay of the roof railing: a pointed arch frame.
  const outer = pointedArchShape(1.0, 1.1);
  outer.holes.push(new THREE.Path(archPath(.72, .9).map(p => new THREE.Vector2(p.x, p.y + .05))));
  const geometry = new THREE.ExtrudeGeometry(outer, { depth: .08, bevelEnabled: false, curveSegments: 6 });
  geometry.translate(0, -.55, -.04);
  return geometry;
}

// ------------------------------------------------------------- Main Gate
// From the 2020 aerial photograph: a tall white pointed double arch over the
// road between two sand-coloured brick gatehouses with arched pedestrian
// doors, white guard kiosks, a row of flagpoles and a roof-mounted screen.
export function buildMainGate(spec, materials, seal) {
  const m = materials;
  const group = new THREE.Group(); group.name = 'University of Kufa — Main Gate';
  group.position.set(spec.pos[0], 0, spec.pos[1]);
  group.rotation.y = -spec.angle;     // local +X points into the campus, Z runs along the fence
  const flags = [], colliders = [];
  const c = Math.cos(-spec.angle), s = Math.sin(-spec.angle);
  const toWorld = (x, z) => ({ x: spec.pos[0] + c * x + s * z, z: spec.pos[1] - s * x + c * z });
  const collide = (x0, x1, z0, z1) => colliders.push([[x0, z0], [x1, z0], [x1, z1], [x0, z1]].map(([x, z]) => toWorld(x, z)));
  const add = (geometry, material, x, y, z, ry = 0) => {
    const mesh = new THREE.Mesh(geometry, material); mesh.position.set(x, y, z); mesh.rotation.y = ry; mesh.castShadow = mesh.receiveShadow = true; group.add(mesh); return mesh;
  };
  const cube = (material, x, y, z, sx, sy, sz) => add(new THREE.BoxGeometry(sx, sy, sz), material, x, y, z);

  // Two parallel white arches, 7 m apart, form the gateway over a 12 m road.
  const archGeometry = new THREE.ExtrudeGeometry(archBand(17, 23, 12.4, 19.2), { depth: 1.6, bevelEnabled: true, bevelThickness: .12, bevelSize: .12, bevelSegments: 2, curveSegments: 18 });
  archGeometry.translate(0, 0, -.8);
  for (const x of [-3.6, 3.6]) add(archGeometry, m.whitePlaster, x, 0, 0, Math.PI / 2);
  // A thinner inner frame inside each arch gives the layered profile.
  const frameGeometry = new THREE.ExtrudeGeometry(archBand(12.6, 19.4, 11.6, 18.4), { depth: .5, bevelEnabled: false, curveSegments: 18 }); frameGeometry.translate(0, 0, -.25);
  for (const x of [-4.6, 4.6]) add(frameGeometry, m.cream, x, 0, 0, Math.PI / 2);
  for (const side of [-1, 1]) for (const x of [-3.6, 3.6]) collide(x - .9, x + .9, side * 7.35 - 1.2, side * 7.35 + 1.2);
  // Name and emblem on the street face, emblem again on the campus face.
  // Emblem in the pointed band above the opening, on both faces; the name is
  // carried by the two towers flanking the arch.
  emblem(group, seal, m, -4.62, 20.9, 0, 1.0, -Math.PI / 2);
  emblem(group, seal, m, 4.62, 20.9, 0, 1.0, Math.PI / 2);
  for (const [side, text] of [[1, ['جامعة الكوفة']], [-1, ['UNIVERSITY OF KUFA']]]) {
    const name = plaqueMesh(signTexture(text, { width: 1024, height: 300, background: '#f3efe2', color: '#3b3424' }), 3.0, .88);
    name.position.set(-5.56, 8.4, side * 12.6); name.rotation.y = -Math.PI / 2; group.add(name);
  }

  // Gatehouses: stepped sand-brick masses with arched pedestrian doors.
  for (const side of [-1, 1]) {
    const z = side * 19;
    cube(m.kufaBrick, 1, 3.6, z, 13, 7.2, 16);                 // main mass
    cube(m.kufaBrick, -1, 5, side * 12.6, 9, 10, 3.2);          // tower beside the arch
    cube(m.cream, 1, 7.35, z, 13.4, .3, 16.4);
    cube(m.cream, -1, 10.1, side * 12.6, 9.4, .3, 3.6);
    cube(m.kufaBrick, -7.5, 2.4, z + side * 2, 4, 4.8, 9);      // stepped front wing
    cube(m.cream, -7.5, 4.95, z + side * 2, 4.3, .3, 9.3);
    // Pointed-arch pedestrian door through the front wing.
    const door = new THREE.Mesh(new THREE.ShapeGeometry(pointedArchShape(2.4, 3.6)), m.darkGlass);
    door.position.set(-9.53, 0, z + side * 2); door.rotation.y = -Math.PI / 2; group.add(door);
    add(new THREE.ExtrudeGeometry(archBand(3.2, 4.2, 2.4, 3.6), { depth: .25, bevelEnabled: false }), m.cream, -9.58, 0, z + side * 2, -Math.PI / 2);
    // White guard kiosk at the road edge.
    cube(m.whitePlaster, -8.5, 1.5, side * 9.6, 2.6, 3, 2.6);
    cube(m.darkGlass, -9.82, 1.9, side * 9.6, .05, 1.1, 2.0);
    cube(m.white, -8.5, 3.1, side * 9.6, 3, .2, 3);
    collide(-5.5, 7.5, z - 8, z + 8); collide(-9.5, -5.5, z + side * 2 - 4.5, z + side * 2 + 4.5);
    collide(-9.8, -7.2, side * 9.6 - 1.3, side * 9.6 + 1.3); collide(-5.5, 3.5, side * 12.6 - 1.6, side * 12.6 + 1.6);
    // Arched windows on the street face of the gatehouse.
    for (const dz of [-4.5, 0, 4.5]) {
      const w = new THREE.Mesh(new THREE.ShapeGeometry(pointedArchShape(1.4, 2.6)), m.blueGlass);
      w.position.set(-5.52, 3.6, z + dz); w.rotation.y = -Math.PI / 2; group.add(w);
    }
    // Low white railing and planters along the forecourt.
    cube(m.white, -14, .45, side * 17, .3, .9, 14);
    cube(m.hedge, -15, .35, side * 17, 1.4, .7, 13);
    collide(-15.7, -13.8, side * 17 - 7, side * 17 + 7);
  }
  // LED screen on the right-hand gatehouse roof, facing the street.
  cube(m.iron, -2, 9.6, 19, .4, 4.2, 7);
  const screen = plaqueMesh(signTexture(['أهلاً وسهلاً بكم في جامعة الكوفة', 'WELCOME TO THE UNIVERSITY OF KUFA'], { width: 1024, height: 512, background: '#0d2b4d', color: '#e6f2ff' }), 6.6, 3.8);
  screen.position.set(-2.22, 9.6, 19); screen.rotation.y = -Math.PI / 2; group.add(screen);
  // Flagpoles inside the gateway, along the left side of the road.
  for (let i = 0; i < 6; i++) addFlag(group, flags, -2.5 + i * 1.6, -5.4, 11, i % 2 ? 'university' : 'iraq', m);
  // Road surface through the gate.
  cube(m.plazaStone, 0, .04, 0, 30, .08, 13);
  group.userData = { flags, colliders };
  return group;
}

// -------------------------------------------------- Presidency additions
/**
 * The Presidency is an OSM footprint drawn with the stone facade. This adds its
 * bowed central portico, blue glass dome, emblem, name and flags on the face
 * that looks onto the fountain garden.
 */
export function decoratePresidency(edge, height, centre, materials, seal) {
  const m = materials;
  const group = new THREE.Group(); group.name = 'Presidency of the University of Kufa';
  const flags = [];
  const { mid, normal } = edge;
  const yaw = Math.atan2(normal.x, normal.z);
  group.position.set(mid.x, 0, mid.z); group.rotation.y = yaw;   // local +Z faces outward
  const add = (geometry, material, x, y, z) => { const mesh = new THREE.Mesh(geometry, material); mesh.position.set(x, y, z); mesh.castShadow = mesh.receiveShadow = true; group.add(mesh); return mesh; };
  // Half-round colonnade, three storeys high.
  const radius = 6.5;
  add(new THREE.CylinderGeometry(radius - 1.2, radius - 1.2, height, 32, 1, true, -Math.PI / 2, Math.PI), m.blueGlass, 0, height / 2, 0);
  for (let i = 0; i <= 8; i++) {
    const a = -Math.PI / 2 + i * Math.PI / 8;
    add(new THREE.CylinderGeometry(.32, .38, height, 12), m.whitePlaster, Math.sin(a) * radius, height / 2, Math.cos(a) * radius);
  }
  for (let f = 1; f <= Math.round(height / FLOOR); f++) {
    add(new THREE.CylinderGeometry(radius + .4, radius + .4, .35, 32, 1, false, -Math.PI / 2, Math.PI), m.whitePlaster, 0, f * FLOOR, 0);
  }
  add(new THREE.CylinderGeometry(radius + .6, radius + .6, .6, 32, 1, false, -Math.PI / 2, Math.PI), m.cream, 0, height + .3, 0);
  for (let i = 0; i < 6; i++) add(new THREE.BoxGeometry(9 - i * .7, .18, 1), m.cream, 0, .09 + i * .18, radius + 2.5 - i * .5);
  const name = plaqueMesh(signTexture(['رئاسة جامعة الكوفة', 'PRESIDENCY · UNIVERSITY OF KUFA'], { width: 1536, height: 300, background: '#efe6d0', color: '#4b3d26' }), 8.5, 1.65);
  name.position.set(0, height + 1.5, radius + .62); group.add(name);
  add(new THREE.BoxGeometry(9, 2, .3), m.cream, 0, height + 1.5, radius + .45);
  emblem(group, seal, m, 0, height + 3.5, radius + .2, 1.1, 0);
  add(new THREE.BoxGeometry(2.6, 2.6, .3), m.cream, 0, height + 3.5, radius + .02);
  for (const [x, kind] of [[-7, 'iraq'], [-5, 'university'], [5, 'university'], [7, 'iraq']]) addFlag(group, flags, x, radius + 7, 10, kind, m);
  // Glass dome on a drum at the centre of the roof (in world coordinates).
  const dome = new THREE.Group(); dome.position.set(centre.x, height, centre.z);
  const drum = new THREE.Mesh(new THREE.CylinderGeometry(6.4, 6.4, 2.2, 40), m.cream); drum.position.y = 1.1; drum.castShadow = true; dome.add(drum);
  const domeGeometry = new THREE.SphereGeometry(6, 32, 14, 0, Math.PI * 2, 0, Math.PI / 2);
  const glass = new THREE.Mesh(domeGeometry, m.blueGlass); glass.position.y = 2.2; glass.castShadow = true; dome.add(glass);
  const ribs = new THREE.LineSegments(new THREE.WireframeGeometry(domeGeometry), new THREE.LineBasicMaterial({ color: '#c8d5d4', transparent: true, opacity: .6 }));
  ribs.position.y = 2.2; dome.add(ribs);
  const finial = new THREE.Mesh(new THREE.ConeGeometry(.25, 1.6, 8), m.gold); finial.position.y = 9; dome.add(finial);
  return { group, dome, flags, portico: { radius } };
}

export function glassDome(x, z, base, radius, materials) {
  const dome = new THREE.Group(); dome.position.set(x, base, z);
  const drum = new THREE.Mesh(new THREE.CylinderGeometry(radius + .3, radius + .3, 1.4, 40), materials.cream); drum.position.y = .7; dome.add(drum);
  const glass = new THREE.Mesh(new THREE.SphereGeometry(radius, 32, 14, 0, Math.PI * 2, 0, Math.PI / 2), materials.blueGlass);
  glass.position.y = 1.4; glass.castShadow = true; dome.add(glass);
  return dome;
}
