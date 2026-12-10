import { ALGORITHMS, COLORS, DASHES, EXPLANATIONS, LANES, QUADRANTS, edgeKey, offsetPolyline, replay, timeline } from './algorithms.mjs';

// Search lab: the four algorithms run the same problem side by side. The map
// replays each recorded search one expansion at a time; the dashboard compares
// their results. Times come from separate, unrecorded runs on the server, so the
// animation speed never affects them.

const $ = id => document.getElementById(id);
// Lanes sit 3.6 px apart and solution lines are 3.2 px wide, so shared roads show all four side by side.
const SURFACE = '#0f1d23', INK = '#e7efed', MUTED = '#9baeb5', NODE_R = 7, LANE_GAP = 3.6, SOLUTION = 3.2;
const METRICS = [
  { key: 'milliseconds', label: 'Time', unit: 'ms', title: 'Median search time over the timed runs (no recording, no drawing)', format: v => v.toFixed(3) },
  { key: 'visited', label: 'Visited', title: 'Distinct nodes reached (generated) by the search, start included' },
  { key: 'expanded', label: 'Expanded', title: 'Nodes whose roads were expanded (the goal is never expanded)' },
  { key: 'pathLength', label: 'Path length', unit: 'roads', title: 'Roads on the solution path' },
  { key: 'cost', label: 'Total cost', unitFrom: 'unit', title: 'Sum of road lengths on the solution path' },
];

let state = null;

/**
 * Open the lab. `context` gives the world (`nodes`, `edges`, `places`, `id`),
 * its geometry (`positions`, `roads`, `unique`), optional `minimap` backdrop,
 * the trip (`start`, `goal`) and `api(path, query)`.
 */
export function openLab(context) {
  const dialog = $('lab');
  if (!state) wire();
  state = { ...state, ...context, playing: false, t: 0, speed: Number($('lab-speed').value), view: { zoom: 1, panX: 0, panY: 0 }, hover: null };
  state.hidden ||= new Set();
  fillPlaces($('lab-start'), context.start); fillPlaces($('lab-goal'), context.goal);
  dialog.showModal();
  layout();
  load(context.start, context.goal);
}

function fillPlaces(select, value) {
  const places = state.world.places || Object.keys(state.world.nodes);
  const names = places.includes(value) ? places : [value, ...places];
  select.replaceChildren(...names.map(name => new Option(name, name, false, name === value)));
}

async function load(start, goal) {
  state.playing = false; state.result = null; state.t = 0;
  $('lab-status').textContent = 'Running all four searches…';
  renderDashboard();
  try {
    const data = await state.api('search', { env: state.world.id, start, goal });
    if (!$('lab').open) return;
    state.result = data;
    state.runs = Object.fromEntries(data.algorithms.map(a => [a.algorithm, { ...a, steps: timeline(a.events) }]));
    state.maxSteps = Math.max(...data.algorithms.map(a => a.expanded));
    $('lab-status').textContent = `Same problem for all four: ${start} → ${goal}. Times are medians of ${data.rounds} timed runs, measured apart from this animation.`;
    state.playing = true; state.last = 0;
    renderDashboard();
    requestAnimationFrame(tick);
  } catch (error) {
    $('lab-status').textContent = `Could not run the searches: ${error.message}`;
  }
}

function wire() {
  state = {};
  $('lab-play').addEventListener('click', () => togglePlay());
  $('lab-step').addEventListener('click', () => step(1));
  $('lab-back').addEventListener('click', () => step(-1));
  $('lab-restart').addEventListener('click', () => { state.t = 0; state.playing = true; requestAnimationFrame(tick); });
  $('lab-finish').addEventListener('click', () => { state.t = state.maxSteps; state.playing = false; draw(); renderDashboard(); });
  $('lab-speed').addEventListener('input', event => { state.speed = Number(event.target.value); $('lab-speed-value').textContent = `${state.speed} steps/s`; });
  $('lab-run').addEventListener('click', () => load($('lab-start').value, $('lab-goal').value));
  $('lab-close').addEventListener('click', () => $('lab').close());
  buildLegend();
  for (const algorithm of ALGORITHMS) {
    $(`lab-show-${slug(algorithm)}`).addEventListener('change', event => {
      if (event.target.checked) state.hidden.delete(algorithm); else state.hidden.add(algorithm);
      draw(); renderDashboard();
    });
  }
  $('lab').addEventListener('keydown', event => {
    // Form fields keep their own keys; a focused button handles Space itself.
    if (event.target.tagName === 'SELECT' || (event.target.tagName === 'INPUT' && event.target.type !== 'checkbox')) return;
    if (event.code === 'Space' && event.target.tagName !== 'BUTTON') { event.preventDefault(); togglePlay(); }
    if (event.code === 'ArrowRight') { event.preventDefault(); step(1); }
    if (event.code === 'ArrowLeft') { event.preventDefault(); step(-1); }
  });
  const canvas = $('lab-map');
  canvas.addEventListener('pointermove', event => { if (state.drag) pan(event); else hover(event); });
  canvas.addEventListener('pointerleave', () => { state.hover = null; $('lab-tooltip').hidden = true; draw(); });
  canvas.addEventListener('pointerdown', event => { state.drag = { x: event.clientX, y: event.clientY }; canvas.setPointerCapture(event.pointerId); });
  canvas.addEventListener('pointerup', () => { state.drag = null; });
  canvas.addEventListener('dblclick', () => { state.view = { zoom: 1, panX: 0, panY: 0 }; layout(); draw(); });
  canvas.addEventListener('wheel', event => {
    event.preventDefault();
    const rect = canvas.getBoundingClientRect(), mx = event.clientX - rect.left, my = event.clientY - rect.top;
    const factor = Math.exp(-event.deltaY * .0015), v = state.view, zoom = Math.min(8, Math.max(1, v.zoom * factor));
    v.panX = mx - (mx - v.panX) * zoom / v.zoom; v.panY = my - (my - v.panY) * zoom / v.zoom; v.zoom = zoom;
    if (zoom === 1) { v.panX = 0; v.panY = 0; }
    draw();
  }, { passive: false });
  window.addEventListener('resize', () => { if ($('lab').open) { layout(); draw(); } });
}

const slug = algorithm => algorithm === 'A*' ? 'astar' : algorithm.toLowerCase();

/** Legend rows drawn from the same colours, quarters, lanes and dashes as the map. */
function buildLegend() {
  $('lab-algorithms').replaceChildren(...ALGORITHMS.map(algorithm => {
    const color = COLORS[algorithm], q = QUADRANTS[algorithm];
    const a0 = -Math.PI / 2 + q * Math.PI / 2, a1 = a0 + Math.PI / 2, r = 6.5, cx = 12, cy = 12;
    const wedge = `M${cx} ${cy}L${cx + Math.cos(a0) * r} ${cy + Math.sin(a0) * r}A${r} ${r} 0 0 1 ${cx + Math.cos(a1) * r} ${cy + Math.sin(a1) * r}Z`;
    const li = document.createElement('li');
    li.innerHTML = `<label><input type="checkbox" id="lab-show-${slug(algorithm)}" checked>
      <svg viewBox="0 0 96 24" width="96" height="24" aria-hidden="true">
        <path d="${wedge}" fill="${color}"/><circle cx="${cx}" cy="${cy}" r="8" fill="none" stroke="#c9d6d3" stroke-width="1.4"/>
        <line x1="28" y1="7" x2="92" y2="7" stroke="${color}" stroke-width="1.8" stroke-dasharray="${DASHES[algorithm].join(' ')}"/>
        <line x1="28" y1="17" x2="92" y2="17" stroke="${SURFACE}" stroke-width="${SOLUTION + 2.2}" stroke-linecap="round"/>
        <line x1="28" y1="17" x2="92" y2="17" stroke="${color}" stroke-width="${SOLUTION}" stroke-linecap="round"/>
      </svg><span><b></b><small></small></span></label>`;
    li.querySelector('b').textContent = algorithm;
    li.querySelector('small').textContent = `${EXPLANATIONS[algorithm]} · ${['top-right', 'bottom-right', 'bottom-left', 'top-left'][q]} quarter, lane ${ALGORITHMS.indexOf(algorithm) + 1}`;
    return li;
  }));
}

function togglePlay() {
  if (!state.result) return;
  if (state.t >= state.maxSteps) state.t = 0;
  state.playing = !state.playing; state.last = 0;
  if (state.playing) requestAnimationFrame(tick);
  renderControls();
}

/** One expansion forward or back (pauses the animation). */
function step(direction) {
  if (!state.result) return;
  state.playing = false;
  const whole = Math.floor(state.t + 1e-9);
  const next = direction > 0 ? whole + 1 : state.t - whole > 1e-9 ? whole : whole - 1;
  state.t = Math.max(0, Math.min(state.maxSteps, next));
  draw(); renderDashboard();
}

function tick(now) {
  if (!$('lab').open || !state.playing) { renderControls(); return; }
  const dt = state.last ? Math.min(.1, (now - state.last) / 1000) : 0;
  state.last = now;
  state.t = Math.min(state.maxSteps, state.t + dt * state.speed);
  if (state.t >= state.maxSteps) state.playing = false;
  draw();
  if (!state.dashboardAt || now - state.dashboardAt > 90 || !state.playing) { renderDashboard(); state.dashboardAt = now; }
  requestAnimationFrame(tick);
}

// ------------------------------------------------------------------ map
function layout() {
  const canvas = $('lab-map'), dpr = Math.min(2, window.devicePixelRatio || 1);
  const rect = canvas.getBoundingClientRect();
  canvas.width = Math.round(rect.width * dpr); canvas.height = Math.round(rect.height * dpr);
  state.dpr = dpr; state.width = rect.width; state.height = rect.height;
  // Turn the graph so its long axis runs across the screen, then fit it.
  const points = Object.values(state.geometry.positions);
  const mx = points.reduce((s, p) => s + p.x, 0) / points.length, mz = points.reduce((s, p) => s + p.z, 0) / points.length;
  let sxx = 0, szz = 0, sxz = 0;
  for (const p of points) { sxx += (p.x - mx) ** 2; szz += (p.z - mz) ** 2; sxz += (p.x - mx) * (p.z - mz); }
  const angle = .5 * Math.atan2(2 * sxz, sxx - szz), c = Math.cos(-angle), s = Math.sin(-angle);
  const rotate = p => ({ x: (p.x - mx) * c - (p.z - mz) * s, y: (p.x - mx) * s + (p.z - mz) * c });
  const turned = points.map(rotate), pad = 46;
  const minX = Math.min(...turned.map(p => p.x)), maxX = Math.max(...turned.map(p => p.x));
  const minY = Math.min(...turned.map(p => p.y)), maxY = Math.max(...turned.map(p => p.y));
  const scale = Math.min((rect.width - pad * 2) / (maxX - minX || 1), (rect.height - pad * 2) / (maxY - minY || 1));
  const ox = rect.width / 2 - (minX + maxX) / 2 * scale, oy = rect.height / 2 - (minY + maxY) / 2 * scale;
  state.project = p => { const q = rotate(p); return { x: ox + q.x * scale, y: oy + q.y * scale }; };
}

function screen(p) {
  const q = state.project(p), v = state.view;
  return { x: v.panX + q.x * v.zoom, y: v.panY + q.y * v.zoom };
}

/** Screen polyline of the road a→b, offset into this algorithm's lane. */
function lane(a, b, algorithm) {
  const road = state.geometry.roads.get(`${a}\u0000${b}`);
  const forward = road && road.a < road.b, canonical = forward ? road : state.geometry.roads.get(`${b}\u0000${a}`);
  const points = (canonical?.points || [state.geometry.positions[a < b ? a : b], state.geometry.positions[a < b ? b : a]]).map(screen);
  const shifted = offsetPolyline(points, LANES[algorithm] * LANE_GAP * Math.min(2, state.view.zoom));
  return a < b ? shifted : shifted.reverse();
}

function strokePath(ctx, points, fraction = 1) {
  if (points.length < 2) return;
  let total = 0;
  for (let i = 1; i < points.length; i++) total += Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y);
  let left = total * fraction;
  ctx.beginPath(); ctx.moveTo(points[0].x, points[0].y);
  for (let i = 1; i < points.length && left > 0; i++) {
    const a = points[i - 1], b = points[i], length = Math.hypot(b.x - a.x, b.y - a.y);
    const t = Math.min(1, left / (length || 1));
    ctx.lineTo(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t); left -= length;
  }
  ctx.stroke();
}

function visible() { return ALGORITHMS.filter(a => state.runs?.[a] && !state.hidden.has(a)); }

function snapshot(algorithm) {
  const run = state.runs[algorithm], count = Math.min(run.steps.length, Math.floor(state.t));
  const s = replay(run.steps, count, state.result.start);
  const growing = count < run.steps.length ? run.steps[count] : null;
  return { ...s, growing, fraction: state.t - Math.floor(state.t), run, count };
}

function draw() {
  const canvas = $('lab-map'), ctx = canvas.getContext('2d');
  ctx.setTransform(state.dpr, 0, 0, state.dpr, 0, 0);
  ctx.fillStyle = SURFACE; ctx.fillRect(0, 0, state.width, state.height);
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  // Backdrop: buildings and fence, very quiet.
  const poly = (pts, fill, stroke) => {
    ctx.beginPath(); pts.forEach((p, i) => { const q = screen(p); i ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y); }); ctx.closePath();
    if (fill) { ctx.fillStyle = fill; ctx.fill(); } if (stroke) { ctx.strokeStyle = stroke; ctx.stroke(); }
  };
  for (const b of state.minimap?.buildings || []) poly(b.pts, '#172a31');
  if (state.minimap?.fence) { ctx.setLineDash([4, 5]); ctx.lineWidth = 1; poly(state.minimap.fence, null, '#2f4851'); ctx.setLineDash([]); }
  // Every road, as the neutral base the lanes run along.
  ctx.strokeStyle = '#263a41'; ctx.lineWidth = 11 * Math.min(2, state.view.zoom);
  for (const road of state.geometry.unique) strokePath(ctx, road.points.map(screen));
  if (!state.result) { drawNodes(ctx, {}); return; }
  const snaps = Object.fromEntries(visible().map(a => [a, snapshot(a)]));
  // Explored roads: thin, in the algorithm's colour, lane and dash pattern.
  for (const algorithm of visible()) {
    const snap = snaps[algorithm];
    ctx.strokeStyle = COLORS[algorithm]; ctx.lineWidth = 1.6; ctx.setLineDash(DASHES[algorithm]); ctx.globalAlpha = .9;
    for (const key of snap.edges) { const [a, b] = key.split('\u0000'); strokePath(ctx, lane(a, b, algorithm)); }
    // The expansion in progress: its successors' roads grow out of the node.
    if (snap.growing && state.playing) for (const child of snap.growing.reached) strokePath(ctx, lane(snap.growing.node, child, algorithm), Math.min(1, snap.fraction * 1.25));
    ctx.setLineDash([]); ctx.globalAlpha = 1;
  }
  // Solution paths: thick and solid once that search has finished. All casings go
  // down first, then every colour, so no algorithm's line covers another's lane.
  const solved = visible().filter(a => snaps[a].done && snaps[a].run.found);
  for (const [width, colorOf] of [[SOLUTION + 2.2, () => SURFACE], [SOLUTION, a => COLORS[a]]]) {
    ctx.lineWidth = width;
    for (const algorithm of solved) {
      const path = snaps[algorithm].run.path;
      ctx.strokeStyle = colorOf(algorithm);
      for (let i = 1; i < path.length; i++) strokePath(ctx, lane(path[i - 1], path[i], algorithm));
    }
  }
  drawNodes(ctx, snaps);
}

function drawNodes(ctx, snaps) {
  const pulse = .5 + .5 * Math.sin(performance.now() / 160);
  const start = state.result?.start || state.start, goal = state.result?.goal || state.goal;
  for (const [name, p] of Object.entries(state.geometry.positions)) {
    const { x, y } = screen(p);
    if (x < -20 || y < -20 || x > state.width + 20 || y > state.height + 20) continue;
    // Each algorithm owns a quarter: a ring arc when reached, a filled wedge when expanded.
    for (const [algorithm, snap] of Object.entries(snaps)) {
      const q = QUADRANTS[algorithm], a0 = -Math.PI / 2 + q * Math.PI / 2, a1 = a0 + Math.PI / 2;
      if (snap.reached.has(name)) {
        ctx.strokeStyle = COLORS[algorithm]; ctx.lineWidth = 3;
        ctx.beginPath(); ctx.arc(x, y, NODE_R + 3.4, a0 + .08, a1 - .08); ctx.stroke();
      }
      if (snap.expanded.has(name)) {
        ctx.fillStyle = COLORS[algorithm];
        ctx.beginPath(); ctx.moveTo(x, y); ctx.arc(x, y, NODE_R - 1.4, a0, a1); ctx.closePath(); ctx.fill();
      }
      // The node being expanded now (or, when paused, the last one expanded).
      const current = state.playing && snap.growing ? snap.growing.node : snap.done ? null : snap.current;
      if (current === name) {
        const glow = state.playing ? pulse : 1;
        ctx.strokeStyle = COLORS[algorithm]; ctx.globalAlpha = .45 + .55 * glow; ctx.lineWidth = 2.5;
        ctx.beginPath(); ctx.arc(x, y, NODE_R + 7 + glow * 2, a0 + .05, a1 - .05); ctx.stroke(); ctx.globalAlpha = 1;
      }
    }
    // Every node keeps a visible outline above the colour.
    ctx.strokeStyle = name === goal || name === start ? '#ffffff' : '#c9d6d3'; ctx.lineWidth = name === goal || name === start ? 2.2 : 1.4;
    ctx.beginPath(); ctx.arc(x, y, NODE_R, 0, Math.PI * 2); ctx.stroke();
    if (!Object.values(snaps).some(s => s.expanded.has(name))) { ctx.fillStyle = '#0f1d23aa'; ctx.beginPath(); ctx.arc(x, y, NODE_R - 1.6, 0, Math.PI * 2); ctx.fill(); }
    if (name === goal) { ctx.beginPath(); ctx.arc(x, y, NODE_R + 9, 0, Math.PI * 2); ctx.setLineDash([3, 3]); ctx.lineWidth = 1.2; ctx.stroke(); ctx.setLineDash([]); }
    if (name === start || name === goal || name === state.hover) label(ctx, x, y, name === start ? `START · ${name}` : name === goal ? `GOAL · ${name}` : name);
  }
}

function label(ctx, x, y, text) {
  ctx.font = '600 12px Inter, Arial, sans-serif';
  const w = ctx.measureText(text).width + 14, lx = Math.min(state.width - w - 6, Math.max(6, x - w / 2)), ly = y - NODE_R - 30;
  ctx.fillStyle = '#0b161ce6'; ctx.strokeStyle = '#4c686b'; ctx.lineWidth = 1;
  ctx.beginPath(); ctx.roundRect(lx, ly, w, 20, 6); ctx.fill(); ctx.stroke();
  ctx.fillStyle = INK; ctx.textBaseline = 'middle'; ctx.fillText(text, lx + 7, ly + 10.5);
}

function hover(event) {
  const rect = $('lab-map').getBoundingClientRect(), mx = event.clientX - rect.left, my = event.clientY - rect.top;
  let best = null, bestD = 14;
  for (const [name, p] of Object.entries(state.geometry.positions)) {
    const q = screen(p), d = Math.hypot(q.x - mx, q.y - my);
    if (d < bestD) { best = name; bestD = d; }
  }
  if (best !== state.hover) { state.hover = best; draw(); }
  const tip = $('lab-tooltip');
  if (!best || !state.result) { tip.hidden = true; return; }
  const lines = visible().map(algorithm => {
    const snap = snapshot(algorithm), order = snap.expanded.get(best);
    const status = order ? `expanded, step ${order}` : snap.reached.has(best) ? 'reached, waiting in the frontier' : 'not reached yet';
    return `<li><i style="background:${COLORS[algorithm]}"></i><b>${algorithm}</b> ${status}</li>`;
  });
  tip.innerHTML = `<strong></strong><ul>${lines.join('')}</ul>`;
  tip.querySelector('strong').textContent = best;
  tip.hidden = false;
  tip.style.left = `${Math.min(rect.width - 260, mx + 16)}px`; tip.style.top = `${Math.max(8, my - 20)}px`;
}

function pan(event) {
  state.view.panX += event.clientX - state.drag.x; state.view.panY += event.clientY - state.drag.y;
  state.drag = { x: event.clientX, y: event.clientY };
  draw();
}

// ------------------------------------------------------------ dashboard
function renderControls() {
  $('lab-play').textContent = state.playing ? 'Pause' : state.t >= state.maxSteps && state.result ? 'Replay' : 'Play';
  $('lab-play').setAttribute('aria-pressed', String(Boolean(state.playing)));
  $('lab-step-count').textContent = state.result ? `Step ${Math.min(state.maxSteps, Math.floor(state.t))} of ${state.maxSteps}` : '';
}

function renderDashboard() {
  renderControls();
  const body = $('lab-results');
  if (!state.result) { body.replaceChildren(); return; }
  const rows = state.result.algorithms, unit = state.result.unit;
  const found = rows.filter(r => r.found), bestCost = Math.min(...found.map(r => r.cost));
  const best = Object.fromEntries(METRICS.map(m => [m.key, Math.min(...rows.filter(r => r[m.key] != null).map(r => r[m.key]))]));
  const max = Object.fromEntries(METRICS.map(m => [m.key, Math.max(...rows.filter(r => r[m.key] != null).map(r => r[m.key]))]));
  body.replaceChildren(...rows.map(row => {
    const tr = document.createElement('tr');
    tr.classList.toggle('muted', state.hidden.has(row.algorithm));
    tr.style.setProperty('--algorithm-color', COLORS[row.algorithm]);
    const name = tr.insertCell(); name.className = 'lab-name';
    name.innerHTML = '<i></i><b></b><small></small>';
    name.querySelector('b').textContent = row.algorithm; name.querySelector('small').textContent = EXPLANATIONS[row.algorithm];
    // Live progress of the animation for this algorithm.
    const snap = snapshot(row.algorithm), progress = tr.insertCell(); progress.className = 'lab-progress';
    const share = row.expanded ? snap.count / row.expanded : 1;
    progress.innerHTML = '<span class="bar"><span></span></span><span class="live"></span>';
    progress.querySelector('.bar span').style.width = `${share * 100}%`;
    progress.querySelector('.live').textContent = snap.done
      ? (row.found ? `Goal reached after ${row.expanded} expansions` : 'No route')
      : `Expanding ${snap.growing?.node || ''} · ${snap.count}/${row.expanded}`;
    for (const metric of METRICS) {
      const value = row[metric.key], cell = tr.insertCell(); cell.className = 'lab-metric';
      cell.title = metric.title;
      if (value == null) { cell.textContent = '—'; continue; }
      const isBest = value === best[metric.key];
      cell.innerHTML = '<span class="value"></span><span class="bar"><span></span></span>';
      cell.querySelector('.value').textContent = (metric.format ? metric.format(value) : value) + (isBest ? ' ✓' : '');
      cell.querySelector('.bar span').style.width = `${Math.max(3, value / (max[metric.key] || 1) * 100)}%`;
      cell.classList.toggle('best', isBest);
    }
    const verdict = tr.insertCell(); verdict.className = 'lab-verdict';
    verdict.textContent = !row.found ? 'No route' : row.cost === bestCost ? 'Optimal' : `+${row.cost - bestCost} ${unit}`;
    verdict.classList.toggle('optimal', row.found && row.cost === bestCost);
    return tr;
  }));
  $('lab-cost-unit').textContent = unit;
}
