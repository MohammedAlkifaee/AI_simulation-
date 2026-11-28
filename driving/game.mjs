import { DrivingModel, distance, heading } from './physics.mjs';
import { Walker, canEnter, carFootprint, driverDoor } from './walker.mjs';

const $ = id => document.getElementById(id);
const colors = { 'A*': '#a3eed1', UCS: '#8fcdf4', BFS: '#e9c383', DFS: '#c7b1ec' };
const explanations = { 'A*': 'Lowest cost using cost + heuristic', UCS: 'Lowest cost using distance travelled', BFS: 'Fewest roads; road costs are ignored', DFS: 'First depth-first route; may be longer' };
const params = new URLSearchParams(location.search);
const keys = new Set();
const touch = {};
let view, world, car, goal, start, selected = colors[params.get('algo')] ? params.get('algo') : 'A*';
let results = [], options = [], previewRoad = null, guidance = true;
let requestVersion = 0, worldVersion = 0, paused = false, ready = false;
let lastFrame = 0, hudElapsed = 0, noticeTimeout, formWorld, wasPaused = false, routePending = false;
let walker = null, onFoot = false, loadCampusData = null;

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
    const campus = data.id === 'kufa' ? await loadCampusData() : null;
    if (version !== worldVersion) return;
    world = data;
    start = data.nodes[initial] ? initial : data.start;
    goal = data.nodes[destination] ? destination : data.goal;
    results = []; options = []; previewRoad = null;
    car = new DrivingModel(world, start);
    view.build(world, goal, campus);
    walker = new Walker(view.collision);
    onFoot = false;
    $('view-campus').textContent = world.id === 'kufa' ? 'CS & Math college' : 'Kufa campus';
    setCameraView('drive');
    $('current-city').textContent = start;
    $('live-goal').replaceChildren(...Object.keys(world.nodes).map(name => new Option(name, name)));
    $('live-goal').value = goal;
    $('map-label').textContent = world.id.toUpperCase();
    $('cost-unit').textContent = world.unit;
    await recalculate();
    if (version !== worldVersion) return;
    const next = results.find(r => r.algorithm === selected)?.next;
    if (next) car.yaw = car.headingTo(next);
    view.alignFollow(car.yaw);
    ready = true;
    $('loading').hidden = true;
    setPaused(false);
    notice(world.id === 'kufa' ? 'University of Kufa · Drive in through the Main Gate. Press F to get out and walk, C for the chase camera.'
      : start === goal ? 'Destination reached. Keep exploring or choose a new destination on the dashboard.' : 'Drive any road. Your dashboard updates at every city. Press F to get out and walk.', 6500);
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
  view.setRoute([]);
  $('results').replaceChildren();
  $('current-city').textContent = source;
  $('search-status').textContent = 'CALCULATING';
  $('route-path').textContent = 'Comparing routes from this intersection…';
  $('retry').hidden = true;
  renderExits();
  renderContext();
  try {
    const data = await api('compare', { env: world.id, start: source, goal });
    if (version !== requestVersion) return;
    results = data.results;
    options = data.options;
    routePending = false;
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
        badge.style.color = colors[algorithm]; badge.title = `${algorithm} recommends this road`;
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
  $('route-algorithm').textContent = `${selected} ROUTE`;
  $('route-path').textContent = active?.found ? active.path.join(' › ')
    : routePending ? 'Comparing routes from this city…'
    : active ? 'No route found to this destination.' : 'Routes unavailable. Use Retry to reconnect.';
  $('comparison-note').textContent = previewRoad
    ? `Includes the road to ${previewRoad}; replans there. Returns are allowed.`
    : 'Badges recommend a road. Every exit is yours to choose.';
  $('comparison-heading').title = explanations[selected];
  view.setRoute(guidance ? active?.path || [] : [], colors[selected]);
  updateHUD();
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
  $('speed-bar').style.width = `${Math.abs(onFoot ? walker.speed : car.speed) / 30 * 100}%`;
  $('wheel').style.transform = `rotate(${-car.steer * 65}deg)`;
  $('route-counter').textContent = `${car.history.length - 1} roads driven`;
  $('third-speed').textContent = `${Math.round(Math.abs(onFoot ? walker.speed : car.speed) * 3.6)}`;
  $('third-mode').textContent = onFoot ? (walker.speed > 3 ? 'RUNNING' : walker.moving ? 'WALKING' : 'ON FOOT') : `GEAR ${$('gear').textContent}`;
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
  $('navigation-label').textContent = destinationReached ? 'DESTINATION REACHED / KEEP EXPLORING' : car.segment ? 'YOUR CHOSEN ROAD' : 'CHOOSE ANY ROAD';
  $('next-city').textContent = car.segment ? `To ${car.segment}` : car.current;
  const road = car.segment && car.road(car.current, car.segment);
  const progress = road ? Math.round(Math.max(0, Math.min(1, road.progress(car))) * 100) : 0;
  $('road-status').textContent = car.blocked ? 'Road edge · slow down and steer back' : car.segment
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
  const city = Object.keys(car.positions).reduce((a, b) => distance(p, car.positions[a]) < distance(p, car.positions[b]) ? a : b);
  return `Near ${city}`;
}

function drawMap(path) {
  if (world.id === 'kufa') return drawCampusMap(path);
  const canvas = $('minimap'), ctx = canvas.getContext('2d');
  const w = canvas.width, h = canvas.height, pad = 18;
  const pos = xy => [pad + xy[0] * (w - 2 * pad), pad + xy[1] * (h - 2 * pad)];
  const size = car.geometry.size;
  ctx.clearRect(0, 0, w, h);
  const line = (a, b) => { ctx.beginPath(); ctx.moveTo(...pos(world.nodes[a])); ctx.lineTo(...pos(world.nodes[b])); ctx.stroke(); };
  ctx.lineWidth = 2; ctx.strokeStyle = '#40585e';
  for (const [a, neighbors] of Object.entries(world.edges)) for (const b of Object.keys(neighbors)) line(a, b);
  ctx.lineWidth = 3; ctx.strokeStyle = '#8ba6b2';
  for (const neighbor of Object.keys(world.edges[car.current])) line(car.current, neighbor);
  ctx.lineWidth = 3; ctx.strokeStyle = '#6b887b';
  for (let i = 0; i < car.history.length - 1; i++) line(car.history[i], car.history[i + 1]);
  ctx.lineWidth = 4; ctx.strokeStyle = colors[selected];
  for (let i = 0; i < path.length - 1; i++) line(path[i], path[i + 1]);
  for (const [name, xy] of Object.entries(world.nodes)) {
    const [x, y] = pos(xy); ctx.beginPath(); ctx.arc(x, y, name === goal ? 6 : 3, 0, Math.PI * 2);
    ctx.fillStyle = name === goal ? '#ffca84' : name === car.current ? '#f4f7e9' : '#809998'; ctx.fill();
  }
  drawArrow(ctx, ...pos([car.x / size + .5, car.z / size + .5]), car.yaw, onFoot ? '#c9d6d2' : '#fff');
  if (onFoot) drawPerson(ctx, ...pos([walker.x / size + .5, walker.z / size + .5]));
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
  ctx.lineWidth = Math.max(3, 6 * scale); ctx.strokeStyle = colors[selected];
  for (let i = 0; i < path.length - 1; i++) { const road = car.road(path[i], path[i + 1]); if (road) { roadPath(road); ctx.stroke(); } }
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
  if (onFoot) drawPerson(ctx, ...pos(walker));
  ctx.fillStyle = '#e9f1ee'; ctx.font = '600 11px Inter, Arial'; ctx.textAlign = 'left'; ctx.fillText('N ↑', 8, 16);
  ctx.fillStyle = '#e9f1eebb'; ctx.font = '400 10px Inter, Arial'; ctx.textAlign = 'right'; ctx.fillText('© OpenStreetMap contributors', w - 6, h - 6);
}

function drawArrow(ctx, cx, cy, yaw, color) {
  ctx.save(); ctx.translate(cx, cy); ctx.rotate(-yaw);
  ctx.beginPath(); ctx.moveTo(0, -10); ctx.lineTo(-6, 6); ctx.lineTo(0, 3); ctx.lineTo(6, 6); ctx.closePath();
  ctx.fillStyle = color; ctx.shadowBlur = 8; ctx.shadowColor = '#a3eed1'; ctx.fill(); ctx.restore();
}

function drawPerson(ctx, x, y) {
  ctx.beginPath(); ctx.arc(x, y, 5, 0, Math.PI * 2); ctx.fillStyle = '#a3eed1'; ctx.fill();
  ctx.lineWidth = 2; ctx.strokeStyle = '#0b161c'; ctx.stroke();
}

function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min((now - (lastFrame || now)) / 1000, .05);
  lastFrame = now;
  if (!ready || !car) return;
  let braking = false;
  if (!paused && view.mode === 'drive' && !$('settings').open) {
    const input = {
      forward: keys.has('KeyW') || keys.has('ArrowUp') || touch.forward,
      reverse: keys.has('KeyS') || keys.has('ArrowDown') || touch.reverse,
      left: keys.has('KeyA') || (!onFoot && keys.has('ArrowLeft')) || touch.left,
      right: keys.has('KeyD') || (!onFoot && keys.has('ArrowRight')) || touch.right,
      brake: keys.has('Space'),
      run: keys.has('ShiftLeft') || keys.has('ShiftRight'),
    };
    if (onFoot) {
      // The parked car rolls to a stop; arrow keys turn the camera.
      car.step({ brake: true }, dt);
      view.follow.yaw += ((keys.has('ArrowLeft') ? 1 : 0) - (keys.has('ArrowRight') ? 1 : 0)) * dt * 2.2;
      view.collision.setDynamic([carFootprint(car)]);
      walker.step(input, view.follow.yaw, dt);
    } else {
      braking = input.brake || (input.reverse && car.speed > .5);
      const arrivals = car.step(input, dt);
      if (arrivals.length) {
        recalculate();
        // Re-trigger feedback on every actual city arrival, including revisits.
        const screen = document.querySelector('.computer');
        screen.getAnimations().forEach(animation => animation.cancel());
        screen.animate([{ boxShadow: '0 0 0 2px #a3eed1, 0 0 28px #a3eed177' }, { boxShadow: '0 0 0 2px #39474d' }], { duration: 1200 });
        if (car.current === goal) {
          notice(`${car.current} reached! Keep driving or change your destination on the dashboard.`, 7000);
        } else notice(`Arrived in ${car.current} · ${Object.keys(world.edges[car.current]).length} roads · comparing new routes`, 3500);
      }
    }
  }
  view.render(car, now, { onFoot, walker, braking, dt });
  hudElapsed += dt;
  if (hudElapsed > .06) { updateHUD(); hudElapsed = 0; }
}

/** F / E: step out beside the driver's door, or get back in when close enough. */
function toggleVehicle() {
  if (!ready || view.mode !== 'drive' || paused) return;
  if (!onFoot) {
    if (Math.abs(car.speed) > 1.5) { notice('Stop the car before getting out (Space brakes).', 2500); return; }
    car.speed = 0;
    const door = driverDoor(car);
    view.collision.setDynamic([carFootprint(car)]);
    walker.place(door.x, door.z, car.yaw);
    onFoot = true; keys.clear(); clearTouch();
    view.alignFollow(car.yaw + .5);
    notice('On foot. WASD to walk, Shift to run, drag to look around. Walk back to the car and press F to drive.', 5000);
  } else {
    if (!canEnter(walker, car)) {
      notice(`Walk to the driver's door to get in. Your car is ${Math.round(distance(walker, car))} m away.`, 2500);
      return;
    }
    onFoot = false; keys.clear(); clearTouch();
    view.collision.setDynamic([]);
    view.alignFollow(car.yaw);
    notice(view.cameraMode === 'cockpit' ? 'Back behind the wheel.' : 'Back in the car. C switches to the cockpit view.', 2200);
  }
  applyBodyMode();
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
  document.querySelector('.mode-label').textContent = !driving ? '3D / EXPLORE' : onFoot ? '3D / ON FOOT' : view.cameraMode === 'chase' ? '3D / CHASE CAMERA' : '3D / COCKPIT';
  $('world').setAttribute('aria-label', !driving ? 'Interactive 3D map. Drag to orbit and scroll to zoom.'
    : onFoot ? 'Third-person view of your character. Drag to look around.' : view.cameraMode === 'chase' ? 'Third-person view behind your car' : 'First-person 3D driving view');
}

function notice(message, duration = 3500) {
  clearTimeout(noticeTimeout); $('notice').textContent = message; $('notice').classList.add('visible');
  noticeTimeout = setTimeout(() => $('notice').classList.remove('visible'), duration);
}

function clearTouch() { for (const key of Object.keys(touch)) delete touch[key]; }

function setCameraView(mode) {
  keys.clear(); clearTouch();
  view.setView(mode);
  const inspecting = view.mode !== 'drive';
  document.body.classList.toggle('inspection-mode', inspecting);
  document.body.classList.toggle('map-inspection', view.mode === 'map');
  $('inspection-panel').hidden = !inspecting;
  $('view-map').setAttribute('aria-pressed', String(view.mode === 'map'));
  $('view-campus').setAttribute('aria-pressed', String(view.mode === 'campus'));
  $('inspection-title').textContent = view.mode === 'campus' ? 'College of Computer Science & Mathematics' : world?.id === 'kufa' ? 'University of Kufa campus' : 'Explore the road network';
  $('inspection-description').textContent = view.mode === 'campus'
    ? 'Measured from satellite imagery: a 76 m two-storey ring arcade threads four radial wings of yellow Kufa brick. Its twin to the south is the College of Engineering. Campus map data © OpenStreetMap contributors.'
    : world?.id === 'kufa' ? 'The fenced main campus in Najaf at real scale, built from OpenStreetMap footprints and satellite measurements. Map data © OpenStreetMap contributors.'
    : 'Orbit the cities, follow the highlighted route, and discover the landscape.';
  applyBodyMode();
  $('pause-overlay').hidden = !paused || inspecting || $('settings').open;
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
  car.reset(start); view.alignFollow(car.yaw); recalculate().then(() => {
    const next = results.find(r => r.algorithm === selected)?.next;
    if (next) { car.yaw = car.headingTo(next); view.alignFollow(car.yaw); }
  });
  setPaused(false); notice('Back at the start. Choose your route.');
}

function fillLocations(data, initial, destination) {
  for (const [id, value] of [['start', initial || data.start], ['goal', destination || data.goal]]) {
    $(id).replaceChildren(...Object.keys(data.nodes).map(name => {
      const option = document.createElement('option'); option.value = name; option.textContent = name; return option;
    }));
    $(id).value = value;
  }
}

$('configure').addEventListener('click', () => {
  if (!ready) return;
  wasPaused = paused; keys.clear(); clearTouch();
  formWorld = world; $('environment').value = world.id; fillLocations(world, start, goal);
  $('route-form').querySelector('[type=submit]').disabled = false;
  $('settings-error').textContent = ''; $('settings').showModal(); $('pause-overlay').hidden = true;
});
$('environment').addEventListener('change', async () => {
  const id = $('environment').value;
  $('settings-error').textContent = '';
  $('route-form').querySelector('[type=submit]').disabled = true;
  try {
    const data = await api('world', { env: id });
    if ($('environment').value !== id) return;
    formWorld = data; fillLocations(data);
  } catch (error) { $('settings-error').textContent = error.message; }
  finally { $('route-form').querySelector('[type=submit]').disabled = formWorld.id !== $('environment').value; }
});
$('cancel-settings').addEventListener('click', () => $('settings').close());
$('settings').addEventListener('close', () => setPaused(wasPaused));
$('route-form').addEventListener('submit', event => {
  event.preventDefault();
  if (formWorld.id !== $('environment').value) return;
  const id = $('environment').value, initial = $('start').value, destination = $('goal').value;
  wasPaused = false; $('settings').close(); loadWorld(id, initial, destination);
});
$('pause').addEventListener('click', () => setPaused(!paused));
$('resume').addEventListener('click', () => setPaused(false));
$('reset').addEventListener('click', reset);
$('view-map').addEventListener('click', () => { if (ready) setCameraView(view.mode === 'map' ? 'drive' : 'map'); });
$('view-campus').addEventListener('click', () => {
  if (!ready) return;
  // From Romania or the grid, the button takes you to the real campus map.
  if (world.id !== 'kufa') { loadWorld('kufa'); return; }
  setCameraView(view.mode === 'campus' ? 'drive' : 'campus');
});
$('view-camera').addEventListener('click', event => { toggleCamera(); event.currentTarget.blur(); });
$('vehicle').addEventListener('click', event => { toggleVehicle(); event.currentTarget.blur(); });
$('return-drive').addEventListener('click', () => setCameraView('drive'));
$('retry').addEventListener('click', recalculate);
$('clear-preview').addEventListener('click', () => { previewRoad = null; renderResults(); });
$('guidance').addEventListener('click', () => {
  guidance = !guidance;
  $('guidance').setAttribute('aria-pressed', String(guidance));
  $('guidance').textContent = guidance ? 'Guidance on' : 'Guidance off';
  if (ready) { view.setRoute(guidance ? activeResult()?.path || [] : [], colors[selected]); updateHUD(); }
});
$('live-goal').addEventListener('change', () => {
  goal = $('live-goal').value;
  view.setDestination(goal);
  recalculate({ preservePreview: true });
  $('live-goal').blur();
  notice(`Destination changed to ${goal}. Your position and trip are unchanged.`);
});
$('reload').addEventListener('click', () => location.reload());

const driveCodes = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowLeft', 'ArrowDown', 'ArrowRight', 'Space', 'ShiftLeft', 'ShiftRight']);
window.addEventListener('keydown', event => {
  if ($('settings').open || /^(INPUT|SELECT|TEXTAREA)$/.test(event.target.tagName) || event.metaKey || event.ctrlKey || event.altKey) return;
  if (event.code === 'Escape' && !event.repeat && ready) {
    event.preventDefault();
    if (view.mode !== 'drive') setCameraView('drive');
    else setPaused(!paused);
  }
  if (event.code === 'KeyR' && !event.repeat) reset();
  if ((event.code === 'KeyF' || event.code === 'KeyE') && !event.repeat) { event.preventDefault(); toggleVehicle(); }
  if (event.code === 'KeyC' && !event.repeat) { event.preventDefault(); toggleCamera(); }
  if (driveCodes.has(event.code)) {
    // Space retains native button activation when a control has keyboard focus.
    if (event.code === 'Space' && event.target.tagName === 'BUTTON' && Math.abs(car?.speed || 0) < .1 && !keys.size) return;
    if (event.target.tagName === 'BUTTON') event.target.blur();
    event.preventDefault(); if (!paused && view.mode === 'drive') keys.add(event.code);
  }
});
window.addEventListener('keyup', event => keys.delete(event.code));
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
    const env = ['grid', 'kufa'].includes(params.get('env')) ? params.get('env') : params.get('view') === 'campus' ? 'kufa' : 'romania';
    await loadWorld(env, params.get('start'), params.get('goal'));
    if (ready && ['map', 'campus'].includes(params.get('view'))) setCameraView(params.get('view'));
    if (params.has('debug')) {
      // Inspection hook for automated visual checks; not used by the game itself.
      window.routeLab = { view, get car() { return car; }, get walker() { return walker; }, get onFoot() { return onFoot; }, toggleVehicle, toggleCamera, setCameraView };
    }
    if (ready && params.get('camera') === 'chase') toggleCamera();
    if (ready && params.get('walk') === '1') toggleVehicle();
  } catch (error) { showFatal(error); }
}
boot();
