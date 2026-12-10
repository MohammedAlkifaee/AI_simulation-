import { DrivingModel, distance, heading } from './physics.mjs';
import { Walker, boxCorners, canEnter, carFootprint, driverDoor, passengerDoor } from './walker.mjs';
import { TEAM, followLeader } from './team.mjs';
import { ALGORITHMS, COLORS, EXPLANATIONS, LANES, offsetPolyline } from './algorithms.mjs';
import { openLab } from './search-lab.mjs';

const $ = id => document.getElementById(id);
// Each algorithm's colour is shared with the search lab (algorithms.mjs).
const colors = COLORS, explanations = EXPLANATIONS;
const params = new URLSearchParams(location.search);
const keys = new Set();
const touch = {};
let view, world, car, goal, start, selected = colors[params.get('algo')] ? params.get('algo') : 'A*';
let results = [], options = [], previewRoad = null, guidance = true;
// The plan: every algorithm's route and search from the start of the trip. It is
// drawn on the road and kept as you drive; the dashboard still advises at every junction.
let plan = [], planFrom = null, replan = true;
// The gate to enter the university by: 'any' lets the algorithms choose.
let entry = ['Main Gate', 'West Gate', 'East Gate'].includes(params.get('gate')) ? params.get('gate') : 'any';
let requestVersion = 0, worldVersion = 0, paused = false, ready = false;
let lastFrame = 0, hudElapsed = 0, noticeTimeout, wasPaused = false, routePending = false;
// The group of two: `walker` is the student you play, `friend` the one who follows.
let walker = null, friend = null, team = [], active = 0, onFoot = false, loadCampusData = null;

async function api(path, query) {
  const response = await fetch(`api/${path}?${new URLSearchParams(query)}`, { signal: AbortSignal.timeout(10000) });
  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    throw new Error(body.error || `Local server returned ${response.status}`);
  }
  return response.json();
}

async function loadWorld(id, initial, destination) {
  const version = ++worldVersion;
  ++requestVersion;
  ready = false;
  keys.clear();
  $('loading').hidden = false;
  $('loading-title').textContent = 'Preparing your drive';
  $('loading-message').textContent = 'Building the roads and comparing the algorithms.';
  $('reload').hidden = true;
  try {
    const data = await api('world', { env: id });
    if (version !== worldVersion) return;
    const campus = await loadCampusData();
    if (version !== worldVersion) return;
    world = data;
    start = data.nodes[initial] ? initial : data.start;
    goal = data.nodes[destination] ? destination : data.goal;
    results = []; options = []; previewRoad = null;
    car = new DrivingModel(world, start);
    view.build(world, goal, campus);
    // Drive anywhere: off the roads too. Buildings, walls and the campus fence stay
    // solid, so off-road you still enter the university through a gate.
    car.free = true;
    car.collide = p => view.collision.resolve(p, 1.8);
    team = TEAM.map(() => new Walker(view.collision));
    walker = team[active]; friend = team[1 - active];
    onFoot = false;
    setCameraView('drive');
    $('current-city').textContent = start;
    $('live-goal').replaceChildren(...placeOptions(world, goal));
    $('live-goal').value = goal;
    $('entry-gate').value = entry;
    $('cost-unit').textContent = world.unit;
    replan = true;
    await recalculate();
    if (version !== worldVersion) return;
    const next = results.find(r => r.algorithm === selected)?.next;
    if (next) car.yaw = car.headingTo(next);
    keepRight(next);
    view.alignFollow(car.yaw);
    ready = true;
    $('loading').hidden = true;
    setPaused(false);
    // Starting at the Main Gate opens on the whole gate seen from Kufa Street.
    if (start === world.start && params.get('intro') !== '0' && !params.get('view') && params.get('walk') !== '1') showGate();
    else welcome();
  } catch (error) {
    showFatal(error);
  }
}

async function recalculate({ preservePreview = false } = {}) {
  const version = ++requestVersion;
  const source = car.current;
  routePending = true;
  results = [];
  if (!preservePreview) previewRoad = null;
  options = Object.entries(world.edges[source]).map(([city, road_cost]) => ({ city, road_cost, recommended_by: [], results: [] }));
  if (replan) { plan = []; view.setRoutes([], selected); view.setSearch([], goal); }
  $('results').replaceChildren();
  $('current-city').textContent = source;
  $('search-status').textContent = 'CALCULATING';
  $('route-path').textContent = 'Comparing routes from this intersection…';
  $('retry').hidden = true;
  renderExits();
  renderContext();
  try {
    // While outside the university, a chosen gate becomes a waypoint for every algorithm.
    const via = entry !== 'any' && isOutside(source) ? entry : null;
    const data = await api('compare', { env: world.id, start: source, goal, ...(via ? { via } : {}) });
    if (version !== requestVersion) return;
    results = data.results;
    options = data.options;
    routePending = false;
    if (replan) {
      // The plan from the start: routes on the road and, on every node, what each search explored.
      plan = results; planFrom = source; replan = false;
      view.setSearch(guidance ? plan : [], goal);
    }
    $('search-status').textContent = source === goal ? 'ARRIVED' : 'LIVE / 4 ALGORITHMS';
    renderResults();
  } catch (error) {
    if (version !== requestVersion) return;
    $('search-status').textContent = 'OFFLINE';
    $('route-path').textContent = 'Could not calculate routes. Keep the Python server running, then retry.';
    $('retry').hidden = false;
    notice('Route comparison unavailable. Press Retry on the dashboard.', 6000);
  } finally {
    if (version === requestVersion) { routePending = false; renderExits(); }
  }
}

/** Choose the gate to enter by ('any', 'Main Gate', 'West Gate', 'East Gate') and replan from here. */
function setEntry(value, now = true) {
  entry = value;
  $('entry-gate').value = entry; $('settings-entry').value = entry;
  if (!now || !ready) return;
  replan = true;
  recalculate({ preservePreview: false });
  notice(entry === 'any'
    ? 'Any gate: each algorithm chooses where to enter the university.'
    : isOutside(car.current)
      ? `Entering by the ${entry}: every algorithm plans to the ${entry} on the streets outside, then through the campus.`
      : `You are already inside the university; the ${entry} choice applies to trips that start outside.`, 5000);
}

/** The closest graph node to a point, and its distance. */
function nearestNode(p) {
  let best = null;
  for (const [name, q] of Object.entries(car.positions)) { const d = distance(p, q); if (!best || d < best.d) best = { name, d }; }
  return best;
}

/** Routes drawn on the road: the plan from the start, or a road preview you picked. */
function drawnRoutes() {
  return (previewRoad ? displayedResults() : plan).filter(r => r.found);
}

function displayedResults() {
  return previewRoad ? options.find(option => option.city === previewRoad)?.results || [] : results;
}

function activeResult() {
  return displayedResults().find(result => result.algorithm === selected);
}

function renderContext() {
  $('comparison-heading').textContent = previewRoad ? `Preview via ${previewRoad}` : 'Recommended next stops';
  $('next-stop-heading').textContent = previewRoad ? 'First road' : 'Next stop';
  $('clear-preview').hidden = !previewRoad;
}

function renderExits() {
  $('exits-heading').textContent = `Roads from ${car.current}`;
  $('exit-count').textContent = `${options.length} exits`;
  $('exits').replaceChildren(...options.map(option => {
    const button = document.createElement('button');
    button.className = 'exit-option';
    button.dataset.city = option.city;
    button.classList.toggle('previewed', option.city === previewRoad);
    button.setAttribute('aria-label', `Preview road to ${option.city}`);
    button.setAttribute('aria-pressed', String(option.city === previewRoad));
    const road = document.createElement('span'); road.className = 'exit-road';
    const direction = document.createElement('span'); direction.className = 'turn-cue'; direction.dataset.city = option.city;
    const city = document.createElement('strong'); city.textContent = option.city;
    const cost = document.createElement('span'); cost.className = 'exit-cost'; cost.textContent = `${option.road_cost} ${world.unit}`;
    road.append(direction, city, cost);
    const tags = document.createElement('span'); tags.className = 'exit-recommendations';
    const previous = car.history.at(-2);
    if (option.recommended_by.length) {
      for (const algorithm of option.recommended_by) {
        const badge = document.createElement('span'); badge.textContent = algorithm;
        badge.dataset.algorithm = algorithm; badge.style.setProperty('--algorithm-color', colors[algorithm]); badge.title = `${algorithm} recommends this road`;
        tags.append(badge);
      }
    } else tags.textContent = routePending ? 'Comparing…' : option.city === previous ? 'Return road · open' : 'Open road';
    button.title = `${option.city}: ${option.road_cost} ${world.unit}. Preview only; steer to take this road.`;
    button.append(road, tags);
    button.addEventListener('click', () => {
      previewRoad = previewRoad === option.city ? null : option.city;
      renderExits(); renderContext();
      if (results.length) renderResults();
      updateHUD();
    });
    return button;
  }));
}

function renderResults() {
  renderContext();
  renderExits();
  const tbody = $('results');
  tbody.replaceChildren();
  displayedResults().forEach(result => {
    const row = document.createElement('tr');
    row.classList.toggle('active', result.algorithm === selected);
    const cell = row.insertCell();
    const button = document.createElement('button');
    button.textContent = result.algorithm;
    button.style.setProperty('--algorithm-color', colors[result.algorithm]);
    button.setAttribute('aria-label', `Show ${result.algorithm} route`);
    button.setAttribute('aria-pressed', String(result.algorithm === selected));
    button.addEventListener('click', () => { selected = result.algorithm; renderResults(); button.blur(); });
    cell.append(button);
    const next = row.insertCell(); next.className = 'next-stop';
    if (result.next) {
      const cue = document.createElement('span'); cue.className = 'turn-cue'; cue.dataset.city = result.next;
      next.append(cue, document.createTextNode(result.next));
    } else next.textContent = result.found ? 'Arrived' : 'No route';
    next.title = result.next || next.textContent;
    const cost = row.insertCell(); cost.className = 'cost'; cost.textContent = result.cost ?? '—';
    row.insertCell().textContent = result.hops;
    row.insertCell().textContent = result.expanded;
    row.insertCell().textContent = result.milliseconds.toFixed(2);
    tbody.append(row);
  });
  const active = activeResult();
  renderRouteKey();
  $('route-algorithm').textContent = `${selected} ROUTE`;
  $('route-path').textContent = active?.found ? active.path.join(' › ')
    : routePending ? 'Comparing routes from this city…'
    : active ? 'No route found to this destination.' : 'Routes unavailable. Use Retry to reconnect.';
  $('comparison-note').textContent = previewRoad
    ? `Includes the road to ${previewRoad}; replans there. Returns are allowed.`
    : 'Badges recommend a road. Every exit is yours to choose.';
  $('comparison-heading').title = explanations[selected];
  // Every algorithm's route on the road at once, each in its colour and lane.
  view.setRoutes(guidance ? drawnRoutes() : [], selected);
  updateHUD();
}

/** The minimap key: every algorithm's colour, the selected one in bold. */
function renderRouteKey() {
  $('route-key').replaceChildren(...ALGORITHMS.map(algorithm => {
    const chip = document.createElement('span');
    chip.style.setProperty('--algorithm-color', colors[algorithm]);
    chip.classList.toggle('chosen', algorithm === selected);
    chip.append(document.createElement('i'), algorithm);
    return chip;
  }));
}

function exitHeading(city) {
  const origin = car.positions[car.current], road = car.road(car.current, city);
  return heading(origin, road ? road.at(Math.min(road.length, car.junctionRadius + 14)) : car.positions[city]);
}

function turnTo(city) {
  const angle = Math.atan2(Math.sin(exitHeading(city) - car.yaw), Math.cos(exitHeading(city) - car.yaw));
  return Math.abs(angle) > 2.3 ? ['↶', 'Turn back'] : angle > .3 ? ['↰', 'Left'] : angle < -.3 ? ['↱', 'Right'] : ['↑', 'Ahead'];
}

function updateHUD() {
  if (!car) return;
  const active = activeResult();
  $('speed').textContent = Math.round(Math.abs(onFoot ? walker.speed : car.speed) * 3.6);
  $('gear').textContent = onFoot ? 'P' : car.speed < -.15 ? 'R' : car.speed > .15 ? 'D' : 'N';
  $('trip').textContent = `${car.cost} ${world.unit}`;
  $('speed-bar').style.width = `${Math.min(100, Math.abs(onFoot ? walker.speed : car.speed) / 40 * 100)}%`;
  $('wheel').style.transform = `rotate(${-car.steer * 65}deg)`;
  $('route-counter').textContent = `${car.history.length - 1} roads driven`;
  $('third-speed').textContent = `${Math.round(Math.abs(onFoot ? walker.speed : car.speed) * 3.6)}`;
  const boosting = !onFoot && (keys.has('ShiftLeft') || keys.has('ShiftRight')) && car.speed > car.maxSpeed * .95;
  $('third-mode').textContent = onFoot ? (walker.speed > 3 ? 'RUNNING' : walker.moving ? 'WALKING' : 'ON FOOT') : boosting ? 'BOOST' : `GEAR ${$('gear').textContent}`;
  if (onFoot) {
    const d = distance(walker, car);
    const toCar = Math.atan2(Math.sin(heading(walker, car) - view.follow.yaw), Math.cos(heading(walker, car) - view.follow.yaw));
    const near = canEnter(walker, car);
    $('navigation-label').textContent = near ? 'AT THE CAR · PRESS F TO DRIVE' : 'ON FOOT · YOUR CAR';
    $('next-city').textContent = near ? 'Get in' : `${Math.round(d)} m away`;
    $('turn-symbol').textContent = near ? '◉' : arrowFor(toCar);
    $('road-status').textContent = `${placeName(walker)} · route resumes from ${car.current}`;
    $('vehicle').textContent = 'Enter car';
    $('vehicle').classList.toggle('ready', near);
    drawMap(guidance ? active?.path || [] : []);
    return;
  }
  $('vehicle').textContent = 'Exit car';
  $('vehicle').classList.remove('ready');
  const atJunction = distance(car, car.positions[car.current]) < car.junctionRadius;
  const destinationReached = car.current === goal && atJunction;
  const next = car.segment || active?.next;
  const nearest = car.offRoad ? nearestNode(car) : null;
  $('navigation-label').textContent = destinationReached ? 'DESTINATION REACHED / KEEP EXPLORING' : car.offRoad ? 'OFF ROAD / DRIVE ANYWHERE'
    : car.segment ? 'YOUR CHOSEN ROAD' : 'CHOOSE ANY ROAD';
  $('next-city').textContent = car.offRoad ? `Near ${nearest.name}` : car.segment ? `To ${car.segment}` : car.current;
  const road = car.segment && car.road(car.current, car.segment);
  const progress = road ? Math.round(Math.max(0, Math.min(1, road.progress(car))) * 100) : 0;
  $('road-status').textContent = car.blocked ? (car.free ? 'Bumped into something · steer away' : 'Road edge · slow down and steer back')
    : car.offRoad ? `${Math.round(nearest.d)} m from the nearest junction · last junction ${car.current} · reach any junction to replan`
    : car.segment
    ? `${car.current} · ${world.edges[car.current][car.segment]} ${world.unit} road · ${progress}%`
    : destinationReached ? 'Change the dashboard destination or take another road.'
    : routePending ? 'Calculating all four routes…' : `${options.length} open roads · ${selected}: ${active?.next || 'destination reached'}`;
  if (destinationReached) $('turn-symbol').textContent = '◆';
  else if (next) {
    const angle = Math.atan2(Math.sin(car.headingTo(next) - car.yaw), Math.cos(car.headingTo(next) - car.yaw));
    $('turn-symbol').textContent = Math.abs(angle) > 2.3 ? '↶' : angle > .3 ? '↰' : angle < -.3 ? '↱' : '↑';
  } else $('turn-symbol').textContent = '○';
  for (const cue of document.querySelectorAll('.turn-cue')) {
    const [symbol, name] = turnTo(cue.dataset.city);
    cue.textContent = symbol; cue.title = name;
  }
  for (const button of document.querySelectorAll('.exit-option')) {
    button.classList.toggle('driving', button.dataset.city === car.segment);
  }
  drawMap(guidance ? active?.path || [] : []);
}

function arrowFor(angle) {
  return Math.abs(angle) > 2.6 ? '↓' : angle > 1.9 ? '↙' : angle > 1.1 ? '←' : angle > .4 ? '↖' : angle < -1.9 ? '↘' : angle < -1.1 ? '→' : angle < -.4 ? '↗' : '↑';
}

/** The nearest named building (campus) or junction (graph maps) to a point. */
function placeName(p) {
  const named = view.minimap?.buildings.filter(b => b.name) || [];
  let best = null, bestDistance = Infinity;
  for (const ring of view.minimap?.rings || []) {
    const d = distance(p, ring.center) - 62;
    if (d < bestDistance) { bestDistance = d; best = ring.name; }
  }
  for (const b of named) {
    const d = distance(p, b.pts[0]);
    if (d < bestDistance) { bestDistance = d; best = b.name; }
  }
  if (best && bestDistance < 140) return `Near ${best}`;
  const stop = car.current;
  return `Near ${stop}`;
}

function drawMap(path) {
  drawCampusMap(path);
}

/** A north-up map centred on the player: real campus roads, buildings, fence and route. */
function drawCampusMap(path) {
  const canvas = $('minimap'), ctx = canvas.getContext('2d'), w = canvas.width, h = canvas.height;
  const subject = onFoot ? walker : car, scale = onFoot ? 1.6 : Math.max(.55, 1.1 - Math.abs(car.speed) / 40);
  const pos = p => [w / 2 + (p.x - subject.x) * scale, h / 2 + (p.z - subject.z) * scale];
  const map = view.minimap;
  ctx.fillStyle = '#d9cba6'; ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = '#0b161ccc'; ctx.fillRect(0, 0, w, h);
  const polygon = (pts, fill, stroke) => {
    ctx.beginPath(); pts.forEach((p, i) => ctx[i ? 'lineTo' : 'moveTo'](...pos(p))); ctx.closePath();
    if (fill) { ctx.fillStyle = fill; ctx.fill(); } if (stroke) { ctx.strokeStyle = stroke; ctx.stroke(); }
  };
  const inView = pts => pts.some(p => Math.abs(p.x - subject.x) * scale < w && Math.abs(p.z - subject.z) * scale < h);
  for (const area of map.areas) if (area.kind === 'garden' && inView(area.pts)) polygon(area.pts, '#3e5a3a');
  const roadPath = road => { ctx.beginPath(); road.points.forEach((p, i) => ctx[i ? 'lineTo' : 'moveTo'](...pos(p))); };
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  for (const road of car.geometry.unique) { ctx.lineWidth = Math.max(3, road.halfWidth * 2 * scale); ctx.strokeStyle = '#5b6f74'; roadPath(road); ctx.stroke(); }
  // All four routes, each in its colour and lane (as on the road); the selected one on top.
  const routes = guidance ? drawnRoutes() : [];
  for (const result of [...routes.filter(r => r.algorithm !== selected), ...routes.filter(r => r.algorithm === selected)]) {
    const chosen = result.algorithm === selected;
    ctx.strokeStyle = colors[result.algorithm]; ctx.lineWidth = chosen ? 3.6 : 2.4;
    for (let i = 0; i < result.path.length - 1; i++) {
      const forward = car.road(result.path[i], result.path[i + 1]);
      if (!forward) continue;
      const canonical = forward.a < forward.b ? forward : car.road(result.path[i + 1], result.path[i]);
      const points = offsetPolyline(canonical.points.map(p => { const [x, y] = pos(p); return { x, y }; }), LANES[result.algorithm] * 2.6);
      ctx.beginPath(); points.forEach((p, k) => ctx[k ? 'lineTo' : 'moveTo'](p.x, p.y)); ctx.stroke();
    }
  }
  ctx.lineWidth = 1;
  for (const b of map.buildings) if (inView(b.pts)) polygon(b.pts, b.name ? '#b39a6b' : '#8a7b62', '#2b2a24');
  for (const ring of map.rings) {
    const [x, y] = pos(ring.center);
    ctx.strokeStyle = ring.key === 'csmath' ? '#ffca84' : '#c7b089'; ctx.lineWidth = Math.max(2, 4 * scale);
    ctx.beginPath(); ctx.arc(x, y, 36 * scale, 0, Math.PI * 2); ctx.stroke();
    for (let k = 0; k < 4; k++) {
      const a = ring.armAngle + k * Math.PI / 2;
      ctx.save(); ctx.translate(x, y); ctx.rotate(-a);
      ctx.fillStyle = ring.key === 'csmath' ? '#c9a46a' : '#a89270'; ctx.fillRect(38.4 * scale, -17 * scale, 21.6 * scale, 32 * scale); ctx.fillRect(14 * scale, -8.5 * scale, 19.6 * scale, 17 * scale);
      ctx.restore();
    }
    if (ring.key === 'csmath') { ctx.fillStyle = '#ffe2a4'; ctx.font = '600 13px Inter, Arial'; ctx.textAlign = 'center'; ctx.fillText('CS & Math', x, y + 4); }
  }
  ctx.strokeStyle = '#e8d9a8'; ctx.lineWidth = 1.5; ctx.setLineDash([5, 4]); polygon(map.fence, null, '#e8d9a8'); ctx.setLineDash([]);
  const [gx, gy] = pos(car.positions[goal]);
  ctx.fillStyle = '#ffca84'; ctx.beginPath(); ctx.arc(gx, gy, 6, 0, Math.PI * 2); ctx.fill();
  drawArrow(ctx, ...pos(car), car.yaw, onFoot ? '#c9d6d2' : '#fff');
  if (onFoot) { drawPerson(ctx, ...pos(friend), '#eff8f2'); drawPerson(ctx, ...pos(walker)); }
  ctx.fillStyle = '#e9f1ee'; ctx.font = '600 11px Inter, Arial'; ctx.textAlign = 'left'; ctx.fillText('N ↑', 8, 16);
  ctx.fillStyle = '#e9f1eebb'; ctx.font = '400 10px Inter, Arial'; ctx.textAlign = 'right'; ctx.fillText('© OpenStreetMap contributors', w - 6, h - 6);
}

function drawArrow(ctx, cx, cy, yaw, color) {
  ctx.save(); ctx.translate(cx, cy); ctx.rotate(-yaw);
  ctx.beginPath(); ctx.moveTo(0, -10); ctx.lineTo(-6, 6); ctx.lineTo(0, 3); ctx.lineTo(6, 6); ctx.closePath();
  ctx.fillStyle = color; ctx.shadowBlur = 8; ctx.shadowColor = '#a3eed1'; ctx.fill(); ctx.restore();
}

function drawPerson(ctx, x, y, color = '#a3eed1') {
  ctx.beginPath(); ctx.arc(x, y, 5, 0, Math.PI * 2); ctx.fillStyle = color; ctx.fill();
  ctx.lineWidth = 2; ctx.strokeStyle = '#0b161c'; ctx.stroke();
}

function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min((now - (lastFrame || now)) / 1000, .05);
  lastFrame = now;
  if (!ready || !car) return;
  let braking = false;
  // The search lab covers the screen: the drive waits and the 3D view stops drawing.
  if ($('lab').open) return;
  if (!paused && view.mode === 'drive' && !$('settings').open && !$('paper').open) {
    const input = {
      forward: keys.has('KeyW') || keys.has('ArrowUp') || touch.forward,
      reverse: keys.has('KeyS') || keys.has('ArrowDown') || touch.reverse,
      left: keys.has('KeyA') || (!onFoot && keys.has('ArrowLeft')) || touch.left,
      right: keys.has('KeyD') || (!onFoot && keys.has('ArrowRight')) || touch.right,
      brake: keys.has('Space'),
      run: keys.has('ShiftLeft') || keys.has('ShiftRight'),
    };
    if (onFoot) {
      // The car is parked and is an obstacle for both students.
      view.follow.yaw += ((keys.has('ArrowLeft') ? 1 : 0) - (keys.has('ArrowRight') ? 1 : 0)) * dt * 2.2;
      // The two students are solid to each other: each moves around the other.
      const others = [carFootprint(car), ...view.life.obstacles()];
      view.collision.setDynamic([...others, studentBox(friend)]);
      walker.step(input, view.follow.yaw, dt);
      view.collision.setDynamic([...others, studentBox(walker)]);
      followLeader(friend, walker, dt);
      meetTeacher();
    } else {
      braking = input.brake || (input.reverse && car.speed > .5);
      const before = { x: car.x, z: car.z };
      // Shift is the boost. Campus cars slow down for you but never stop your car.
      const arrivals = car.step({ ...input, boost: input.run }, dt);
      if (arrivals.length) {
        recalculate();
        // Re-trigger feedback on every actual city arrival, including revisits.
        const screen = document.querySelector('.computer');
        screen.getAnimations().forEach(animation => animation.cancel());
        screen.animate([{ boxShadow: '0 0 0 2px #a3eed1, 0 0 28px #a3eed177' }, { boxShadow: '0 0 0 2px #39474d' }], { duration: 1200 });
        if (car.current === goal && view.teacher && /Computer Science/.test(goal)) {
          notice(`${car.current} reached! Your teacher is waiting at the main entrance with your group's paper. Stop and press F: Mohammad and Hadi get out together.`, 8000);
        } else if (car.current === goal) {
          notice(`${car.current} reached! Keep driving or change your destination on the dashboard.`, 7000);
        } else notice(`Arrived in ${car.current} · ${Object.keys(world.edges[car.current]).length} roads · comparing new routes`, 3500);
      }
    }
  }
  if (mapKeys.size && (view.mode === 'map' || view.mode === 'campus')) {
    const move = {};
    for (const code of mapKeys) { const [axis, sign] = mapCodes[code]; move[axis] = (move[axis] || 0) + sign; }
    view.moveView(move, dt);
  }
  view.render(car, now, { onFoot, walker, team, active, braking, dt });
  hudElapsed += dt;
  if (hudElapsed > .06) { updateHUD(); hudElapsed = 0; }
}

/** On foot near the CS & Math entrance: the teacher turns to you and hands over your paper. */
let teacherHint = false;
function meetTeacher() {
  const teacher = view.teacher;
  if (!teacher) return;
  const nearest = teacher.distanceTo(friend) < teacher.distanceTo(walker) ? friend : walker;
  const d = teacher.distanceTo(nearest);
  if (d > 20) teacherHint = false;
  if (d < 14 && !teacherHint && !teacher.given) { teacherHint = true; notice('Your teacher is waiting with your group\'s paper. Walk up to her together.', 3500); }
  if (teacher.hands(nearest)) {
    keys.clear(); clearTouch();
    $('paper').showModal();
  }
}

/** F / E: step out beside the driver's door, or get back in when close enough. */
function toggleVehicle() {
  if (!ready || view.mode !== 'drive' || paused) return;
  if (!onFoot) {
    if (Math.abs(car.speed) > 1.5) { notice('Stop the car before getting out (Space brakes).', 2500); return; }
    car.speed = 0;
    const door = driverDoor(car), other = passengerDoor(car);
    view.collision.setDynamic([carFootprint(car)]);
    walker.place(door.x, door.z, car.yaw);
    friend.place(other.x, other.z, car.yaw);
    onFoot = true; keys.clear(); clearTouch();
    view.alignFollow(car.yaw + .5);
    notice(`${TEAM[active].short} and ${TEAM[1 - active].short} get out. WASD to walk, Shift to run, Q to switch students. Walk back to the car and press F to drive.`, 5500);
  } else {
    if (!canEnter(walker, car)) {
      notice(`Walk to the driver's door to get in. Your car is ${Math.round(distance(walker, car))} m away.`, 2500);
      return;
    }
    onFoot = false; keys.clear(); clearTouch();
    view.collision.setDynamic([]);
    view.alignFollow(car.yaw);
    notice(`${TEAM[active].short} drives, ${TEAM[1 - active].short} rides beside. ${view.cameraMode === 'cockpit' ? 'Back behind the wheel.' : 'C switches to the cockpit view.'}`, 2600);
  }
  applyBodyMode();
}

/** Q: play as the other student; the one you leave follows you. */
function switchStudent() {
  if (!ready || view.mode !== 'drive' || paused) return;
  if (!onFoot) { notice(`Get out of the car (F) to switch between ${TEAM[0].short} and ${TEAM[1].short}.`, 2500); return; }
  active = 1 - active; walker = team[active]; friend = team[1 - active];
  keys.clear(); clearTouch();
  view.alignFollow(walker.yaw + .3);
  notice(`You are now ${TEAM[active].name}. ${TEAM[1 - active].short} follows you.`, 3000);
  applyBodyMode();
}

function studentBox(student) { return boxCorners(student.x, student.z, .5, .5, student.yaw); }

/** L: the search lab, from the junction the car last reached to the current destination. */
function showLab() {
  if (!ready) return;
  keys.clear(); clearTouch();
  openLab({ world, geometry: car.geometry, minimap: view.minimap, start: car.current, goal, api });
}

/** C: cockpit (first person) or chase (third person) camera while driving. */
function toggleCamera() {
  if (!ready || onFoot || view.mode !== 'drive') return;
  view.cameraMode = view.cameraMode === 'cockpit' ? 'chase' : 'cockpit';
  view.alignFollow(car.yaw);
  applyBodyMode();
}

function applyBodyMode() {
  const driving = view?.mode === 'drive';
  document.body.classList.toggle('third-person', driving && (onFoot || view.cameraMode === 'chase'));
  document.body.classList.toggle('on-foot', driving && onFoot);
  $('view-camera').textContent = view?.cameraMode === 'chase' ? 'Cockpit view' : 'Chase camera';
  $('view-camera').disabled = onFoot;
  $('vehicle').textContent = onFoot ? 'Enter car' : 'Exit car';
  $('switch-student').textContent = `Play as ${TEAM[1 - active].short}`;
  document.querySelector('.mode-label').textContent = !driving ? '3D / EXPLORE' : onFoot ? `3D / ON FOOT · ${TEAM[active].short.toUpperCase()}` : view.cameraMode === 'chase' ? '3D / CHASE CAMERA' : '3D / COCKPIT';
  $('world').setAttribute('aria-label', !driving ? 'Interactive 3D map. Drag to orbit and scroll to zoom.'
    : onFoot ? 'Third-person view of your character. Drag to look around.' : view.cameraMode === 'chase' ? 'Third-person view behind your car' : 'First-person 3D driving view');
}

function notice(message, duration = 3500) {
  clearTimeout(noticeTimeout); $('notice').textContent = message; $('notice').classList.add('visible');
  noticeTimeout = setTimeout(() => $('notice').classList.remove('visible'), duration);
}

function clearTouch() { for (const key of Object.keys(touch)) delete touch[key]; }

/**
 * On a street with two carriageways (Kufa Street) the car starts in the middle
 * of the right-hand one, over the coloured route lanes, not on the median.
 */
function keepRight(next) {
  const road = next && car.road(car.current, next);
  if (!road || road.halfWidth < 12) return;
  const lane = (road.halfWidth + 1.2) / 2;
  car.x += Math.cos(car.yaw) * lane; car.z -= Math.sin(car.yaw) * lane;
}

const isOutside = name => name.startsWith('Kufa Street') || name.endsWith('forecourt') || name.includes('neighbourhood');

function welcome() {
  notice(isOutside(start)
    ? `${start}, outside the university · ${goal} is ${Math.round(results.find(r => r.algorithm === 'A*')?.cost || 0)} m away by the shortest road. Every algorithm's route is on the road in its colour; the node markers show what each one explored.`
    : `University of Kufa · Mohammad and Hadi drive to the ${goal}. Press F to get out and walk, C for the chase camera.`, 7500);
}

/** The opening shot of the Main Gate; Enter, W or the button starts the drive. */
function showGate() {
  setCameraView('gate');
  const text = $('gate-text'), target = document.createElement('b');
  target.id = 'gate-goal'; target.textContent = `the ${goal}`;
  text.replaceChildren(`Mohammad and Hadi start at ${start}, in the streets outside the university: far from `, target,
    ', where the four algorithms\' routes differ the most. Enter the university by the Main, West or East Gate (choose in the dashboard), or let the algorithms choose.');
  $('gate-start').focus({ preventScroll: true });
}

/** Leave the gate shot: the camera glides through the arch into the car. */
function startFromGate() {
  if (view?.mode !== 'gate') return;
  // The car waits outside the university on Kufa Street; the glide is longer the
  // further it is, and lands on the chase camera, where the four coloured routes
  // are easiest to follow (C switches to the cockpit).
  const gate = view.gate ? { x: view.gate.pos[0], z: view.gate.pos[1] } : car;
  const duration = Math.min(5200, 2600 + distance(gate, car) * 3);
  view.cameraMode = 'chase'; view.alignFollow(car.yaw);
  view.life?.clearAround(car);
  view.beginGlide(duration);
  setCameraView('drive');
  document.body.style.setProperty('--arrive-delay', `${(duration - 500) / 1000}s`);
  document.body.classList.add('arriving');
  setTimeout(() => { document.body.classList.remove('arriving'); if (ready && view.mode === 'drive') welcome(); }, duration + 100);
}

function setCameraView(mode) {
  keys.clear(); mapKeys.clear(); clearTouch();
  view.setView(mode);
  const intro = view.mode === 'gate', inspecting = view.mode !== 'drive' && !intro;
  document.body.classList.toggle('gate-intro', intro);
  $('gate-intro').hidden = !intro;
  document.body.classList.toggle('inspection-mode', inspecting);
  document.body.classList.toggle('map-inspection', view.mode === 'map');
  $('inspection-panel').hidden = !inspecting;
  $('view-map').setAttribute('aria-pressed', String(view.mode === 'map'));
  $('view-campus').setAttribute('aria-pressed', String(view.mode === 'campus'));
  $('inspection-title').textContent = view.mode === 'campus' ? 'College of Computer Science & Mathematics' : 'University of Kufa campus';
  $('inspection-description').textContent = view.mode === 'campus'
    ? 'From 2026 photographs and 0.13 m satellite imagery: a 76 m, 12 m-high ring of yellow Kufa brick (cream infill below, an open gallery of pointed arches with white balustrades above) threads four two-storey arms. The main entrance faces west-south-west under the faculty sign. Its twin to the south is the College of Engineering. Campus map data © OpenStreetMap contributors.'
    : 'The fenced main campus at real scale, built from OpenStreetMap footprints and satellite measurements. Map data © OpenStreetMap contributors.';
  applyBodyMode();
  $('pause-overlay').hidden = !paused || inspecting || intro || $('settings').open;
}

function setPaused(value) {
  paused = value; keys.clear(); clearTouch();
  $('pause').textContent = value ? 'Resume' : 'Pause';
  $('pause-overlay').hidden = !value || view?.mode !== 'drive' || $('settings').open;
}

function reset() {
  if (!ready) return;
  onFoot = false; view.collision.setDynamic([]);
  setCameraView('drive');
  car.reset(start); view.alignFollow(car.yaw); replan = true; recalculate().then(() => {
    const next = results.find(r => r.algorithm === selected)?.next;
    if (next) { car.yaw = car.headingTo(next); keepRight(next); view.alignFollow(car.yaw); }
  });
  setPaused(false); notice('Back at the start. Choose your route.');
}

/** Start and destination lists contain the campus places: colleges, landmarks and gates. */
function placeOptions(data, selectedValue) {
  const places = data.places || Object.keys(data.nodes);
  const names = places.includes(selectedValue) || !selectedValue ? places : [selectedValue, ...places];
  const colleges = names.filter(n => n.endsWith('College')), gates = names.filter(n => n.endsWith('Gate'));
  const outside = names.filter(isOutside);
  const others = names.filter(n => !colleges.includes(n) && !gates.includes(n) && !outside.includes(n));
  return [['Outside the university', outside], ['Colleges', colleges], ['University places', others], ['Gates', gates]].filter(([, list]) => list.length).map(([label, list]) => {
    const group = document.createElement('optgroup'); group.label = label;
    group.append(...list.map(name => new Option(name, name)));
    return group;
  });
}

function fillLocations(data, initial, destination) {
  for (const [id, value] of [['start', initial || data.start], ['goal', destination || data.goal]]) {
    $(id).replaceChildren(...placeOptions(data, value));
    $(id).value = value;
  }
}

$('configure').addEventListener('click', () => {
  if (!ready) return;
  wasPaused = paused; keys.clear(); clearTouch();
  fillLocations(world, start, goal);
  $('settings-entry').value = entry;
  $('route-form').querySelector('[type=submit]').disabled = false;
  $('settings-error').textContent = ''; $('settings').showModal(); $('pause-overlay').hidden = true;
});
$('cancel-settings').addEventListener('click', () => $('settings').close());
$('settings').addEventListener('close', () => setPaused(wasPaused));
$('route-form').addEventListener('submit', event => {
  event.preventDefault();
  const initial = $('start').value, destination = $('goal').value;
  setEntry($('settings-entry').value, false);
  wasPaused = false; $('settings').close(); loadWorld('kufa', initial, destination);
});
$('pause').addEventListener('click', () => setPaused(!paused));
$('resume').addEventListener('click', () => setPaused(false));
$('reset').addEventListener('click', reset);
$('view-map').addEventListener('click', () => { if (ready) setCameraView(view.mode === 'map' ? 'drive' : 'map'); });
$('view-campus').addEventListener('click', () => {
  if (!ready) return;
  setCameraView(view.mode === 'campus' ? 'drive' : 'campus');
});
$('view-camera').addEventListener('click', event => { toggleCamera(); event.currentTarget.blur(); });
$('switch-student').addEventListener('click', event => { switchStudent(); event.currentTarget.blur(); });
$('open-lab').addEventListener('click', event => { showLab(); event.currentTarget.blur(); });
$('gate-start').addEventListener('click', event => { event.currentTarget.blur(); startFromGate(); });
$('vehicle').addEventListener('click', event => { toggleVehicle(); event.currentTarget.blur(); });
$('return-drive').addEventListener('click', () => setCameraView('drive'));
$('retry').addEventListener('click', recalculate);
$('clear-preview').addEventListener('click', () => { previewRoad = null; renderResults(); });
$('guidance').addEventListener('click', () => {
  guidance = !guidance;
  $('guidance').setAttribute('aria-pressed', String(guidance));
  $('guidance').textContent = guidance ? 'Guidance on' : 'Guidance off';
  if (ready) { view.setRoutes(guidance ? drawnRoutes() : [], selected); view.setSearch(guidance ? plan : [], goal); updateHUD(); }
});
$('entry-gate').addEventListener('change', () => { setEntry($('entry-gate').value); $('entry-gate').blur(); });
$('live-goal').addEventListener('change', () => {
  goal = $('live-goal').value;
  view.setDestination(goal);
  replan = true;                    // a new destination: a new plan from here
  recalculate({ preservePreview: true });
  $('live-goal').blur();
  notice(`Destination changed to ${goal}. Your position and trip are unchanged.`);
});
$('reload').addEventListener('click', () => location.reload());

// Flying over the 3D map with the keyboard: WASD/arrows move, Q/E turn, +/- zoom.
const mapCodes = { KeyW: ['forward', 1], ArrowUp: ['forward', 1], KeyS: ['forward', -1], ArrowDown: ['forward', -1],
  KeyA: ['right', -1], ArrowLeft: ['right', -1], KeyD: ['right', 1], ArrowRight: ['right', 1],
  KeyQ: ['turn', 1], KeyE: ['turn', -1], Equal: ['zoom', 1], NumpadAdd: ['zoom', 1], Minus: ['zoom', -1], NumpadSubtract: ['zoom', -1] };
const mapKeys = new Set();
const driveCodes = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowLeft', 'ArrowDown', 'ArrowRight', 'Space', 'ShiftLeft', 'ShiftRight']);
window.addEventListener('keydown', event => {
  // On the opening gate shot only the start keys do anything.
  if (view?.mode === 'gate' && !$('settings').open && !$('lab').open) {
    if (['Enter', 'NumpadEnter', 'Space', 'KeyW', 'ArrowUp', 'Escape'].includes(event.code) && !event.repeat) { event.preventDefault(); startFromGate(); }
    return;
  }
  if ((view?.mode === 'map' || view?.mode === 'campus') && mapCodes[event.code] && !$('settings').open && !$('lab').open
      && !/^(INPUT|SELECT|TEXTAREA)$/.test(event.target.tagName) && !event.metaKey && !event.ctrlKey) {
    event.preventDefault(); mapKeys.add(event.code); return;
  }
  if ($('settings').open || $('paper').open || $('lab').open || /^(INPUT|SELECT|TEXTAREA)$/.test(event.target.tagName) || event.metaKey || event.ctrlKey || event.altKey) return;
  if (event.code === 'Escape' && !event.repeat && ready) {
    event.preventDefault();
    if (view.mode !== 'drive') setCameraView('drive');
    else setPaused(!paused);
  }
  if (event.code === 'KeyR' && !event.repeat) reset();
  if ((event.code === 'KeyF' || event.code === 'KeyE') && !event.repeat) { event.preventDefault(); toggleVehicle(); }
  if (event.code === 'KeyQ' && !event.repeat) { event.preventDefault(); switchStudent(); }
  if (event.code === 'KeyL' && !event.repeat) { event.preventDefault(); showLab(); }
  if (event.code === 'KeyC' && !event.repeat) { event.preventDefault(); toggleCamera(); }
  if (driveCodes.has(event.code)) {
    // Space retains native button activation when a control has keyboard focus.
    if (event.code === 'Space' && event.target.tagName === 'BUTTON' && Math.abs(car?.speed || 0) < .1 && !keys.size) return;
    if (event.target.tagName === 'BUTTON') event.target.blur();
    event.preventDefault(); if (!paused && view.mode === 'drive') keys.add(event.code);
  }
});
window.addEventListener('keyup', event => { keys.delete(event.code); mapKeys.delete(event.code); });
window.addEventListener('blur', () => { if (ready) setPaused(true); });
document.addEventListener('visibilitychange', () => { if (document.hidden && ready) setPaused(true); });
document.querySelectorAll('[data-drive]').forEach(button => {
  button.addEventListener('pointerdown', event => { event.preventDefault(); if (paused) return; button.setPointerCapture(event.pointerId); touch[button.dataset.drive] = true; });
  for (const event of ['pointerup', 'pointercancel', 'lostpointercapture']) button.addEventListener(event, () => { touch[button.dataset.drive] = false; });
});

function showFatal(error) {
  ready = false; $('loading').hidden = false;
  $('loading-title').textContent = 'The drive could not start';
  $('loading-message').textContent = `${error.message}. Keep the Python server running and use a browser with WebGL enabled.`;
  $('reload').hidden = false;
}

async function boot() {
  try {
    // Dynamic import keeps WebGL/module failures visible in the loading screen.
    const { DrivingScene } = await import('./scene.mjs');
    ({ loadCampusData } = await import('./kufa-campus.mjs'));
    view = new DrivingScene($('world'));
    $('world').addEventListener('webglcontextlost', event => { event.preventDefault(); setPaused(true); showFatal(new Error('The graphics context was lost. Reload to restart')); });
    requestAnimationFrame(frame);
    await view.ready;
    await loadWorld('kufa', params.get('start'), params.get('goal'));
    if (ready && ['map', 'campus'].includes(params.get('view'))) setCameraView(params.get('view'));
    if (params.has('debug')) {
      // Inspection hook for automated visual checks; not used by the game itself.
      window.routeLab = { view, get car() { return car; }, get walker() { return walker; }, get friend() { return friend; }, get active() { return active; }, get onFoot() { return onFoot; }, switchStudent, get teacher() { return view.teacher; }, toggleVehicle, toggleCamera, setCameraView };
    }
    if (ready && params.get('camera') === 'chase') toggleCamera();
    if (ready && params.get('walk') === '1') toggleVehicle();
  } catch (error) { showFatal(error); }
}
boot();
