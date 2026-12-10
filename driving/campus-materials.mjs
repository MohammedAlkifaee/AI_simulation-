import * as THREE from './vendor/three.module.min.js';
import { canvasTexture, seededRandom, tiledMaterial } from './materials.mjs';
import { BAY, FLOOR } from './campus-geometry.mjs';

// Real-scale surfaces for the Kufa campus. One facade texture tile is one
// window bay (3.4 m) by one storey (3.8 m), so the windows follow the floors.

const PX = 512;
const sx = PX / BAY, sy = PX / FLOOR;

// Every facade is painted twice from the same layout: once in colour, and once
// as a height field (mortar and windows recessed, sills and lintels proud) that
// becomes a normal map, so low sun picks out the brick relief.
const gray = h => { const v = Math.round(Math.max(0, Math.min(1, h)) * 255); return `rgb(${v},${v},${v})`; };

function bricks(ctx, random, H, { base = [216, 186, 128], mortar = '#cbb790', course = .075, length = .25, from = 0, to = PX, jitter = 16 } = {}) {
  ctx.fillStyle = H ? gray(.32) : mortar; ctx.fillRect(0, from, PX, to - from);
  const rowHeight = course * sy, brickWidth = length * sx;
  for (let y = from, row = 0; y < to; y += rowHeight, row++) {
    for (let x = -(row % 2) * brickWidth / 2; x < PX; x += brickWidth) {
      const j = (random() - .5) * jitter;
      ctx.fillStyle = H ? gray(.6 + j / 200) : `rgb(${base[0] + j},${base[1] + j * .9},${base[2] + j * .7})`;
      ctx.fillRect(x + 1, y + 1, brickWidth - 2, rowHeight - 1.6);
    }
  }
}

function glassGradient(ctx, x, y, w, h, top, bottom, H) {
  if (H) { ctx.fillStyle = gray(.08); ctx.fillRect(x, y, w, h); return; }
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

/** Dust and rain streaks under sills and a dusty base: weathering in colour mode only. */
function weather(ctx, random, H, sills) {
  if (H) return;
  for (const [x0, x1, y] of sills) for (let x = x0; x < x1; x += 3 + random() * 6) {
    ctx.fillStyle = `rgba(90,70,45,${.03 + random() * .05})`; ctx.fillRect(x, y, 2 + random() * 3, 30 + random() * 90);
  }
  const dust = ctx.createLinearGradient(0, PX * .7, 0, PX);
  dust.addColorStop(0, 'rgba(150,120,80,0)'); dust.addColorStop(1, 'rgba(150,120,80,.12)');
  ctx.fillStyle = dust; ctx.fillRect(0, PX * .7, PX, PX * .3);
}

const facadePainters = {
  // Yellow Iraqi brick, aluminium windows with cream concrete lintels and sills.
  brick(ctx, random, H) {
    const c = (color, height) => H ? gray(height) : color;
    bricks(ctx, random, H);
    const pier = .32 * sx;
    if (!H) { ctx.fillStyle = '#00000012'; ctx.fillRect(0, 0, pier, PX); ctx.fillRect(PX - pier, 0, pier, PX); ctx.fillStyle = '#ffffff10'; ctx.fillRect(pier - 3, 0, 3, PX); }
    const wx = .85 * sx, ww = 1.7 * sx, top = (FLOOR - 2.95) * sy, bottom = (FLOOR - .95) * sy;
    ctx.fillStyle = c('#7b6a4f', .16); ctx.fillRect(wx - 6, top - 6, ww + 12, bottom - top + 10);   // reveal
    glassGradient(ctx, wx, top, ww, bottom - top, '#56707b', '#22333c', H);
    ctx.fillStyle = c('#d7d6cc', .3);
    for (const x of [wx, wx + ww / 2 - 3, wx + ww - 7]) ctx.fillRect(x, top, 7, bottom - top);
    ctx.fillRect(wx, top, ww, 7); ctx.fillRect(wx, top + (bottom - top) * .3, ww, 6); ctx.fillRect(wx, bottom - 7, ww, 7);
    ctx.fillStyle = c('#e8dfc8', .82); ctx.fillRect(wx - 16, top - 30, ww + 32, 24);           // lintel
    ctx.fillStyle = c('#e8dfc8', .9); ctx.fillRect(wx - 12, bottom, ww + 24, 14);               // sill
    if (!H) { ctx.fillStyle = '#00000022'; ctx.fillRect(wx - 12, bottom + 14, ww + 24, 6); }
    weather(ctx, random, H, [[wx - 10, wx + ww + 10, bottom + 14]]);
    ctx.fillStyle = c('#e9e0cb', .74); ctx.fillRect(0, PX - .3 * sy, PX, .3 * sy);             // floor band
    if (!H) { ctx.fillStyle = '#0000001c'; ctx.fillRect(0, PX - .3 * sy, PX, 3); }
  },
  // Cream stone with tall pointed-arch windows and blue glazing (Presidency style).
  stone(ctx, random, H) {
    const c = (color, height) => H ? gray(height) : color;
    ctx.fillStyle = c('#e4d6b9', .34); ctx.fillRect(0, 0, PX, PX);
    for (let y = 0, row = 0; y < PX; y += .38 * sy, row++) {
      for (let x = -(row % 2) * .4 * sx; x < PX; x += .8 * sx) {
        const j = (random() - .5) * 12;
        ctx.fillStyle = H ? gray(.58 + j / 150) : `rgb(${228 + j},${214 + j},${185 + j})`; ctx.fillRect(x + 1.5, y + 1.5, .8 * sx - 3, .38 * sy - 3);
      }
    }
    const wx = 1.0 * sx, ww = 1.4 * sx, base = (FLOOR - .7) * sy, height = 2.75 * sy;
    ctx.fillStyle = c('#cbb894', .8); pointedArch(ctx, wx - 14, base + 10, ww + 28, height + 26); ctx.fill();
    ctx.save(); pointedArch(ctx, wx, base, ww, height); ctx.clip();
    glassGradient(ctx, wx, base - height, ww, height, '#3c74a3', '#123a5e', H);
    ctx.fillStyle = c('#c9b07a', .3);
    ctx.fillRect(wx + ww / 2 - 3, base - height, 6, height);
    for (const f of [.3, .55, .78]) ctx.fillRect(wx, base - height * f, ww, 5);
    ctx.restore();
    weather(ctx, random, H, [[wx - 12, wx + ww + 12, base + 12]]);
    ctx.fillStyle = c('#efe5cf', .76); ctx.fillRect(0, PX - .32 * sy, PX, .32 * sy);
  },
  // Student housing: rendered blockwork, square windows and split air-conditioner units.
  dorm(ctx, random, H) {
    const c = (color, height) => H ? gray(height) : color;
    ctx.fillStyle = c('#dccbab', .55); ctx.fillRect(0, 0, PX, PX);
    for (let i = 0; i < 2500; i++) { ctx.fillStyle = H ? gray(.5 + random() * .1) : random() > .5 ? '#ffffff12' : '#00000010'; ctx.fillRect(random() * PX, random() * PX, 2, 2); }
    const wx = .95 * sx, ww = 1.5 * sx, top = (FLOOR - 2.55) * sy, bottom = (FLOOR - 1.0) * sy;
    ctx.fillStyle = c('#bba987', .25); ctx.fillRect(wx - 10, top - 10, ww + 20, bottom - top + 20);
    glassGradient(ctx, wx, top, ww, bottom - top, '#5c727c', '#26353d', H);
    ctx.fillStyle = c('#e8e8e2', .32); ctx.fillRect(wx + ww / 2 - 3, top, 6, bottom - top);
    ctx.fillStyle = c('#f2f1ec', .95); ctx.fillRect(wx + ww + 18, bottom - 70, 82, 56);         // AC unit
    ctx.fillStyle = c('#9aa0a0', .7); ctx.beginPath(); ctx.arc(wx + ww + 50, bottom - 42, 19, 0, Math.PI * 2); ctx.fill();
    weather(ctx, random, H, [[wx - 10, wx + ww + 10, bottom + 10], [wx + ww + 20, wx + ww + 98, bottom - 14]]);
    ctx.fillStyle = c('#c7b28d', .7); ctx.fillRect(0, PX - .25 * sy, PX, .25 * sy);
  },
  // Najaf houses: light render tinted per building, barred windows.
  house(ctx, random, H) {
    const c = (color, height) => H ? gray(height) : color;
    ctx.fillStyle = c('#f2efe8', .55); ctx.fillRect(0, 0, PX, PX);
    for (let i = 0; i < 2000; i++) { ctx.fillStyle = H ? gray(.5 + random() * .1) : random() > .5 ? '#ffffff18' : '#0000000c'; ctx.fillRect(random() * PX, random() * PX, 2, 2); }
    const wx = 1.1 * sx, ww = 1.2 * sx, top = (FLOOR - 2.4) * sy, bottom = (FLOOR - 1.1) * sy;
    ctx.fillStyle = c('#c9c3b7', .25); ctx.fillRect(wx - 8, top - 8, ww + 16, bottom - top + 16);
    glassGradient(ctx, wx, top, ww, bottom - top, '#5a6a70', '#2c383d', H);
    ctx.fillStyle = c('#3a3a38', .45);
    for (let x = wx + 12; x < wx + ww; x += 22) ctx.fillRect(x, top, 4, bottom - top);
    ctx.fillRect(wx, top + (bottom - top) / 2, ww, 4);
    weather(ctx, random, H, [[wx - 8, wx + ww + 8, bottom + 8]]);
    ctx.fillStyle = c('#d6d0c4', .68); ctx.fillRect(0, PX - .22 * sy, PX, .22 * sy);
  },
  // Prefabricated halls: white sandwich panels with ribs, a high window band and a door.
  hall(ctx, random, H) {
    const c = (color, height) => H ? gray(height) : color;
    ctx.fillStyle = c('#ebe8e0', .55); ctx.fillRect(0, 0, PX, PX);
    for (let x = 0; x < PX; x += .6 * sx) { ctx.fillStyle = c('#d3d0c7', .4); ctx.fillRect(x, 0, 3, PX); ctx.fillStyle = c('#f6f4ee', .65); ctx.fillRect(x + 3, 0, 2, PX); }
    const top = (FLOOR - 3.4) * sy, bottom = (FLOOR - 2.75) * sy;
    ctx.fillStyle = c('#a9a59c', .25); ctx.fillRect(.4 * sx - 4, top - 4, 2.6 * sx + 8, bottom - top + 8);
    glassGradient(ctx, .4 * sx, top, 2.6 * sx, bottom - top, '#5a6c74', '#2b3a40', H);
    weather(ctx, random, H, [[.4 * sx, 3 * sx, bottom + 4]]);
    ctx.fillStyle = c('#c9c5bb', .7); ctx.fillRect(0, PX - .18 * sy, PX, .18 * sy);
  },
  plainBrick(ctx, random, H) {
    bricks(ctx, random, H);
    ctx.fillStyle = H ? gray(.75) : '#ece3cf'; ctx.fillRect(0, 0, PX, .1 * sy);
  },

  // ---- Facades of individual colleges, painted from photographs of each one.

  // College of Arts ground floor and the Pharmacy wings: yellow brick with
  // round-arched windows in cream surrounds and a keystone.
  brickArch(ctx, random, H) {
    const c = (color, height) => H ? gray(height) : color;
    bricks(ctx, random, H);
    const wx = .8 * sx, ww = 1.8 * sx, bottom = (FLOOR - .9) * sy, h = 2.45 * sy;
    ctx.fillStyle = c('#e8dfc8', .86); roundArch(ctx, wx - 18, bottom + 4, ww + 36, h + 24); ctx.fill();
    ctx.fillStyle = c('#7b6a4f', .16); roundArch(ctx, wx - 5, bottom, ww + 10, h + 5); ctx.fill();
    ctx.save(); roundArch(ctx, wx, bottom, ww, h); ctx.clip();
    glassGradient(ctx, wx, bottom - h, ww, h, '#56707b', '#22333c', H);
    ctx.fillStyle = c('#d7d6cc', .3);
    ctx.fillRect(wx + ww / 2 - 3, bottom - h, 6, h); ctx.fillRect(wx, bottom - h + ww / 2, ww, 6); ctx.fillRect(wx, bottom - h * .38, ww, 5);
    ctx.restore();
    ctx.fillStyle = c('#f0e8d3', .95); ctx.fillRect(wx + ww / 2 - 11, bottom - h - 24, 22, 28);       // keystone
    ctx.fillStyle = c('#e8dfc8', .9); ctx.fillRect(wx - 14, bottom, ww + 28, 14);                      // sill
    weather(ctx, random, H, [[wx - 10, wx + ww + 10, bottom + 14]]);
    ctx.fillStyle = c('#e9e0cb', .74); ctx.fillRect(0, PX - .3 * sy, PX, .3 * sy);
  },
  // College of Arts upper floor and the Nursing ground floor: white render with
  // rectangular windows in a raised surround.
  whiteRender(ctx, random, H) {
    const c = (color, height) => H ? gray(height) : color;
    plaster(ctx, random, H, '#ece7dc');
    const wx = .9 * sx, ww = 1.6 * sx, top = (FLOOR - 2.9) * sy, bottom = (FLOOR - 1.05) * sy;
    ctx.fillStyle = c('#dcd5c6', .7); ctx.fillRect(wx - 16, top - 16, ww + 32, bottom - top + 30);
    ctx.fillStyle = c('#8e8676', .16); ctx.fillRect(wx - 4, top - 4, ww + 8, bottom - top + 8);
    glassGradient(ctx, wx, top, ww, bottom - top, '#58707a', '#23323a', H);
    ctx.fillStyle = c('#e9e9e3', .3);
    ctx.fillRect(wx + ww / 2 - 3, top, 6, bottom - top); ctx.fillRect(wx, top + (bottom - top) * .32, ww, 5);
    ctx.fillStyle = c('#f1ede4', .92); ctx.fillRect(wx - 20, bottom + 10, ww + 40, 12);
    weather(ctx, random, H, [[wx - 14, wx + ww + 14, bottom + 22]]);
    ctx.fillStyle = c('#ddd6c6', .72); ctx.fillRect(0, PX - .28 * sy, PX, .28 * sy);
  },
  // College of Medicine: white render, wide dark-framed windows and yellow-brick
  // piers between the bays.
  medicine(ctx, random, H) {
    const c = (color, height) => H ? gray(height) : color;
    plaster(ctx, random, H, '#efebe3');
    const pier = .45 * sx;
    ctx.save(); ctx.beginPath(); ctx.rect(0, 0, pier, PX); ctx.rect(PX - pier, 0, pier, PX); ctx.clip();
    bricks(ctx, random, H); ctx.restore();
    if (!H) { ctx.fillStyle = '#00000018'; ctx.fillRect(pier, 0, 4, PX); ctx.fillRect(PX - pier - 4, 0, 4, PX); }
    const wx = .75 * sx, ww = 1.9 * sx, top = (FLOOR - 2.85) * sy, bottom = (FLOOR - .95) * sy;
    ctx.fillStyle = c('#e3ded3', .62); ctx.fillRect(wx, bottom, ww, .6 * sy);                        // spandrel
    ctx.fillStyle = c('#2a2e30', .3); ctx.fillRect(wx - 9, top - 9, ww + 18, bottom - top + 18);
    glassGradient(ctx, wx, top, ww, bottom - top, '#3e505a', '#121a1f', H);
    ctx.fillStyle = c('#2a2e30', .3);
    for (const f of [1 / 3, 2 / 3]) ctx.fillRect(wx + ww * f - 4, top, 8, bottom - top);
    ctx.fillRect(wx, top + (bottom - top) * .28, ww, 6);
    weather(ctx, random, H, [[wx, wx + ww, bottom + 2]]);
    ctx.fillStyle = c('#dcd6ca', .72); ctx.fillRect(0, PX - .3 * sy, PX, .3 * sy);
  },
  // College of Pharmacy towers and upper floors: brick with small windows.
  brickSmall(ctx, random, H) {
    const c = (color, height) => H ? gray(height) : color;
    bricks(ctx, random, H);
    const top = (FLOOR - 2.65) * sy, bottom = (FLOOR - 1.55) * sy, w = .62 * sx;
    for (const x of [.72 * sx, 2.06 * sx]) {
      ctx.fillStyle = c('#7b6a4f', .16); ctx.fillRect(x - 4, top - 4, w + 8, bottom - top + 8);
      glassGradient(ctx, x, top, w, bottom - top, '#56707b', '#22333c', H);
      ctx.fillStyle = c('#d7d6cc', .3); ctx.fillRect(x + w / 2 - 3, top, 6, bottom - top);
      ctx.fillStyle = c('#e8dfc8', .86); ctx.fillRect(x - 10, top - 20, w + 20, 16); ctx.fillRect(x - 10, bottom, w + 20, 12);
    }
    weather(ctx, random, H, [[.72 * sx - 8, .72 * sx + w + 8, bottom + 12], [2.06 * sx - 8, 2.06 * sx + w + 8, bottom + 12]]);
    ctx.fillStyle = c('#e9e0cb', .74); ctx.fillRect(0, PX - .22 * sy, PX, .22 * sy);
  },
  // College of Science: brick with pairs of tall, narrow round-topped windows in white frames.
  science(ctx, random, H) {
    const c = (color, height) => H ? gray(height) : color;
    bricks(ctx, random, H);
    const bottom = (FLOOR - .55) * sy, h = 2.9 * sy, w = .56 * sx;
    for (const x of [.95 * sx, 1.95 * sx]) {
      ctx.fillStyle = c('#f2f0ea', .82); roundArch(ctx, x - 9, bottom + 6, w + 18, h + 15); ctx.fill();
      ctx.save(); roundArch(ctx, x, bottom, w, h); ctx.clip();
      glassGradient(ctx, x, bottom - h, w, h, '#5a737d', '#22333c', H);
      ctx.fillStyle = c('#f2f0ea', .3);
      for (const f of [.3, .62]) ctx.fillRect(x, bottom - h * f, w, 5);
      ctx.restore();
    }
    weather(ctx, random, H, [[.95 * sx - 8, 2.51 * sx + 8, bottom + 6]]);
    ctx.fillStyle = c('#e9e0cb', .74); ctx.fillRect(0, PX - .18 * sy, PX, .18 * sy);
  },
  // College of Science top floor: a row of round windows in white rings.
  scienceTop(ctx, random, H) {
    const c = (color, height) => H ? gray(height) : color;
    bricks(ctx, random, H);
    const x = 1.7 * sx, y = (FLOOR - 1.95) * sy, r = .55 * sx;
    ctx.fillStyle = c('#f2f0ea', .85); ctx.beginPath(); ctx.arc(x, y, r + .13 * sx, 0, Math.PI * 2); ctx.fill();
    ctx.save(); ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.clip();
    glassGradient(ctx, x - r, y - r, r * 2, r * 2, '#5a737d', '#22333c', H);
    ctx.fillStyle = c('#f2f0ea', .3); ctx.fillRect(x - 3, y - r, 6, r * 2); ctx.fillRect(x - r, y - 3, r * 2, 6);
    ctx.restore();
    weather(ctx, random, H, [[x - r * .7, x + r * .7, y + r + 14]]);
  },
  // College of Jurisprudence: deeper ochre brick, narrow pointed-arch windows
  // and a projecting brick course, like a fortress wall.
  fortress(ctx, random, H) {
    const c = (color, height) => H ? gray(height) : color;
    bricks(ctx, random, H, { base: [206, 170, 114], mortar: '#c2a77c' });
    ctx.fillStyle = c('#c39d66', .78); ctx.fillRect(0, .18 * sy, PX, .16 * sy);
    if (!H) { ctx.fillStyle = '#00000024'; ctx.fillRect(0, .34 * sy, PX, 4); }
    const w = .78 * sx, x = 1.7 * sx - w / 2, bottom = (FLOOR - 1.05) * sy, h = 2.0 * sy;
    ctx.fillStyle = c('#e4d8bd', .8); pointedArch(ctx, x - 12, bottom + 6, w + 24, h + 18); ctx.fill();
    ctx.fillStyle = c('#6f5d43', .14); pointedArch(ctx, x - 3, bottom, w + 6, h + 4); ctx.fill();
    ctx.save(); pointedArch(ctx, x, bottom, w, h); ctx.clip();
    glassGradient(ctx, x, bottom - h, w, h, '#526a74', '#1f2f37', H);
    ctx.fillStyle = c('#d7d6cc', .3); ctx.fillRect(x + w / 2 - 3, bottom - h, 6, h); ctx.fillRect(x, bottom - h * .4, w, 5);
    ctx.restore();
    // Lattice brick panel under the window (open bond, as on the entrance screens).
    for (let row = 0; row < 3; row++) for (let i = 0; i < 4; i++) {
      ctx.fillStyle = c('#5c4a33', .12); ctx.fillRect(x + 4 + i * (w - 8) / 4 + (row % 2) * 6, bottom + 18 + row * 16, 10, 8);
    }
    weather(ctx, random, H, [[x - 8, x + w + 8, bottom + 6]]);
  },
  // Two storeys per tile: tall white pointed-arch panels, one window per floor,
  // between yellow-brick piers (College of Languages, Engineering Deanship).
  brickArcade(ctx, random, H) { arcade(ctx, random, H, true); },
  // Two storeys per tile: white render with tall pointed-arch recesses (College of Nursing).
  whiteArcade(ctx, random, H) { arcade(ctx, random, H, false); },
};

/** A round-topped (semicircular) arch outline; (x, y) is the bottom-left corner. */
function roundArch(ctx, x, y, w, h) {
  const r = w / 2;
  ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x, y - h + r); ctx.arc(x + r, y - h + r, r, Math.PI, 0); ctx.lineTo(x + w, y); ctx.closePath();
}

function plaster(ctx, random, H, color) {
  ctx.fillStyle = H ? gray(.55) : color; ctx.fillRect(0, 0, PX, PX);
  for (let i = 0; i < 2600; i++) {
    ctx.fillStyle = H ? gray(.5 + random() * .1) : random() > .5 ? '#ffffff14' : '#0000000d';
    ctx.fillRect(random() * PX, random() * PX, 2, 2);
  }
}

/** Facade tiles spanning two storeys (3.4 m × 7.6 m): the arch rises through both floors. */
export const TWO_STOREY = new Set(['brickArcade', 'whiteArcade']);

function arcade(ctx, random, H, brick) {
  const c = (color, height) => H ? gray(height) : color;
  const ty = PX / (2 * FLOOR);                         // pixels per metre, vertically
  if (brick) bricks(ctx, random, H, { course: .075 * ty / sy });
  else plaster(ctx, random, H, '#eeeae1');
  const x = .42 * sx, w = 2.56 * sx, bottom = PX - .3 * ty, h = 6.85 * ty;
  ctx.fillStyle = c(brick ? '#efe9dc' : '#dcd6c8', brick ? .72 : .32); pointedArch(ctx, x, bottom, w, h); ctx.fill();
  if (!H && !brick) { ctx.fillStyle = '#00000016'; pointedArch(ctx, x, bottom, 10, h * .62); ctx.fill(); ctx.fillRect(x, bottom - h * .62, w, 6); }
  if (!H && brick) { ctx.strokeStyle = '#d9cfb8'; ctx.lineWidth = 5; pointedArch(ctx, x + 3, bottom, w - 6, h - 3); ctx.stroke(); }
  // One window per floor inside the arch, given as metres above the tile's foot.
  const wx = x + .42 * sx, ww = w - .84 * sx, Y = m => (2 * FLOOR - m) * ty;
  ctx.save(); pointedArch(ctx, x, bottom, w, h); ctx.clip();
  for (const [low, high] of [[.95, 2.85], [FLOOR + .85, FLOOR + 2.45]]) {
    ctx.fillStyle = c('#2c3133', .2); ctx.fillRect(wx - 6, Y(high) - 6, ww + 12, Y(low) - Y(high) + 12);
    glassGradient(ctx, wx, Y(high), ww, Y(low) - Y(high), '#4f6872', '#1b2a31', H);
    ctx.fillStyle = c('#e6e5df', .3); ctx.fillRect(wx + ww / 2 - 3, Y(high), 6, Y(low) - Y(high)); ctx.fillRect(wx, Y(high) + (Y(low) - Y(high)) * .3, ww, 5);
  }
  // Spandrel panel between the two windows.
  ctx.fillStyle = c(brick ? '#e4dccb' : '#e7e2d6', .5); ctx.fillRect(wx, Y(FLOOR + .6), ww, Y(3.1) - Y(FLOOR + .6));
  ctx.restore();
  weather(ctx, random, H, [[wx, wx + ww, Y(.95)]]);
  ctx.fillStyle = c(brick ? '#e9e0cb' : '#ddd6c6', .74); ctx.fillRect(0, PX - .3 * ty, PX, .3 * ty);
}

function facadeTexture(kind) {
  const texture = canvasTexture(PX, PX, (ctx) => facadePainters[kind](ctx, seededRandom(kind.length * 977), false));
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.anisotropy = 8;
  return texture;
}

/** Height field → tangent-space normal map (OpenGL convention, as three.js expects). */
export function normalTexture(paintHeight, size = PX, strength = 2.4) {
  const heightCanvas = document.createElement('canvas'); heightCanvas.width = heightCanvas.height = size;
  const hctx = heightCanvas.getContext('2d');
  paintHeight(hctx, size);
  const src = hctx.getImageData(0, 0, size, size).data;
  const h = (x, y) => src[(((y + size) % size) * size + ((x + size) % size)) * 4] / 255;
  const texture = canvasTexture(size, size, (ctx) => {
    const out = ctx.createImageData(size, size);
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      const dx = h(x + 1, y) - h(x - 1, y), dy = h(x, y + 1) - h(x, y - 1);
      let nx = -dx * strength, ny = dy * strength;
      const len = Math.hypot(nx, ny, 1); nx /= len; ny /= len;
      const i = (y * size + x) * 4;
      out.data[i] = (nx * .5 + .5) * 255; out.data[i + 1] = (ny * .5 + .5) * 255; out.data[i + 2] = (1 / len * .5 + .5) * 255; out.data[i + 3] = 255;
    }
    ctx.putImageData(out, 0, 0);
  });
  texture.colorSpace = THREE.NoColorSpace;
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.anisotropy = 8;
  return texture;
}

function facadeNormals(kind) {
  return normalTexture((ctx) => facadePainters[kind](ctx, seededRandom(kind.length * 977), true));
}

/** Sun-bleached Najaf sand: soft drifts, pebbles and wind ripples (1 tile = 16 m). */
function sandTexture() {
  const random = seededRandom(31);
  return canvasTexture(1024, 1024, (ctx, w, h) => {
    ctx.fillStyle = '#c7ad86'; ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 90; i++) {
      const x = random() * w, y = random() * h, r = 40 + random() * 160, light = random() > .5;
      const g = ctx.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, light ? 'rgba(232,214,180,.35)' : 'rgba(150,120,85,.22)'); g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g; ctx.fillRect(x - r, y - r, r * 2, r * 2);
    }
    ctx.lineWidth = 1.2;
    for (let i = 0; i < 260; i++) {
      const y = random() * h, x = random() * w, len = 40 + random() * 120;
      ctx.strokeStyle = `rgba(240,225,195,${.08 + random() * .12})`;
      ctx.beginPath(); ctx.moveTo(x, y);
      for (let t = 0; t <= len; t += 8) ctx.lineTo(x + t, y + Math.sin(t * .09 + i) * 3);
      ctx.stroke();
    }
    for (let i = 0; i < 60000; i++) {
      ctx.fillStyle = random() > .5 ? `rgba(255,248,230,${random() * .18})` : `rgba(80,60,35,${random() * .16})`;
      ctx.fillRect(random() * w, random() * h, 1 + random() * 1.5, 1 + random() * 1.5);
    }
    for (let i = 0; i < 700; i++) {
      ctx.fillStyle = `rgba(${90 + random() * 60},${80 + random() * 50},${60 + random() * 40},.6)`;
      ctx.beginPath(); ctx.arc(random() * w, random() * h, 1 + random() * 2.5, 0, Math.PI * 2); ctx.fill();
    }
  });
}

/** Worn asphalt: aggregate, patch repairs, cracks and oil stains (1 tile = 9 m). */
function asphaltTexture() {
  const random = seededRandom(47);
  return canvasTexture(1024, 1024, (ctx, w, h) => {
    ctx.fillStyle = '#3c3f41'; ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 14; i++) {
      ctx.fillStyle = random() > .5 ? 'rgba(20,22,24,.25)' : 'rgba(90,92,90,.16)';
      ctx.fillRect(random() * w, random() * h, 80 + random() * 260, 50 + random() * 160);
    }
    for (let i = 0; i < 90000; i++) {
      const v = random();
      ctx.fillStyle = v > .7 ? `rgba(200,198,190,${random() * .35})` : `rgba(10,12,14,${random() * .3})`;
      ctx.fillRect(random() * w, random() * h, 1 + random() * 1.6, 1 + random() * 1.6);
    }
    ctx.strokeStyle = 'rgba(15,16,18,.65)'; ctx.lineWidth = 1.6;
    for (let i = 0; i < 18; i++) {
      let x = random() * w, y = random() * h; ctx.beginPath(); ctx.moveTo(x, y);
      for (let k = 0; k < 8; k++) { x += (random() - .5) * 60; y += (random() - .3) * 40; ctx.lineTo(x, y); }
      ctx.stroke();
    }
    for (let i = 0; i < 10; i++) {
      const x = random() * w, y = random() * h, r = 10 + random() * 30;
      const g = ctx.createRadialGradient(x, y, 0, x, y, r); g.addColorStop(0, 'rgba(8,8,10,.45)'); g.addColorStop(1, 'rgba(8,8,10,0)');
      ctx.fillStyle = g; ctx.fillRect(x - r, y - r, r * 2, r * 2);
    }
  });
}

/** Soft ground darkening where walls meet the ground (v = 0 at the wall). */
function contactTexture() {
  return canvasTexture(16, 128, (ctx, w, h) => {
    const g = ctx.createLinearGradient(0, h, 0, 0);
    g.addColorStop(0, 'rgba(255,255,255,.55)'); g.addColorStop(.35, 'rgba(255,255,255,.22)'); g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.clearRect(0, 0, w, h); ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
  });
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
  const facade = (kind, options = {}) => keep(new THREE.MeshStandardMaterial({
    map: facadeTexture(kind), normalMap: facadeNormals(kind), normalScale: new THREE.Vector2(1.1, 1.1), roughness: .86, ...options,
  }));
  // Red concrete pavers around the College of Medicine (1 tile = 2.4 m).
  const pavers = canvasTexture(512, 512, ctx => {
    const random = seededRandom(9);
    ctx.fillStyle = '#7d4438'; ctx.fillRect(0, 0, 512, 512);
    for (let y = 0; y < 512; y += 32) for (let x = (y / 32 % 2) * 32; x < 512; x += 64) {
      const j = (random() - .5) * 20;
      ctx.fillStyle = `rgb(${172 + j},${96 + j * .6},${80 + j * .5})`; ctx.fillRect(x + 1.5, y + 1.5, 61, 29);
    }
  });
  // Grey concrete sidewalk slabs (1 tile = 2.4 m).
  const slabs = canvasTexture(256, 256, ctx => {
    const random = seededRandom(10);
    ctx.fillStyle = '#9b968c'; ctx.fillRect(0, 0, 256, 256);
    for (let y = 0; y < 256; y += 64) for (let x = 0; x < 256; x += 64) {
      const j = (random() - .5) * 14;
      ctx.fillStyle = `rgb(${200 + j},${195 + j},${184 + j})`; ctx.fillRect(x + 1.5, y + 1.5, 61, 61);
    }
  });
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
  // Matching height field: mortar recessed, brick faces bevelled and slightly uneven.
  const brickBump = canvasTexture(512, 512, ctx => {
    const random = seededRandom(5);
    ctx.fillStyle = 'rgb(55,55,55)'; ctx.fillRect(0, 0, 512, 512);
    const row = 512 / 20, length = 512 / 6;
    for (let r = 0; r < 20; r++) for (let x = -(r % 2) * length / 2; x < 512; x += length) {
      const v = 150 + random() * 40;
      ctx.fillStyle = `rgb(${v - 45},${v - 45},${v - 45})`; ctx.fillRect(x + 1.5, r * row + 1.5, length - 3, row - 2.5);
      ctx.fillStyle = `rgb(${v - 15},${v - 15},${v - 15})`; ctx.fillRect(x + 3, r * row + 3, length - 6, row - 5.5);
      ctx.fillStyle = `rgb(${v},${v},${v})`; ctx.fillRect(x + 5, r * row + 4.5, length - 10, row - 8.5);
      for (let k = 0; k < 6; k++) { ctx.fillStyle = `rgba(0,0,0,${random() * .25})`; ctx.fillRect(x + random() * length, r * row + random() * row, 2 + random() * 4, 2 + random() * 3); }
    }
  });
  const mats = {
    facadeBrick: facade('brick'), facadeStone: facade('stone'), facadeDorm: facade('dorm'),
    facadeHouse: facade('house', { vertexColors: true }), parapet: facade('plainBrick', { side: THREE.DoubleSide }),
    kufaBrick: keep(tiledMaterial(brickTexture, 1.5, {}, brickBump, 1.1)),
    cream: keep(tiledMaterial(noiseTexture('#ddd0b4', 9000, 512, 11), 4)),
    whitePlaster: keep(tiledMaterial(noiseTexture('#ebe8df', 7000, 512, 12), 4)),
    roofDeck: keep(tiledMaterial(noiseTexture('#b5ab97', 14000, 512, 13), 5)),
    // Roof screed tinted per building with the colour measured on satellite imagery.
    roofTint: keep(tiledMaterial(noiseTexture('#f3efe6', 14000, 512, 13), 5, { vertexColors: true })),
    sand: keep(tiledMaterial(sandTexture(), 16)),
    roadAsphalt: keep(tiledMaterial(asphaltTexture(), 9, { roughness: .95 })),
    plinth: keep(tiledMaterial(noiseTexture('#b3a385', 12000, 512, 21, (ctx, w, h) => {
      ctx.strokeStyle = '#8f8064'; ctx.lineWidth = 3;
      for (let x = 0; x <= w; x += w / 4) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke(); }
    }), 2.4)),
    contactShadow: keep(new THREE.MeshBasicMaterial({ map: contactTexture(), color: '#000000', transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 })),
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
    recess: std('#5a4630', { roughness: .95 }),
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
    redPaving: keep(tiledMaterial(pavers, 2.4)),
    sidewalk: keep(tiledMaterial(slabs, 2.4)),
    bumpYellow: std('#e6b92e', { roughness: .7 }),
    facadeHall: facade('hall'),
    hallRoof: std('#e8e9e4', { roughness: .55, metalness: .2, side: THREE.DoubleSide }),
    canopyRoof: std('#e3e7e8', { roughness: .45, metalness: .35 }),
    lampGlobe: std('#fbf8ee', { emissive: '#fff4d6', emissiveIntensity: .35, roughness: .3 }),
  };
  // Facades of individual colleges are built on first use.
  const facades = {};
  mats.facadeOf = kind => facades[kind] ||= facade(kind);
  mats.darkGlass.userData.noShadowReceive = true;
  mats.frame.userData.noShadowReceive = true;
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
