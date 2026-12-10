import * as THREE from './vendor/three.module.min.js';
import { MeshBatch, canvasTexture, signTexture } from './materials.mjs';
import { cofferTexture } from './campus-materials.mjs';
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

export function addFlag(group, flags, x, z, height, kind, materials, base = 0) {
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(.06, .09, height, 8), materials.white);
  pole.position.set(x, base + height / 2, z); pole.castShadow = true; group.add(pole);
  const flag = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 1.2, 12, 4), new THREE.MeshStandardMaterial({ map: flagTexture(kind), side: THREE.DoubleSide, roughness: .9 }));
  flag.geometry.translate(1.2, 0, 0);
  flag.position.set(x, base + height - .75, z);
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
// The College of Computer Science & Mathematics (and its twin, the College of
// Engineering), from satellite imagery (0.13 m/px) and photographs:
// a 76 m ring, 4 m deep and about 12 m high, threads four radial arms.
// Ring, from the ground up: yellow-brick piers with cream infill panels,
// windows and doors (ground-floor rooms); a cream band; an open, roofed gallery
// of tall pointed arches with cream trim and white pointed-arch balustrades on
// both faces; a deep parapet with rectangular recesses and a rounded coping.
// The arms are two storeys: an inner block in the paved courtyard and a wider
// wing outside the ring. Passages through the ring lead into the courtyard;
// the main one (west-south-west, facing the western road) carries the sign.
export const RING = { inner: 34, outer: 38, ground: 4.4, band: 5.0, gallery: 10.5, top: 11.7, bays: 64 };
export const ARM = {
  inner: { x0: 14, x1: 33.6, z0: -8.5, z1: 8.5, floors: 2 },
  wing: { x0: 38.4, x1: 60, z0: -15, z1: 17, floors: 2 },
  annex: { x0: 51, x1: 60, z0: 17, z1: 23.5, floors: 1 },
};
export const ENTRANCES = [{ angle: 200, main: true }, { angle: 110, sign: true }, { angle: 20 }, { angle: 290 }];

function balustradeTexture() {
  // White balustrade of small pointed arches, as on the gallery and roof rails.
  const texture = canvasTexture(512, 128, (ctx, w, h) => {
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = '#f3f1ea'; ctx.fillRect(0, 0, w, h);
    ctx.globalCompositeOperation = 'destination-out';
    for (let x = 0; x < w; x += 64) {
      const l = x + 12, r = x + 52, bottom = h - 18, top = 26;
      ctx.beginPath(); ctx.moveTo(l, bottom); ctx.lineTo(l, top + 34);
      ctx.quadraticCurveTo(l, top + 8, (l + r) / 2, top); ctx.quadraticCurveTo(r, top + 8, r, top + 34); ctx.lineTo(r, bottom); ctx.closePath(); ctx.fill();
    }
    ctx.globalCompositeOperation = 'source-over';
  });
  texture.wrapS = THREE.RepeatWrapping;
  return texture;
}

/** The light-blue faculty sign photographed over the main entrance (2026). */
function facultySign(arabic, english, seal, color = '#cfe6f2', ink = '#1d3f73') {
  return canvasTexture(2048, 480, (ctx, w, h) => {
    const g = ctx.createLinearGradient(0, 0, 0, h); g.addColorStop(0, color); g.addColorStop(1, '#b7d6e8');
    ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 14; ctx.strokeRect(7, 7, w - 14, h - 14);
    if (seal?.image) {
      const img = seal.image, size = h * .36, sx = img.width * 470 / 1772, sy = img.height * 175 / 1181, sw = img.width * 830 / 1772;
      ctx.save(); ctx.beginPath(); ctx.arc(w / 2, h * .23, size / 2, 0, Math.PI * 2); ctx.clip();
      ctx.drawImage(img, sx, sy, sw, sw, w / 2 - size / 2, h * .23 - size / 2, size, size); ctx.restore();
    }
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = ink;
    ctx.font = 'bold 120px "Geeza Pro", "Noto Naskh Arabic", Arial, sans-serif';
    ctx.fillText(arabic, w / 2, h * .58, w * .88);
    ctx.font = '600 62px Arial, sans-serif';
    ctx.fillText(english, w / 2, h * .85, w * .9);
  });
}

export function buildRingCollege(spec, materials, seal) {
  const m = materials;
  const group = new THREE.Group(); group.name = spec.name;
  group.position.set(spec.center[0], 0, spec.center[1]);
  const flags = [], colliders = [];
  const D = Math.PI / 180;
  const brick = new MeshBatch(group, m.kufaBrick), cream = new MeshBatch(group, m.cream), white = new MeshBatch(group, m.white);
  const frame = new MeshBatch(group, m.frame), glass = new MeshBatch(group, m.darkGlass), dark = new MeshBatch(group, m.iron);
  const infill = new MeshBatch(group, m.whitePlaster), recess = new MeshBatch(group, m.recess);
  const roof = new MeshBatch(group, m.roofDeck), ac = new MeshBatch(group, m.acUnit), tank = new MeshBatch(group, m.tank, new THREE.CylinderGeometry(.5, .5, 1, 14));
  const arms = [0, 1, 2, 3].map(k => spec.armAngle + k * Math.PI / 2);
  const world = (x, z) => ({ x: spec.center[0] + x, z: spec.center[1] + z });
  const dir = a => ({ x: Math.cos(a), z: -Math.sin(a) });
  // Arm-local (x radial, z tangential) → college-local, as three.js rotation.y does.
  const local = (theta, x, z) => ({ x: Math.cos(theta) * x + Math.sin(theta) * z, z: -Math.sin(theta) * x + Math.cos(theta) * z });
  const box = (batch, theta, x, y, z, sx, sy, sz, color) => { const p = local(theta, x, z); batch.add(p.x, y, p.z, sx, sy, sz, theta, color); };
  const collideBox = (theta, x0, x1, z0, z1) => colliders.push([[x0, z0], [x1, z0], [x1, z1], [x0, z1]].map(([x, z]) => { const p = local(theta, x, z); return world(p.x, p.z); }));

  // ---- arms: two-storey brick blocks; wings have tall pointed-arch windows below.
  const archWindow = new THREE.ShapeGeometry(pointedArchShape(1.5, 3.0), 6);
  const archTrim = new THREE.ExtrudeGeometry(archBand(1.86, 3.25, 1.5, 3.0), { depth: .08, bevelEnabled: false, curveSegments: 6 });
  const archGlass = new MeshBatch(group, m.darkGlass, archWindow), archCream = new MeshBatch(group, m.cream, archTrim);
  const facade = (theta, x0, z0, x1, z1, normal, floors, archedGround) => {
    const length = Math.hypot(x1 - x0, z1 - z0), count = Math.floor((length - 1.4) / 3.6);
    const ux = (x1 - x0) / length, uz = (z1 - z0) / length, yaw = Math.atan2(-uz, ux);
    for (let i = 0; i < count; i++) {
      const s = (length - count * 3.6) / 2 + 3.6 * (i + .5);
      const at = (d, along = 0) => local(theta, x0 + ux * (s + along) + normal[0] * d, z0 + uz * (s + along) + normal[1] * d);
      for (const side of [-1.8, 1.8]) { const p = at(.16, side); brick.add(p.x, floors * FLOOR / 2, p.z, .6, floors * FLOOR, .34, theta + yaw); }
      for (let floor = 0; floor < floors; floor++) {
        const base = floor * FLOOR;
        if (floor === 0 && archedGround) {
          // A tall pointed-arch window with a cream surround.
          const p = at(.05), q = at(.1), o = local(theta, normal[0], normal[1]);
          const faceYaw = Math.atan2(o.x, o.z);          // the shape faces +Z: turn it outward
          archGlass.add(p.x, .45, p.z, 1, 1, 1, faceYaw); archCream.add(q.x, .4, q.z, 1, 1, 1, faceYaw);
          continue;
        }
        // Frame, then the pane 2 cm proud of it, then the mullion: no coplanar faces.
        let p = at(.04); frame.add(p.x, base + 1.95, p.z, 1.9, 2.1, .14, theta + yaw);
        p = at(.1); glass.add(p.x, base + 1.95, p.z, 1.66, 1.86, .06, theta + yaw);
        p = at(.14); frame.add(p.x, base + 1.95, p.z, .06, 1.86, .05, theta + yaw);
        p = at(.18); cream.add(p.x, base + 3.12, p.z, 2.3, .24, .3, theta + yaw); cream.add(p.x, base + .86, p.z, 2.2, .12, .36, theta + yaw);
      }
    }
  };
  const block = (theta, b, height, archedGround) => {
    const { x0, x1, z0, z1 } = b, w = x1 - x0, d = z1 - z0;
    box(brick, theta, (x0 + x1) / 2, height / 2, (z0 + z1) / 2, w, height, d);
    collideBox(theta, x0, x1, z0, z1);
    box(roof, theta, (x0 + x1) / 2, height + .02, (z0 + z1) / 2, w - .4, .06, d - .4);
    for (const [cx, cz, sx, sz] of [[(x0 + x1) / 2, z0 + .15, w, .3], [(x0 + x1) / 2, z1 - .15, w, .3], [x0 + .15, (z0 + z1) / 2, .3, d], [x1 - .15, (z0 + z1) / 2, .3, d]]) {
      box(brick, theta, cx, height + .45, cz, sx, .9, sz);
      box(cream, theta, cx, height + .94, cz, sx + .14, .1, sz + .14);
    }
    const floors = Math.round(height / FLOOR);
    for (let f = 1; f < floors; f++) {
      box(cream, theta, (x0 + x1) / 2, f * FLOOR - .05, z0 - .02, w + .14, .24, .14);
      box(cream, theta, (x0 + x1) / 2, f * FLOOR - .05, z1 + .02, w + .14, .24, .14);
      box(cream, theta, x0 - .02, f * FLOOR - .05, (z0 + z1) / 2, .14, .24, d + .14);
      box(cream, theta, x1 + .02, f * FLOOR - .05, (z0 + z1) / 2, .14, .24, d + .14);
    }
    facade(theta, x0, z0, x1, z0, [0, -1], floors, archedGround);
    facade(theta, x0, z1, x1, z1, [0, 1], floors, archedGround);
    facade(theta, x1, z0, x1, z1, [1, 0], floors, archedGround);
    facade(theta, x0, z0, x0, z1, [-1, 0], floors, false);
    for (let i = 0; i < Math.max(1, Math.round(w / 7)); i++) box(ac, theta, x0 + 2.5 + i * 2.4, height + .45, z0 + 1.6, 1.2, .8, .6);
    box(tank, theta, x1 - 2.5, height + .6, z1 - 2.5, 1.5, 1.2, 1.5);
  };
  arms.forEach(theta => {
    block(theta, ARM.inner, ARM.inner.floors * FLOOR, false);
    block(theta, ARM.wing, ARM.wing.floors * FLOOR, true);
    block(theta, ARM.annex, ARM.annex.floors * FLOOR + .6, false);
    // Roof light-well over each wing, visible on the imagery.
    box(cream, theta, (ARM.wing.x0 + ARM.wing.x1) / 2, ARM.wing.floors * FLOOR + .5, -6, 14, .9, 2.2);
    box(glass, theta, (ARM.wing.x0 + ARM.wing.x1) / 2, ARM.wing.floors * FLOOR + .97, -6, 13.6, .06, 1.8);
  });

  // ---- the ring
  const R = RING, step = Math.PI * 2 / R.bays;
  const attached = (phi, halfWidth, radius) => arms.some(theta => Math.abs(Math.atan2(Math.sin(phi - theta), Math.cos(phi - theta))) < Math.asin(Math.min(1, halfWidth / radius)) + step * .5);
  const entranceBay = angle => Math.round((angle * D) / step - .5);
  const passages = new Map(ENTRANCES.map(e => [((entranceBay(e.angle) % R.bays) + R.bays) % R.bays, e]));
  const faces = [
    { r: R.outer, n: 1, chord: 2 * R.outer * Math.sin(step / 2), blocked: phi => attached(phi, Math.max(-ARM.wing.z0, ARM.wing.z1), R.outer) },
    { r: R.inner, n: -1, chord: 2 * R.inner * Math.sin(step / 2), blocked: phi => attached(phi, -ARM.inner.z0, R.inner) },
  ];
  const galleryHeight = R.gallery - R.band, openHeight = 4.45;
  for (const face of faces) {
    face.open = face.chord - 1.0;
    face.arches = new MeshBatch(group, m.kufaBrick, archPanel(face.chord + .03, galleryHeight, face.open, openHeight, .55));
    face.trim = new MeshBatch(group, m.cream, new THREE.ExtrudeGeometry(archBand(face.open + .3, openHeight + .16, face.open, openHeight), { depth: .07, bevelEnabled: false, curveSegments: 8 }));
    face.rail = new MeshBatch(group, new THREE.MeshStandardMaterial({ map: balustradeTexture(), alphaTest: .5, side: THREE.DoubleSide, roughness: .5 }), new THREE.PlaneGeometry(1, 1));
  }
  for (let i = 0; i < R.bays; i++) {
    const phi = (i + .5) * step, edge = i * step, yaw = phi + Math.PI / 2, d = dir(phi), e = dir(edge);
    const passage = passages.get(i);
    for (const face of faces) {
      const { r, n, chord, open } = face, blocked = face.blocked(phi);
      const at = (rr, a = d) => ({ x: a.x * rr, z: a.z * rr });
      // Ground floor: pier at the bay edge, cream infill with a window or door, or a passage.
      let p = at(r + n * .12, e); brick.add(p.x, R.ground / 2, p.z, .95, R.ground, .55, edge + Math.PI / 2);
      if (!blocked) {
        if (passage) {
          p = at(r); cream.add(p.x, R.ground - .5, p.z, chord - .9, 1.0, .6, yaw);              // lintel
        } else {
          p = at(r - n * .08); infill.add(p.x, R.ground / 2, p.z, chord - .9, R.ground, .3, yaw);
          p = at(r + n * .1);
          if (i % 7 === 3) { dark.add(p.x, 1.2, p.z, 1.2, 2.4, .06, yaw); cream.add(p.x, 2.5, p.z, 1.6, .16, .12, yaw); }
          else {
            frame.add(p.x, 2.3, p.z, 1.7, 1.6, .1, yaw);
            const g = at(r + n * .13); glass.add(g.x, 2.3, g.z, 1.5, 1.4, .06, yaw);
            cream.add(p.x, 1.45, p.z, 1.9, .1, .2, yaw);
          }
        }
        // Upper gallery: tall pointed arch with cream trim and a white balustrade.
        p = at(r); face.arches.add(p.x, R.band, p.z, 1, 1, 1, yaw);
        p = at(r + n * .3); face.trim.add(p.x, R.band, p.z, 1, 1, 1, yaw);
        p = at(r); face.rail.add(p.x, R.band + .55, p.z, open, 1.1, 1, yaw);
        white.add(p.x, R.band + 1.12, p.z, open, .08, .2, yaw);
      } else {
        p = at(r - n * .05); brick.add(p.x, (R.band + R.gallery) / 2, p.z, chord + .03, galleryHeight, .5, yaw);
      }
      // Parapet recesses: three small rectangular niches per bay.
      for (const t of [-.3, 0, .3]) {
        const a = phi + t * step, q = at(r + n * .02, dir(a));
        recess.add(q.x, R.gallery + .62, q.z, .34, .55, .12, a + Math.PI / 2);
      }
    }
    // Passage through the ring: side walls, ceiling and paving.
    if (passage) {
      for (const s of [-1, 1]) {
        const a = phi + s * (step / 2 - .9 / 2 / R.outer), mid = at2(a, (R.inner + R.outer) / 2);
        brick.add(mid.x, R.ground / 2, mid.z, .3, R.ground, R.outer - R.inner, a + Math.PI / 2);
      }
      const c = at2(phi, (R.inner + R.outer) / 2);
      const ceiling = new THREE.Mesh(new THREE.PlaneGeometry(R.outer - R.inner, faces[1].chord), passage.main
        ? new THREE.MeshStandardMaterial({ map: cofferTexture(), roughness: .6 }) : m.cream);
      if (passage.main) ceiling.material.map.repeat.set(1.6, 1.4);
      ceiling.position.set(c.x, R.ground - 1.02, c.z); ceiling.rotation.set(Math.PI / 2, 0, -phi); group.add(ceiling);
      cream.add(c.x, .03, c.z, faces[0].chord - .9, .06, R.outer - R.inner + 1, phi + Math.PI / 2);
      const lamp = new THREE.Mesh(new THREE.SphereGeometry(.14, 10, 8), m.lampGlow); lamp.position.set(c.x, R.ground - 1.15, c.z); group.add(lamp);
    }
  }
  function at2(a, r) { const d = dir(a); return { x: d.x * r, z: d.z * r }; }
  for (const face of faces) { face.arches.flush(); face.trim.flush(); face.rail.flush(false); }

  // Ring body: band, slabs, parapet, coping (continuous circular shells).
  const shell = (radius, y0, y1, material, inside = false) => {
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, y1 - y0, 128, 1, true), inside ? material.clone() : material);
    if (inside) mesh.material.side = THREE.BackSide;
    mesh.position.y = (y0 + y1) / 2; mesh.castShadow = mesh.receiveShadow = true; group.add(mesh); return mesh;
  };
  const annulus = (y, inner, outer, material, down = false) => {
    const mesh = new THREE.Mesh(new THREE.RingGeometry(inner, outer, 128, 1), material);
    mesh.rotation.x = down ? Math.PI / 2 : -Math.PI / 2; mesh.position.y = y; mesh.receiveShadow = true; group.add(mesh); return mesh;
  };
  shell(R.outer + .12, R.ground, R.band, m.cream); shell(R.inner - .12, R.ground, R.band, m.cream, true);   // cream band
  shell(R.outer + .02, R.gallery, R.top, m.kufaBrick); shell(R.inner - .02, R.gallery, R.top, m.kufaBrick, true);  // parapet
  shell(R.outer + .1, R.top, R.top + .22, m.cream); shell(R.inner - .1, R.top, R.top + .22, m.cream, true);  // coping
  annulus(R.top + .22, R.inner - .1, R.outer + .1, m.cream);
  annulus(R.band + .01, R.inner, R.outer, m.plazaStone);                 // gallery floor
  annulus(R.gallery - .01, R.inner, R.outer, m.cream, true);              // gallery ceiling
  annulus(R.ground - .02, R.inner, R.outer, m.cream, true);               // passage soffit
  // Ring colliders: solid sectors between the passages.
  const openings = [...passages.keys()].sort((a, b) => a - b);
  openings.forEach((bay, k) => {
    const next = openings[(k + 1) % openings.length] + (k + 1 === openings.length ? R.bays : 0);
    const a0 = (bay + 1) * step - .9 / R.outer / 2, a1 = next * step + .9 / R.outer / 2, pts = [];
    for (let s = 0; s <= 24; s++) { const a = a0 + (a1 - a0) * s / 24, d = dir(a); pts.push(world(d.x * (R.outer + .3), d.z * (R.outer + .3))); }
    for (let s = 24; s >= 0; s--) { const a = a0 + (a1 - a0) * s / 24, d = dir(a); pts.push(world(d.x * (R.inner - .3), d.z * (R.inner - .3))); }
    colliders.push(pts);
  });

  // ---- main entrance: sign, flag, path, planters and lamps
  const main = ENTRANCES.find(e => e.main), mainBay = entranceBay(main.angle), mainPhi = (mainBay + .5) * step, md = dir(mainPhi);
  const out = (r, t = 0) => ({ x: md.x * r - md.z * t, z: md.z * r + md.x * t });
  const sign = plaqueMesh(facultySign(spec.nameAr, spec.signEnglish || spec.name, seal), 6.2, 1.46);
  let p = out(R.outer + .42); sign.position.set(p.x, R.ground + .3, p.z); sign.rotation.y = Math.atan2(md.x, md.z); group.add(sign);
  p = out(R.outer + .35); white.add(p.x, R.ground + .3, p.z, 6.4, 1.6, .08, mainPhi + Math.PI / 2);
  p = out((R.inner + R.outer) / 2); addFlag(group, flags, p.x, p.z, 3.9, 'iraq', m, R.band);      // stands in the gallery arch
  const second = ENTRANCES.find(e => e.sign), sd = dir((entranceBay(second.angle) + .5) * step);
  const yellow = plaqueMesh(facultySign(spec.nameAr, spec.signEnglish || spec.name, seal, '#f2d35b', '#183a7a'), 5.2, 1.22);
  yellow.position.set(sd.x * (R.outer + .42), R.ground + .3, sd.z * (R.outer + .42)); yellow.rotation.y = Math.atan2(sd.x, sd.z); group.add(yellow);
  // Paved approach with low yellow-brick planter edges, shrubs and double-globe lamps.
  const path = new MeshBatch(group, m.plazaStone), planters = new MeshBatch(group, m.kufaBrick), shrubs = new MeshBatch(group, m.hedge, new THREE.IcosahedronGeometry(1, 1));
  for (let r = R.outer + .5; r < R.outer + 30; r += 2) {
    p = out(r + 1); path.add(p.x, .05, p.z, 3.4, .1, 2.05, mainPhi + Math.PI / 2);
    for (const t of [-2.3, 2.3]) { p = out(r + 1, t); planters.add(p.x, .22, p.z, .3, .44, 2.05, mainPhi + Math.PI / 2); }
    if (r % 4 < 2) for (const t of [-3.4, 3.4]) { p = out(r + 1, t); shrubs.add(p.x, .42, p.z, .62, .5, .62); }
  }
  path.flush(false); planters.flush(); shrubs.flush();
  // The stone name monument beside the approach.
  p = out(R.outer + 14, -7);
  const monumentBlock = new THREE.Mesh(new THREE.BoxGeometry(5.2, 1.8, .9), m.cream); monumentBlock.position.set(p.x, .9, p.z); monumentBlock.rotation.y = Math.atan2(md.x, md.z); monumentBlock.castShadow = true; group.add(monumentBlock);
  const monument = plaqueMesh(signTexture([spec.nameAr, spec.monumentEnglish || spec.name], { width: 1536, height: 384, background: '#2b3a6b', color: '#f4efe0' }), 4.8, 1.25);
  monument.position.set(p.x + md.x * .47, 1.05, p.z + md.z * .47); monument.rotation.y = Math.atan2(md.x, md.z); group.add(monument);
  colliders.push(boxPoly(world(p.x, p.z), 5.3, 1.0, Math.atan2(md.x, md.z)));

  // ---- the courtyard: paving, brick-edged garden beds, fountain plaza, lamps, benches
  annulus(.025, 0, R.inner, m.plazaStone);
  annulus(.04, 10.5, 12.5, m.cream);
  const fountain = new THREE.Mesh(new THREE.CylinderGeometry(3.2, 3.4, .6, 40), m.cream); fountain.position.y = .3; group.add(fountain);
  const water = new THREE.Mesh(new THREE.CircleGeometry(2.9, 40), m.water); water.rotation.x = -Math.PI / 2; water.position.y = .62; group.add(water);
  colliders.push(Array.from({ length: 12 }, (_, i) => world(Math.cos(i / 12 * Math.PI * 2) * 3.4, Math.sin(i / 12 * Math.PI * 2) * 3.4)));
  const beds = new MeshBatch(group, m.campusGrass), bedEdges = new MeshBatch(group, m.kufaBrick);
  const trees = [], lamps = [];
  for (const theta of arms) for (const s of [-1, 1]) {
    // A garden bed in each quarter between an arm and the plaza.
    const a = theta + s * Math.PI / 4.6, c = dir(a), cx = c.x * 22, cz = c.z * 22, yaw = a + Math.PI / 2;
    beds.add(cx, .12, cz, 9, .2, 6, yaw);
    for (const [u, v, w, h] of [[0, -3.1, 9.4, .3], [0, 3.1, 9.4, .3], [-4.6, 0, .3, 6.2], [4.6, 0, .3, 6.2]]) {
      const ox = Math.cos(yaw) * u + Math.sin(yaw) * v, oz = -Math.sin(yaw) * u + Math.cos(yaw) * v;
      bedEdges.add(cx + ox, .2, cz + oz, w, .4, h, yaw);
    }
    trees.push(world(cx + c.x * 1.5, cz + c.z * 1.5));
    lamps.push(dir(theta + s * Math.PI / 4));
  }
  beds.flush(false); bedEdges.flush();
  for (let i = 0; i < 8; i++) {
    const a = i * Math.PI / 4 + Math.PI / 8, b = dir(a);
    cream.add(b.x * 13.5, .45, b.z * 13.5, 1.8, .1, .55, a + Math.PI / 2);
    white.add(b.x * 13.5, .22, b.z * 13.5, 1.6, .44, .3, a + Math.PI / 2);
  }
  const lampSpots = [...lamps.map(l => ({ x: l.x * 12.6, z: l.z * 12.6 })), ...[-6, 6].map(t => out(R.outer + 8, t)), ...[-6, 6].map(t => out(R.outer + 20, t))];
  doubleGlobeLamps(group, lampSpots, m);
  for (const l of lampSpots) colliders.push(boxPoly(world(l.x, l.z), .3, .3, 0));

  [brick, cream, white, frame, glass, dark, roof, ac, tank, archGlass, archCream, infill, recess].forEach(b => b.flush());
  // Where the teacher waits: on the approach, a few steps out from the main entrance.
  const door = { ...world(out(R.outer + 3.5).x, out(R.outer + 3.5).z), facing: md };
  group.userData = { flags, colliders, trees, entrance: { angle: mainPhi, point: world(out(R.outer + 30).x, out(R.outer + 30).z), door } };
  return group;
}

function boxPoly(c, w, d, yaw) {
  const cs = Math.cos(yaw), sn = Math.sin(yaw);
  return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([u, v]) => ({ x: c.x + cs * u * w / 2 + sn * v * d / 2, z: c.z - sn * u * w / 2 + cs * v * d / 2 }));
}

/** Dark lamp posts with two white globes, as on the college lawns. */
export function doubleGlobeLamps(group, spots, m) {
  const poles = new MeshBatch(group, m.iron, new THREE.CylinderGeometry(.06, .1, 1, 10));
  const arms = new MeshBatch(group, m.iron), globes = new MeshBatch(group, m.lampGlobe, new THREE.SphereGeometry(.22, 16, 12));
  for (const p of spots) {
    poles.add(p.x, 2, p.z, 1, 4, 1);
    arms.add(p.x, 3.95, p.z, 1.0, .06, .06);
    for (const s of [-.45, .45]) globes.add(p.x + s, 4.2, p.z, 1, 1, 1);
  }
  poles.flush(); arms.flush(); globes.flush(false);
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
