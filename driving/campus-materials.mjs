import * as THREE from './vendor/three.module.min.js';
import { canvasTexture, tiledMaterial } from './materials.mjs';
import { seededRandom } from './world-layout.mjs';
import { BAY, FLOOR } from './campus-geometry.mjs';

// Real-scale surfaces for the Kufa campus. One facade texture tile is one
// window bay (3.4 m) by one storey (3.8 m), so the windows follow the floors.

const PX = 512;
const sx = PX / BAY, sy = PX / FLOOR;

function bricks(ctx, random, { base = [216, 186, 128], mortar = '#cbb790', course = .075, length = .25, from = 0, to = PX, jitter = 16 } = {}) {
  ctx.fillStyle = mortar; ctx.fillRect(0, from, PX, to - from);
  const rowHeight = course * sy, brickWidth = length * sx;
  for (let y = from, row = 0; y < to; y += rowHeight, row++) {
    for (let x = -(row % 2) * brickWidth / 2; x < PX; x += brickWidth) {
      const j = (random() - .5) * jitter;
      ctx.fillStyle = `rgb(${base[0] + j},${base[1] + j * .9},${base[2] + j * .7})`;
      ctx.fillRect(x + 1, y + 1, brickWidth - 2, rowHeight - 1.6);
    }
  }
}

function glassGradient(ctx, x, y, w, h, top, bottom) {
  const g = ctx.createLinearGradient(x, y, x + w * .6, y + h);
  g.addColorStop(0, top); g.addColorStop(.45, bottom); g.addColorStop(.55, top); g.addColorStop(1, bottom);
  ctx.fillStyle = g; ctx.fillRect(x, y, w, h);
}

function pointedArch(ctx, x, y, w, h) {
  // A two-centred (pointed) arch outline; (x, y) is the bottom-left corner.
  ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x, y - h * .62);
  ctx.bezierCurveTo(x, y - h * .86, x + w * .28, y - h * .96, x + w / 2, y - h);
  ctx.bezierCurveTo(x + w * .72, y - h * .96, x + w, y - h * .86, x + w, y - h * .62);
  ctx.lineTo(x + w, y); ctx.closePath();
}

const facadePainters = {
  // Yellow Iraqi brick, aluminium windows with cream concrete lintels and sills.
  brick(ctx, random) {
    bricks(ctx, random);
    const pier = .32 * sx;
    ctx.fillStyle = '#00000012'; ctx.fillRect(0, 0, pier, PX); ctx.fillRect(PX - pier, 0, pier, PX);
    ctx.fillStyle = '#ffffff10'; ctx.fillRect(pier - 3, 0, 3, PX);
    const wx = .85 * sx, ww = 1.7 * sx, top = (FLOOR - 2.95) * sy, bottom = (FLOOR - .95) * sy;
    ctx.fillStyle = '#7b6a4f'; ctx.fillRect(wx - 6, top - 6, ww + 12, bottom - top + 10);   // reveal shadow
    glassGradient(ctx, wx, top, ww, bottom - top, '#56707b', '#22333c');
    ctx.fillStyle = '#d7d6cc';
    for (const x of [wx, wx + ww / 2 - 3, wx + ww - 7]) ctx.fillRect(x, top, 7, bottom - top);
    ctx.fillRect(wx, top, ww, 7); ctx.fillRect(wx, top + (bottom - top) * .3, ww, 6); ctx.fillRect(wx, bottom - 7, ww, 7);
    ctx.fillStyle = '#e8dfc8'; ctx.fillRect(wx - 16, top - 30, ww + 32, 24);          // lintel
    ctx.fillRect(wx - 12, bottom, ww + 24, 14);                                         // sill
    ctx.fillStyle = '#00000022'; ctx.fillRect(wx - 12, bottom + 14, ww + 24, 6);
    ctx.fillStyle = '#e9e0cb'; ctx.fillRect(0, PX - .3 * sy, PX, .3 * sy);              // floor band
    ctx.fillStyle = '#0000001c'; ctx.fillRect(0, PX - .3 * sy, PX, 3);
  },
  // Cream stone with tall pointed-arch windows and blue glazing (Presidency style).
  stone(ctx, random) {
    ctx.fillStyle = '#e4d6b9'; ctx.fillRect(0, 0, PX, PX);
    for (let y = 0, row = 0; y < PX; y += .38 * sy, row++) {
      for (let x = -(row % 2) * .4 * sx; x < PX; x += .8 * sx) {
        const j = (random() - .5) * 12;
        ctx.fillStyle = `rgb(${228 + j},${214 + j},${185 + j})`; ctx.fillRect(x + 1.5, y + 1.5, .8 * sx - 3, .38 * sy - 3);
      }
    }
    const wx = 1.0 * sx, ww = 1.4 * sx, base = (FLOOR - .7) * sy, height = 2.75 * sy;
    ctx.fillStyle = '#cbb894'; pointedArch(ctx, wx - 14, base + 10, ww + 28, height + 26); ctx.fill();
    ctx.save(); pointedArch(ctx, wx, base, ww, height); ctx.clip();
    glassGradient(ctx, wx, base - height, ww, height, '#3c74a3', '#123a5e');
    ctx.fillStyle = '#c9b07a';
    ctx.fillRect(wx + ww / 2 - 3, base - height, 6, height);
    for (const f of [.3, .55, .78]) ctx.fillRect(wx, base - height * f, ww, 5);
    ctx.restore();
    ctx.fillStyle = '#efe5cf'; ctx.fillRect(0, PX - .32 * sy, PX, .32 * sy);
  },
  // Student housing: rendered blockwork, square windows and split air-conditioner units.
  dorm(ctx, random) {
    ctx.fillStyle = '#dccbab'; ctx.fillRect(0, 0, PX, PX);
    for (let i = 0; i < 2500; i++) { ctx.fillStyle = random() > .5 ? '#ffffff12' : '#00000010'; ctx.fillRect(random() * PX, random() * PX, 2, 2); }
    const wx = .95 * sx, ww = 1.5 * sx, top = (FLOOR - 2.55) * sy, bottom = (FLOOR - 1.0) * sy;
    ctx.fillStyle = '#bba987'; ctx.fillRect(wx - 10, top - 10, ww + 20, bottom - top + 20);
    glassGradient(ctx, wx, top, ww, bottom - top, '#5c727c', '#26353d');
    ctx.fillStyle = '#e8e8e2'; ctx.fillRect(wx + ww / 2 - 3, top, 6, bottom - top);
    ctx.fillStyle = '#f2f1ec'; ctx.fillRect(wx + ww + 18, bottom - 70, 82, 56);         // AC unit
    ctx.fillStyle = '#9aa0a0'; ctx.beginPath(); ctx.arc(wx + ww + 50, bottom - 42, 19, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#c7b28d'; ctx.fillRect(0, PX - .25 * sy, PX, .25 * sy);
  },
  // Najaf houses: light render tinted per building, barred windows.
  house(ctx, random) {
    ctx.fillStyle = '#f2efe8'; ctx.fillRect(0, 0, PX, PX);
    for (let i = 0; i < 2000; i++) { ctx.fillStyle = random() > .5 ? '#ffffff18' : '#0000000c'; ctx.fillRect(random() * PX, random() * PX, 2, 2); }
    if (random() > .2) {
      const wx = 1.1 * sx, ww = 1.2 * sx, top = (FLOOR - 2.4) * sy, bottom = (FLOOR - 1.1) * sy;
      ctx.fillStyle = '#c9c3b7'; ctx.fillRect(wx - 8, top - 8, ww + 16, bottom - top + 16);
      glassGradient(ctx, wx, top, ww, bottom - top, '#5a6a70', '#2c383d');
      ctx.fillStyle = '#3a3a38';
      for (let x = wx + 12; x < wx + ww; x += 22) ctx.fillRect(x, top, 4, bottom - top);
      ctx.fillRect(wx, top + (bottom - top) / 2, ww, 4);
    }
    ctx.fillStyle = '#d6d0c4'; ctx.fillRect(0, PX - .22 * sy, PX, .22 * sy);
  },
  plainBrick(ctx, random) {
    bricks(ctx, random);
    ctx.fillStyle = '#ece3cf'; ctx.fillRect(0, 0, PX, .1 * sy);
  },
};

function facadeTexture(kind) {
  const texture = canvasTexture(PX, PX, (ctx) => facadePainters[kind](ctx, seededRandom(kind.length * 977)));
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.anisotropy = 8;
  return texture;
}

function noiseTexture(base, specks, size = 512, seed = 7, extra) {
  const random = seededRandom(seed);
  const texture = canvasTexture(size, size, (ctx, w, h) => {
    ctx.fillStyle = base; ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < specks; i++) {
      ctx.fillStyle = random() > .5 ? `rgba(255,250,235,${random() * .14})` : `rgba(60,45,20,${random() * .12})`;
      ctx.fillRect(random() * w, random() * h, 1 + random() * 3, 1 + random() * 3);
    }
    extra?.(ctx, w, h, random);
  });
  return texture;
}

export function createCampusMaterials(base) {
  const keep = m => { m.userData.persistent = true; return m; };
  const std = (color, other = {}) => keep(new THREE.MeshStandardMaterial({ color, roughness: .8, ...other }));
  const facade = (kind, options = {}) => keep(new THREE.MeshStandardMaterial({ map: facadeTexture(kind), roughness: .82, ...options }));
  // Real-scale bricks: 7.5 cm courses on a 1.5 m world tile.
  const brickTexture = canvasTexture(512, 512, ctx => {
    const random = seededRandom(5);
    ctx.fillStyle = '#ccb68f'; ctx.fillRect(0, 0, 512, 512);
    const row = 512 / 20, length = 512 / 6;
    for (let r = 0; r < 20; r++) for (let x = -(r % 2) * length / 2; x < 512; x += length) {
      const j = (random() - .5) * 18;
      ctx.fillStyle = `rgb(${215 + j},${184 + j * .9},${126 + j * .6})`; ctx.fillRect(x + 1.5, r * row + 1.5, length - 3, row - 2.5);
    }
  });
  const mats = {
    facadeBrick: facade('brick'), facadeStone: facade('stone'), facadeDorm: facade('dorm'),
    facadeHouse: facade('house', { vertexColors: true }), parapet: facade('plainBrick', { side: THREE.DoubleSide }),
    kufaBrick: keep(tiledMaterial(brickTexture, 1.5)),
    cream: keep(tiledMaterial(noiseTexture('#ddd0b4', 9000, 512, 11), 4)),
    whitePlaster: keep(tiledMaterial(noiseTexture('#ebe8df', 7000, 512, 12), 4)),
    roofDeck: keep(tiledMaterial(noiseTexture('#b5ab97', 14000, 512, 13), 5)),
    sand: keep(tiledMaterial(noiseTexture('#c9b089', 40000, 512, 14), 9)),
    campusGrass: keep(tiledMaterial(noiseTexture('#6f8a4a', 40000, 512, 15, (ctx, w, h, random) => {
      for (let i = 0; i < 9000; i++) { ctx.fillStyle = `rgba(${60 + random() * 60},${100 + random() * 50},40,.35)`; ctx.fillRect(random() * w, random() * h, 1, 3 + random() * 5); }
    }), 6)),
    turf: std('#4f8a43', { roughness: .95 }),
    track: std('#a4553f', { roughness: .95 }),
    parkingLot: keep(tiledMaterial(noiseTexture('#5b5e5e', 20000, 512, 16), 6)),
    plazaStone: keep(tiledMaterial(noiseTexture('#cbc0aa', 12000, 512, 17, (ctx, w, h) => {
      ctx.strokeStyle = '#b8ad97'; ctx.lineWidth = 2;
      for (let i = 0; i <= 8; i++) { ctx.beginPath(); ctx.moveTo(i * w / 8, 0); ctx.lineTo(i * w / 8, h); ctx.moveTo(0, i * h / 8); ctx.lineTo(w, i * h / 8); ctx.stroke(); }
    }), 4)),
    curb: std('#d1cbbd'), median: std('#c8c0ae'),
    glass: base.glass, darkGlass: std('#243740', { metalness: .55, roughness: .32, envMapIntensity: 1.1 }),
    blueGlass: base.blueGlass, frame: std('#d4d3c8', { metalness: .45, roughness: .4 }),
    gold: base.gold, metal: base.metal, white: std('#e9e6de', { roughness: .6 }),
    iron: std('#2e3335', { metalness: .6, roughness: .45 }),
    tank: std('#e9ecea', { roughness: .6 }), tankBlack: std('#262a2b', { roughness: .7 }),
    acUnit: std('#d8dad6', { roughness: .5 }),
    water: base.water, hedge: base.hedge, trunk: base.trunk, leaves: base.leaves,
    shrub: std('#5f7447', { roughness: .95 }),
    palmLeaf: keep(new THREE.MeshStandardMaterial({ color: '#4f7340', roughness: .85, side: THREE.DoubleSide })),
    palmTrunk: keep(tiledMaterial(noiseTexture('#7a6248', 9000, 256, 18, (ctx, w, h) => {
      ctx.strokeStyle = '#5c4834'; ctx.lineWidth = 3;
      for (let y = 0; y < h; y += 12) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y + 4); ctx.stroke(); }
    }), 1.2)),
    carPaint: keep(new THREE.MeshStandardMaterial({ color: '#ffffff', metalness: .5, roughness: .35, envMapIntensity: 1.2 })),
    coffer: std('#6b4a2c', { roughness: .6 }),
    railing: keep(new THREE.MeshStandardMaterial({ map: railingTexture(), alphaTest: .5, side: THREE.DoubleSide, metalness: .5, roughness: .45 })),
    lampGlow: base.lamp,
  };
  return mats;
}

function railingTexture() {
  const texture = canvasTexture(256, 256, (ctx, w, h) => {
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = '#2d3335';
    ctx.fillRect(0, 10, w, 9); ctx.fillRect(0, h - 26, w, 9);
    for (let x = 6; x < w; x += 21) {
      ctx.fillRect(x, 0, 6, h);
      ctx.beginPath(); ctx.moveTo(x - 4, 6); ctx.lineTo(x + 3, -6); ctx.lineTo(x + 10, 6); ctx.fill();
    }
  });
  texture.wrapS = THREE.RepeatWrapping;
  texture.repeat.set(2, 1);
  return texture;
}

/** A banner in the style of the college's own signs: red Arabic, blue English band. */
export function collegeSign(arabic, english, extra) {
  return canvasTexture(2048, 560, (ctx, w, h) => {
    ctx.fillStyle = '#f4f6f6'; ctx.fillRect(0, 0, w, h);
    const g = ctx.createLinearGradient(0, 0, w, 0); g.addColorStop(0, '#e7eef3'); g.addColorStop(1, '#ffffff');
    ctx.fillStyle = g; ctx.fillRect(0, 0, w, h * .7);
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillStyle = '#c62f36'; ctx.font = 'bold 150px "Geeza Pro", "Noto Naskh Arabic", "Arial", sans-serif';
    ctx.fillText(arabic, w / 2, h * .36, w * .6);
    ctx.fillStyle = '#26306e'; ctx.fillRect(0, h * .7, w, h * .3);
    ctx.fillStyle = '#ffffff'; ctx.font = '600 82px Arial, sans-serif';
    ctx.fillText(english, w / 2, h * .85, w * .86);
    if (extra) { ctx.fillStyle = '#26306e'; ctx.font = '500 40px Arial, sans-serif'; ctx.fillText(extra, w / 2, h * .62, w * .6); }
    ctx.strokeStyle = '#cfd4d8'; ctx.lineWidth = 8; ctx.strokeRect(4, 4, w - 8, h - 8);
  });
}

/** Coffered ceiling with rosettes, as photographed in the CS & Math entrance passage. */
export function cofferTexture() {
  const texture = canvasTexture(512, 512, (ctx, w, h) => {
    ctx.fillStyle = '#3d2a1c'; ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) {
      const x = i * w / 4, y = j * h / 4, s = w / 4;
      ctx.fillStyle = '#8a6a48'; ctx.fillRect(x + 6, y + 6, s - 12, s - 12);
      ctx.fillStyle = '#b8966a'; ctx.fillRect(x + 14, y + 14, s - 28, s - 28);
      ctx.fillStyle = '#e2c98f'; ctx.beginPath(); ctx.arc(x + s / 2, y + s / 2, 16, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#7b5c3b'; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(x + s / 2, y + s / 2, 26, 0, Math.PI * 2); ctx.stroke();
    }
  });
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  return texture;
}
