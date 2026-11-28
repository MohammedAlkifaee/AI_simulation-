import * as THREE from './vendor/three.module.min.js';
import { MeshBatch, plaque, signTexture } from './materials.mjs';

export function buildDistrict(buildings, materials) {
  const group = new THREE.Group();
  const batches = new Map();
  const batch = material => {
    if (!batches.has(material)) batches.set(material, new MeshBatch(group, material));
    return batches.get(material);
  };
  const roofBatch = new MeshBatch(group, materials.roof, new THREE.ConeGeometry(1, 1, 4));
  buildings.forEach((building, index) => {
    const { x, z, yaw, width: w, depth: d, floors, type } = building;
    const h = floors * 3.4 + 1;
    const cos = Math.cos(yaw), sin = Math.sin(yaw);
    const add = (mat, px, py, pz, sx, sy, sz, color) => batch(mat).add(x + cos * px + sin * pz, py, z - sin * px + cos * pz, sx, sy, sz, yaw, color);
    add(materials.paving, 0, .12, 0, w + 3, .24, d + 3);
    add(type === 0 ? materials.brick : materials.plaster, 0, h / 2 + .3, 0, w, h, d, ['#fff1d8', '#dfd4c9', '#d6e0e1', '#ebcdb6', '#e2e1d7'][building.palette]);
    add(materials.darkStone, 0, .8, 0, w + .2, 1.2, d + .2);
    const glass = type === 2 ? materials.glass : materials.darkGlass;
    for (let floor = 0; floor < floors; floor++) {
      const y = 2.3 + floor * 3.4;
      if (floor > 0) add(materials.stone, 0, y - 1.45, 0, w + .35, .18, d + .35);
      for (const side of [-1, 1]) {
        for (let px = -w / 2 + 2; px < w / 2 - 1; px += 3) {
          const ww = type === 2 ? 2.6 : 1.65;
          add(materials.frame, px, y, side * (d / 2 + .08), ww + .22, 2.32, .16);
          add(glass, px, y, side * (d / 2 + .18), ww, 2.1, .07);
          add(materials.frame, px, y, side * (d / 2 + .24), .055, 2.1, .06);
          if (type === 1 && floor > 0 && Math.abs(px) < 2) {
            add(materials.stone, px, y - 1.15, side * (d / 2 + .8), 2.7, .17, 1.6);
            add(materials.metal, px, y - .3, side * (d / 2 + 1.5), 2.7, .08, .08);
            for (const post of [-1.2, 0, 1.2]) add(materials.metal, px + post, y - .7, side * (d / 2 + 1.5), .055, .9, .055);
          }
        }
        for (let pz = -d / 2 + 2; pz < d / 2 - 1; pz += 3) {
          add(materials.frame, side * (w / 2 + .08), y, pz, .16, 2.32, 1.87);
          add(glass, side * (w / 2 + .18), y, pz, .07, 2.1, 1.65);
        }
      }
    }
    add(materials.glass, 0, 1.5, -d / 2 - .2, 2, 2.6, .12);
    add(materials.metal, 0, 1.5, -d / 2 - .3, .08, 2.6, .12);
    add(materials.metal, 0, 3.1, -d / 2 - .9, 3.3, .18, 1.9);
    if (type === 0) {
      roofBatch.add(x, h + 2.1, z, w * .8, 4, d * .8, yaw + Math.PI / 4);
      add(materials.brick, w * .27, h + 2.4, d * .12, 1.1, 3, 1.2);
    } else {
      add(materials.darkStone, 0, h + .4, 0, w + .6, .3, d + .6);
      for (const side of [-1, 1]) {
        add(materials.stone, 0, h + .8, side * (d / 2), w + .5, .8, .22);
        add(materials.stone, side * (w / 2), h + .8, 0, .22, .8, d + .5);
      }
      add(materials.concrete, w * .18, h + 1.2, 0, 3, 1.6, 2.5);
      add(materials.metal, w * .18, h + 2.05, 0, 2.8, .1, 2.3);
      if (type === 2) {
        for (let px = -w / 2 + 1; px < w / 2; px += 3) add(materials.metal, px, h / 2 + 1, -d / 2 - .35, .14, h, .45);
      }
    }
    if (index % 4 === 0) {
      const frontage = new THREE.Group(); frontage.position.set(x, 0, z); frontage.rotation.y = yaw;
      const name = type === 0 ? 'CORNER CAFÉ' : type === 1 ? 'CITY RESIDENCES' : 'BUSINESS CENTRE';
      const board = plaque(frontage, signTexture([name], { width: 512, height: 96 }), 0, 3.65, -d / 2 - .4, Math.min(w - 1, 9), 1.3);
      board.rotation.y = Math.PI; group.add(frontage);
    }
  });
  batches.forEach(b => b.flush()); roofBatch.flush();
  return group;
}
