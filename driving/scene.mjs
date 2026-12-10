import * as THREE from './vendor/three.module.min.js';
import { distance, worldGeometry } from './physics.mjs';
import { createMaterials, signTexture } from './materials.mjs';
import { createCar, createPerson, updateCar, updatePerson } from './actors.mjs';
import { createCampusMaterials } from './campus-materials.mjs';
import { buildKufaCampus } from './kufa-campus.mjs';
import { CampusLife } from './campus-life.mjs';
import { Teacher } from './teacher.mjs';
import { TEAM, nameTag, seatPerson } from './team.mjs';
import { COLORS, LANES } from './algorithms.mjs';
import { NodeMarks } from './node-marks.mjs';

export class DrivingScene {
  constructor(canvas) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 1.25));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    // AgX keeps the sand, brick and sky closer to their real colours than ACES.
    this.renderer.toneMapping = THREE.AgXToneMapping;
    this.renderer.toneMappingExposure = 1.1;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.shadowMap.autoUpdate = false;
    this.scene = new THREE.Scene();
    this.desertHaze = new THREE.Fog('#d6d0bf', 260, 1350);
    this.scene.fog = this.desertHaze;
    this.camera = new THREE.PerspectiveCamera(68, 1, .1, 1500);
    this.followCamera = new THREE.PerspectiveCamera(60, 1, .1, 1500);
    // Carries the view from the opening gate shot into the car.
    this.glideCamera = new THREE.PerspectiveCamera(60, 1, .1, 5200); this.glide = null;
    this.inspectionCamera = new THREE.PerspectiveCamera(50, 1, 1, 5200);
    // Sky light from above, warm bounce from the sand below.
    this.hemisphere = new THREE.HemisphereLight('#cfe0ef', '#a48a63', 1.05);
    this.scene.add(this.hemisphere);
    // Najaf is at 32° N: the afternoon sun stands high in the south-west.
    this.sunOffset = new THREE.Vector3(-95, 165, 125);
    this.sun = new THREE.DirectionalLight('#fff0d6', 3.4);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(3072, 3072);
    Object.assign(this.sun.shadow.camera, { left: -100, right: 100, top: 100, bottom: -100, near: 1, far: 600 });
    this.sun.shadow.bias = -.0002;
    this.sun.shadow.normalBias = .12;
    this.sun.shadow.radius = 3;
    this.scene.add(this.sun, this.sun.target);
    this.shadowCenter = new THREE.Vector3(10000, 0, 0);
    this.materials = createMaterials(this.renderer);
    this.campusMaterials = createCampusMaterials(this.materials);
    this.scene.environment = this.materials.environment.texture;
    this.world = new THREE.Group(); this.route = new THREE.Group();
    this.scene.add(this.world, this.route);
    this.mode = 'drive';
    this.cameraMode = 'cockpit';
    this.orbit = { target: new THREE.Vector3(), radius: 850, angle: -.7, elevation: .85 };
    // Third-person follow camera: yaw/pitch orbit around the car or the character.
    this.follow = { yaw: 0, pitch: .32, distance: 4.6, carDistance: 9, offset: 0, dragged: 0, position: new THREE.Vector3(), ready: false };
    this.carModel = createCar(); this.carModel.visible = false;
    // The group of two: Mohammad and Hadi walk with name tags, and sit in the car while driving.
    this.people = TEAM.map(member => {
      const person = createPerson(member.look); person.name = member.name; person.visible = false;
      const tag = nameTag(member); person.add(tag); person.userData.tag = tag;
      return person;
    });
    this.passengers = TEAM.map(member => createPerson(member.look));
    this.carModel.add(...this.passengers);
    this.active = 0; this.seatTeam(0);
    this.scene.add(this.carModel, ...this.people);
    this.createSky(); this.createHood(); this.resize();
    this.ready = new THREE.TextureLoader().loadAsync(new URL('./assets/kufa-official-seal.jpg', import.meta.url).href).then(texture => {
      texture.colorSpace = THREE.SRGBColorSpace; texture.anisotropy = 8; this.seal = texture;
    });
    window.addEventListener('resize', () => this.resize());
    let drag = null;
    canvas.addEventListener('pointerdown', event => {
      if (this.mode === 'drive' && !this.thirdPerson) return;
      // On the maps a plain drag moves the view; right-drag (or Shift/Ctrl/Alt-drag) turns and tilts it.
      const rotate = event.button === 2 || event.shiftKey || event.ctrlKey || event.altKey || this.mode === 'gate';
      drag = { x: event.clientX, y: event.clientY, rotate }; canvas.setPointerCapture(event.pointerId);
    });
    canvas.addEventListener('contextmenu', event => { if (this.mode !== 'drive') event.preventDefault(); });
    canvas.addEventListener('pointermove', event => {
      if (!drag) return;
      const dx = event.clientX - drag.x, dy = event.clientY - drag.y;
      if (this.mode === 'drive') {
        this.follow.yaw -= dx * .006;
        this.follow.pitch = THREE.MathUtils.clamp(this.follow.pitch + dy * .004, -.15, 1.2);
        this.follow.dragged = performance.now();
      } else if (drag.rotate) {
        this.gateShot = null;                // a drag takes over from the opening camera move
        this.orbit.angle -= dx * .005;
        this.orbit.elevation = THREE.MathUtils.clamp(this.orbit.elevation + dy * .004, .12, 1.35);
      } else {
        this.panView(dx, dy);
      }
      drag = { ...drag, x: event.clientX, y: event.clientY };
    });
    for (const name of ['pointerup', 'pointercancel', 'lostpointercapture']) canvas.addEventListener(name, () => { drag = null; });
    canvas.addEventListener('wheel', event => {
      if (this.mode === 'drive') {
        if (!this.thirdPerson) return;
        event.preventDefault();
        const key = this.onFoot ? 'distance' : 'carDistance';
        this.follow[key] = THREE.MathUtils.clamp(this.follow[key] * Math.exp(event.deltaY * .001), this.onFoot ? 1.8 : 5, this.onFoot ? 14 : 26);
        return;
      }
      event.preventDefault();
      this.zoomView(Math.exp(event.deltaY * .0012), event.clientX, event.clientY);
    }, { passive: false });
  }

  get thirdPerson() { return this.onFoot || this.cameraMode === 'chase'; }

  // ---- Moving around the overview maps: pan, zoom toward the cursor, turn and tilt.
  zoomLimits() { return this.mode === 'campus' ? [30, 1400] : [40, 5000]; }

  /** Slide the view across the ground by a drag of (dx, dy) pixels. */
  panView(dx, dy) {
    const o = this.orbit, camera = this.inspectionCamera;
    const perPixel = 2 * o.radius * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) / Math.max(1, this.renderer.domElement.clientHeight);
    const forward = { x: -Math.sin(o.angle), z: -Math.cos(o.angle) }, right = { x: Math.cos(o.angle), z: -Math.sin(o.angle) };
    const along = dy * perPixel / Math.max(.35, Math.sin(o.elevation));
    o.target.x += -right.x * dx * perPixel + forward.x * along;
    o.target.z += -right.z * dx * perPixel + forward.z * along;
    this.clampTarget();
  }

  /** Zoom by `factor` (<1 zooms in), keeping the ground under the cursor in place. */
  zoomView(factor, clientX, clientY) {
    const o = this.orbit, [min, max] = this.zoomLimits(), radius = THREE.MathUtils.clamp(o.radius * factor, min, max);
    if (clientX !== undefined) {
      const rect = this.renderer.domElement.getBoundingClientRect();
      const ndc = new THREE.Vector2((clientX - rect.left) / rect.width * 2 - 1, -(clientY - rect.top) / rect.height * 2 + 1);
      const ray = new THREE.Raycaster(); ray.setFromCamera(ndc, this.inspectionCamera);
      const hit = ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), new THREE.Vector3());
      if (hit) { const k = 1 - radius / o.radius; o.target.x += (hit.x - o.target.x) * k; o.target.z += (hit.z - o.target.z) * k; }
    }
    o.radius = radius;
    this.clampTarget();
  }

  /** Keyboard flying over the map: `move` holds right/forward/turn/zoom in -1…1. */
  moveView(move, dt) {
    const o = this.orbit, speed = 520 * dt;
    if (move.right || move.forward) this.panView(-(move.right || 0) * speed, (move.forward || 0) * speed);
    if (move.turn) o.angle += move.turn * dt * 1.4;
    if (move.zoom) this.zoomView(Math.exp(-move.zoom * dt * 1.6));
  }

  clampTarget() {
    const half = (this.data?.size || 3400) / 2;
    this.orbit.target.x = THREE.MathUtils.clamp(this.orbit.target.x, -half, half);
    this.orbit.target.z = THREE.MathUtils.clamp(this.orbit.target.z, -half, half);
  }

  createSky() {
    // A dusty desert sky: pale blue zenith, milky haze that matches the fog at the
    // horizon, a warm glow around the sun and faint high cirrus.
    const material = new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false,
      uniforms: { sunDirection: { value: this.sunOffset.clone().normalize() }, horizon: { value: new THREE.Color('#d6d0bf') } },
      vertexShader: 'varying vec3 direction; void main(){direction=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}',
      fragmentShader: `varying vec3 direction; uniform vec3 sunDirection; uniform vec3 horizon;
        float hash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
        float noise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
          return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y);}
        void main(){
          vec3 d=normalize(direction); float y=max(d.y,0.0);
          vec3 zenith=vec3(.30,.50,.74), mid=vec3(.58,.71,.83);
          vec3 sky=mix(mid,zenith,smoothstep(.05,.75,y));
          sky=mix(horizon,sky,smoothstep(0.,.22,y));
          float sun=max(dot(d,sunDirection),0.0);
          sky+=vec3(1.,.86,.62)*pow(sun,18.)*.22+vec3(1.,.93,.78)*pow(sun,300.)*.5+vec3(1.,.97,.9)*pow(sun,3000.)*2.;
          vec2 uv=d.xz/(d.y+.25)*1.6;
          float cirrus=noise(uv*vec2(1.,4.))*.6+noise(uv*vec2(3.,9.))*.4;
          sky=mix(sky,vec3(.97,.97,.96),smoothstep(.55,.95,cirrus)*smoothstep(.06,.3,y)*.35);
          if(d.y<0.) sky=horizon*.96;
          gl_FragColor=vec4(sky,1.);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    this.sky = new THREE.Mesh(new THREE.SphereGeometry(1400, 32, 16), material);
    this.sky.renderOrder = -10; this.scene.add(this.sky);
  }

  resize() {
    this.renderer.setSize(innerWidth, innerHeight, false);
    for (const camera of [this.camera, this.followCamera, this.inspectionCamera, this.glideCamera]) { camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); }
  }

  createHood() {
    this.hood = new THREE.Group();
    const metal = new THREE.MeshStandardMaterial({ color: '#34474b', metalness: .78, roughness: .23, envMapIntensity: 1.1 });
    const hood = new THREE.Mesh(new THREE.BoxGeometry(2.7, .16, 2), metal);
    hood.position.set(.3, -1.15, -2.35); hood.rotation.x = .07; this.hood.add(hood);
    for (const x of [-.8, 1.4]) {
      const crease = new THREE.Mesh(new THREE.BoxGeometry(.025, .018, 1.85), this.materials.frame);
      crease.position.set(x, -1.05, -2.35); this.hood.add(crease);
    }
    this.camera.add(this.hood); this.scene.add(this.camera);
  }

  /** Build the University of Kufa campus world for the server's map data. */
  build(data, goal, campus) {
    disposeGroup(this.world); disposeGroup(this.route);
    this.data = data;
    this.geometry = worldGeometry(data);
    this.positions = this.geometry.positions;
    this.mapMarkers = new Map(); this.flags = [];
    const group = buildKufaCampus(campus, data, this.materials, this.seal, this.campusMaterials);
    this.world.add(group);
    this.collision = group.userData.collision;
    this.flags = group.userData.flags;
    this.minimap = group.userData.minimap;
    this.campusFocus = group.userData.csmath;
    this.gate = campus.mainGate;
    this.life = new CampusLife(group, campus, this.geometry, this.collision);
    // The teacher waits at the CS & Math main entrance with the student's paper.
    const door = group.userData.csmath?.door;
    this.teacher = door ? new Teacher(group, door, this.collision) : null;
    // Every node of the road graph, marked on the ground with each algorithm's progress.
    this.nodeMarks = new NodeMarks(this.world, this.positions);
    // Vegetation chunks fade out with distance (beyond the haze they cost without showing).
    this.lodMeshes = [];
    group.traverse(o => { if (o.userData?.lod && o.geometry) this.lodMeshes.push(o); });
    // Map-view labels name the places (colleges, landmarks, gates), not every junction.
    for (const place of data.places || Object.keys(this.positions)) {
      const center = this.positions[place];
      if (!center) continue;
      const mapLabel = new THREE.Sprite(new THREE.SpriteMaterial({ map: signTexture([place], { width: 1024, height: 112 }), depthTest: false, depthWrite: false, fog: false }));
      mapLabel.position.set(center.x, 30, center.z); mapLabel.renderOrder = 5; mapLabel.visible = false;
      this.world.add(mapLabel); this.mapMarkers.set(place, mapLabel);
    }
    const beaconMat = new THREE.MeshBasicMaterial({ color: '#ebbc72', transparent: true, opacity: .12, depthWrite: false });
    this.beacon = new THREE.Mesh(new THREE.CylinderGeometry(.65, .65, 70, 12), beaconMat); this.world.add(this.beacon);
    this.scene.fog = this.desertHaze;
    this.hood.position.y = .78;
    this.setDestination(goal);
    this.shadowCenter.set(10000, 0, 0);
    this.follow.ready = false;
  }

  setDestination(goal) {
    this.goal = goal; const dest = this.positions[goal];
    this.beacon.position.set(dest.x, 35, dest.z);
    this.mapMarkers.forEach((marker, city) => marker.material.color.set(city === goal ? '#ffe2a4' : '#ffffff'));
  }

  strip(a, b, width, y, mat, group = this.route) {
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, distance(a, b)), mat);
    mesh.rotation.set(-Math.PI / 2, 0, Math.atan2(b.x - a.x, b.z - a.z));
    mesh.position.set((a.x + b.x) / 2, y, (a.z + b.z) / 2); group.add(mesh); return mesh;
  }

  /**
   * All the algorithms' routes at once, each in its colour and in its own lane
   * beside the road centre (the lanes of the search lab), so a road they share
   * shows parallel lines and you can see where they split. The selected
   * algorithm's line is wider and carries direction chevrons. Ribbons are merged
   * per algorithm, so each route costs one or two draw calls.
   */
  setRoutes(routes, selected) {
    disposeGroup(this.route);
    this.routeDrive = new THREE.Group(); this.routeMap = new THREE.Group();
    this.route.add(this.routeDrive, this.routeMap);
    for (const { algorithm, path } of routes) {
      if (!path || path.length < 2) continue;
      const chosen = algorithm === selected, lane = LANES[algorithm] ?? 0;
      const drive = [], map = [], arrows = [];
      for (let i = 0; i < path.length - 1; i++) {
        const forward = this.geometry.roads.get(`${path[i]}\u0000${path[i + 1]}`);
        if (!forward) continue;
        // Lanes follow each road's canonical direction, so they never swap sides.
        // On Kufa Street (two carriageways and a raised median) the bundle moves
        // off the median onto the right-hand carriageway for this direction.
        const flip = forward.a > forward.b, canonical = flip ? forward.reversed() : forward;
        const carriageway = forward.halfWidth >= 12 ? (forward.halfWidth + 1.2) / 2 : 0;
        // `ribbon` offsets are positive to the right of the polyline's direction.
        const offset = (flip ? -carriageway : carriageway) + lane * .62;
        ribbon(drive, canonical.points, offset, chosen ? .42 : .3, .14);
        ribbon(map, canonical.points, lane * 9, 8, .5);
        if (!chosen) continue;
        const side = flip ? -offset : offset;
        for (let s = 14; s < forward.length - 12; s += 14) {
          const p = forward.at(s), back = forward.at(s - 1.6), dx = p.x - back.x, dz = p.z - back.z, len = Math.hypot(dx, dz) || 1;
          const nx = -dz / len, nz = dx / len, tip = { x: p.x + nx * side, z: p.z + nz * side };
          for (const arm of [-.55, .55]) quad(arrows, { x: back.x + nx * (side + arm), z: back.z + nz * (side + arm) }, tip, .16, .14);
        }
      }
      const material = new THREE.MeshBasicMaterial({ color: COLORS[algorithm], transparent: true, opacity: chosen ? .96 : .82, depthWrite: false, toneMapped: false, side: THREE.DoubleSide });
      for (const [list, group] of [[drive, this.routeDrive], [arrows, this.routeDrive], [map, this.routeMap]]) {
        if (!list.length) continue;
        const geometry = new THREE.BufferGeometry(); geometry.setAttribute('position', new THREE.Float32BufferAttribute(list, 3));
        const mesh = new THREE.Mesh(geometry, material); mesh.renderOrder = chosen ? 3 : 2; mesh.frustumCulled = false; group.add(mesh);
      }
    }
    this.routeMap.visible = this.mode === 'map'; this.routeDrive.visible = this.mode !== 'map';
  }

  /** Show where each algorithm's search went from the car's junction (see NodeMarks). */
  setSearch(results, goal) { this.nodeMarks?.setSearch(results, goal); }

  setView(mode) {
    if (mode === 'campus' && !this.campusFocus) mode = 'map';
    this.mode = mode;
    if (mode === 'campus') {
      const f = this.campusFocus;
      this.orbit.target.set(f.x, 6, f.z);
      // Open outside the main entrance, looking at the curved arcade facade.
      this.orbit.radius = 115; this.orbit.angle = Math.atan2(Math.cos(f.entrance), -Math.sin(f.entrance)) + .35; this.orbit.elevation = .3;
    } else if (mode === 'gate' && this.gate) {
      // Opening shot: from Kufa Street, the whole Main Gate (both white arches,
      // gatehouses, welcome screen and flags) with a slow push in.
      const a = this.gate.angle, outward = { x: -Math.cos(a), z: -Math.sin(a) };
      this.orbit.target.set(this.gate.pos[0], 7.5, this.gate.pos[1]);
      this.gateShot = { start: performance.now(), angle: Math.atan2(outward.x, outward.z) };
      this.animateGateShot(this.gateShot.start);
    } else if (mode === 'map') {
      const points = Object.values(this.positions), bounds = new THREE.Box3().setFromPoints(points.map(p => new THREE.Vector3(p.x, 0, p.z)));
      bounds.getCenter(this.orbit.target);
      // The campus runs NNW–SSE; turn it across the wide screen.
      this.orbit.radius = 1000; this.orbit.angle = 1.9; this.orbit.elevation = 1.0;
      // Fit the actual graph in the usable viewport, including short laptops.
      const camera = this.inspectionCamera, { target, angle, elevation } = this.orbit;
      for (let attempt = 0; attempt < 20; attempt++) {
        const r = this.orbit.radius;
        camera.position.set(target.x + Math.sin(angle) * Math.cos(elevation) * r, Math.sin(elevation) * r, target.z + Math.cos(angle) * Math.cos(elevation) * r);
        camera.lookAt(target); camera.updateMatrixWorld();
        const fits = points.every(p => {
          const screen = new THREE.Vector3(p.x, 30, p.z).project(camera);
          return Math.abs(screen.x) < .84 && screen.y < .70 && screen.y > -.76;
        });
        if (fits) break;
        this.orbit.radius *= 1.12;
      }
    }
    this.scene.fog = mode === 'map' ? null : this.desertHaze;
    this.shadowCenter.x = 10000;
    this.follow.ready = false;
  }

  /**
   * A crane shot over nine seconds, straight down the forecourt road's centre
   * line: from 55 m above Kufa Street, 130 m out (the palm-lined approach, the
   * whole gate and the campus behind it), down to eye level 48 m from the gate,
   * looking slightly up at the 23 m arch. Then a gentle sway while waiting.
   */
  animateGateShot(now) {
    const shot = this.gateShot, elapsed = now - shot.start, t = Math.min(1, elapsed / 9000), e = t < .5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2;
    const radius = THREE.MathUtils.lerp(130, 48, e), height = THREE.MathUtils.lerp(55, 5, e);
    this.orbit.radius = radius;
    this.orbit.elevation = Math.asin((height - this.orbit.target.y) / radius);
    this.orbit.angle = shot.angle + (t >= 1 ? Math.sin((elapsed - 9000) / 4200) * .012 : 0);
  }

  /** Glide from the current overview camera to the driving camera. */
  beginGlide(duration = 2600) {
    this.glide = { from: this.inspectionCamera.position.clone(), quaternion: this.inspectionCamera.quaternion.clone(), start: performance.now(), duration };
  }

  /** The played student drives (left seat); the other rides beside them. */
  seatTeam(active) {
    this.passengers.forEach((person, i) => {
      const driver = i === active;
      seatPerson(person, driver);
      person.position.set(driver ? -.36 : .36, -.17, -.1);
    });
  }

  /** Point the follow camera behind a heading (used when leaving or entering the car). */
  alignFollow(yaw) { this.follow.yaw = yaw; this.follow.ready = false; }

  render(car, time, state = {}) {
    const { onFoot = false, walker = null, braking = false, dt = 1 / 60 } = state;
    this.onFoot = onFoot;
    const overview = this.mode !== 'drive';
    const cockpit = !overview && !onFoot && this.cameraMode === 'cockpit';
    const glide = this.glide && !overview ? Math.min(1, (performance.now() - this.glide.start) / this.glide.duration) : null;
    updateCar(this.carModel, car, dt, braking);
    // While the camera glides in from the gate shot, the car stays visible until the seat.
    this.carModel.visible = !cockpit || (glide !== null && glide < .9);
    const team = state.team || (walker ? [walker] : []), active = state.active ?? 0;
    this.people.forEach((person, i) => {
      const student = team[i];
      person.visible = onFoot && !!student;
      if (student) updatePerson(person, student, time);
      person.userData.tag.userData.setActive(i === active);
    });
    if (active !== this.active) { this.active = active; this.seatTeam(active); }
    this.passengers.forEach(p => { p.visible = !onFoot; });
    const others = onFoot ? team.filter(s => s !== walker) : [];
    this.life?.update(dt, onFoot && walker ? walker : car, car, walker, onFoot, others);
    // The teacher turns to whichever of the two is nearer.
    const nearest = onFoot && this.teacher ? team.reduce((a, b) => (this.teacher.distanceTo(b) < this.teacher.distanceTo(a) ? b : a), walker) : null;
    this.teacher?.update(dt, time, nearest);
    this.hood.visible = cockpit && (glide === null || glide >= .9);

    const vibration = Math.sin(time * .012) * Math.min(Math.abs(car.speed) / 30, 1) * .012;
    this.camera.position.set(car.x, 1.25 + vibration, car.z);
    this.camera.rotation.set(-.13, car.yaw, -car.steer * Math.abs(car.speed) * .0006, 'YXZ');
    if (this.mode === 'gate' && this.gateShot) this.animateGateShot(time);
    const { target, radius, angle, elevation } = this.orbit;
    this.inspectionCamera.position.set(target.x + Math.sin(angle) * Math.cos(elevation) * radius, target.y + Math.sin(elevation) * radius, target.z + Math.cos(angle) * Math.cos(elevation) * radius);
    this.inspectionCamera.lookAt(target);
    if (!overview && !cockpit) this.updateFollow(car, walker, onFoot, dt);
    let camera = overview ? this.inspectionCamera : cockpit ? this.camera : this.followCamera;
    if (glide !== null) {
      const e = glide < .5 ? 4 * glide ** 3 : 1 - (-2 * glide + 2) ** 3 / 2;
      this.glideCamera.position.lerpVectors(this.glide.from, camera.position, e);
      // Over a long glide the camera rises in an arc, clear of trees and roofs.
      this.glideCamera.position.y += Math.sin(Math.PI * e) * Math.min(45, this.glide.from.distanceTo(camera.position) * .08);
      this.glideCamera.quaternion.slerpQuaternions(this.glide.quaternion, camera.quaternion, e);
      this.glideCamera.fov = THREE.MathUtils.lerp(this.inspectionCamera.fov, camera.fov, e); this.glideCamera.updateProjectionMatrix();
      if (glide >= 1) this.glide = null; else camera = this.glideCamera;
    }
    this.sky.position.copy(camera.position);
    const subject = onFoot && walker ? walker : car;
    const focus = overview ? target : new THREE.Vector3(subject.x, 0, subject.z);
    if (this.shadowCenter.distanceTo(focus) > 8) {
      this.shadowCenter.copy(focus);
      this.sun.position.copy(focus).add(this.sunOffset); this.sun.target.position.set(focus.x, 0, focus.z);
      this.sun.target.updateMatrixWorld(); this.renderer.shadowMap.needsUpdate = true;
    }
    this.mapMarkers.forEach(marker => {
      marker.visible = this.mode === 'map';
      const size = camera.position.distanceTo(marker.position) * .05;
      marker.scale.set(size * 2, size * 112 / 512, 1);
    });
    for (const mesh of this.lodMeshes || []) {
      const sphere = mesh.boundingSphere || mesh.geometry.boundingSphere;
      mesh.visible = overview || !sphere || camera.position.distanceTo(sphere.center) < mesh.userData.lod + sphere.radius;
    }
    if (this.routeDrive) { this.routeDrive.visible = this.mode !== 'map'; this.routeMap.visible = this.mode === 'map'; }
    this.nodeMarks?.update(performance.now(), this.mode === 'map', this.orbit.radius);
    this.beacon.visible = this.mode !== 'campus';
    const flagFocus = overview ? { x: target.x, z: target.z } : subject;
    for (const flag of this.flags) {
      const world = flag.getWorldPosition(tmp);
      if (Math.hypot(world.x - flagFocus.x, world.z - flagFocus.z) > 320) continue;
      const positions = flag.geometry.attributes.position, original = flag.userData.original;
      for (let i = 0; i < positions.count; i++) {
        const x = original[i * 3]; positions.setZ(i, Math.sin(time * .0025 + x * 2 + world.z) * .15 * x / 2.4);
      }
      positions.needsUpdate = true;
    }
    this.renderer.render(this.scene, camera);
  }

  updateFollow(car, walker, onFoot, dt) {
    const f = this.follow, camera = this.followCamera;
    let targetPoint, desiredYaw, distanceBack;
    if (onFoot && walker) {
      targetPoint = new THREE.Vector3(walker.x, 1.55, walker.z);
      distanceBack = f.distance;
      desiredYaw = f.yaw;
    } else {
      targetPoint = new THREE.Vector3(car.x, 1.35, car.z);
      distanceBack = f.carDistance;
      // The chase camera swings back behind the car a moment after a drag.
      const idle = performance.now() - f.dragged > 1600;
      if (idle) {
        const behind = car.speed < -.5 ? car.yaw + Math.PI : car.yaw;
        const delta = Math.atan2(Math.sin(behind - f.yaw), Math.cos(behind - f.yaw));
        f.yaw += delta * Math.min(1, dt * 3);
        f.pitch += (.26 - f.pitch) * Math.min(1, dt * 2);
      }
      desiredYaw = f.yaw;
    }
    const horizontal = Math.cos(f.pitch) * distanceBack;
    const desired = new THREE.Vector3(targetPoint.x + Math.sin(desiredYaw) * horizontal, targetPoint.y + Math.sin(f.pitch) * distanceBack, targetPoint.z + Math.cos(desiredYaw) * horizontal);
    // Keep the camera on the near side of walls between it and the subject.
    if (this.collision && onFoot) {
      const t = this.collision.raycast({ x: targetPoint.x, z: targetPoint.z }, { x: desired.x, z: desired.z });
      desired.lerpVectors(targetPoint, desired, Math.max(.18, t));
    }
    // Pulled in by a wall: rise over the shoulder instead of entering the head.
    const reach = Math.hypot(desired.x - targetPoint.x, desired.z - targetPoint.z);
    if (onFoot && reach < 2.4) desired.y += (2.4 - reach) * .9;
    desired.y = Math.max(.4, desired.y);
    if (!f.ready) { f.position.copy(desired); f.ready = true; }
    else f.position.lerp(desired, 1 - Math.exp(-dt * (onFoot ? 14 : 8)));
    camera.position.copy(f.position);
    camera.lookAt(targetPoint.x, targetPoint.y + (onFoot ? .1 : .4), targetPoint.z);
    const me = this.people[this.active];
    me.visible = me.visible && camera.position.distanceTo(targetPoint) > .9;
  }
}

const tmp = new THREE.Vector3();

/** A flat ribbon along an x/z polyline, `offset` metres to its right, as triangles. */
function ribbon(out, points, offset, width, y) {
  const normal = i => {
    const a = points[Math.max(0, i - 1)], b = points[Math.min(points.length - 1, i + 1)];
    const dx = b.x - a.x, dz = b.z - a.z, len = Math.hypot(dx, dz) || 1;
    return { x: -dz / len, z: dx / len };
  };
  const edge = points.map((p, i) => {
    const n = normal(i), l = offset - width / 2, r = offset + width / 2;
    return [{ x: p.x + n.x * l, z: p.z + n.z * l }, { x: p.x + n.x * r, z: p.z + n.z * r }];
  });
  for (let i = 1; i < edge.length; i++) {
    const [a, b] = edge[i - 1], [c, d] = edge[i];
    out.push(a.x, y, a.z, c.x, y, c.z, b.x, y, b.z, b.x, y, b.z, c.x, y, c.z, d.x, y, d.z);
  }
}

/** One straight flat bar from a to b, for the direction chevrons. */
function quad(out, a, b, width, y) {
  ribbon(out, [a, b], 0, width, y);
}

function disposeGroup(group) {
  const geometries = new Set(), materials = new Set(), textures = new Set();
  group.traverse(object => {
    if (object.geometry) geometries.add(object.geometry);
    if (object.material) for (const mat of [].concat(object.material)) if (!mat.userData.persistent) materials.add(mat);
    if (object.isInstancedMesh) object.dispose();
  });
  geometries.forEach(g => g.dispose());
  materials.forEach(m => { if (m.map) textures.add(m.map); m.dispose(); });
  textures.forEach(t => t.dispose()); group.clear();
}
