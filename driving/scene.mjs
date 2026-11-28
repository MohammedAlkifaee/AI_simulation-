import * as THREE from './vendor/three.module.min.js';
import { distance, worldGeometry, JUNCTION_RADIUS } from './physics.mjs';
import { districtPlan, seededRandom, clearance } from './world-layout.mjs';
import { createMaterials, MeshBatch, signTexture } from './materials.mjs';
import { buildDistrict } from './architecture.mjs';
import { CollisionWorld } from './walker.mjs';
import { createCar, createPerson, updateCar, updatePerson } from './actors.mjs';
import { createCampusMaterials } from './campus-materials.mjs';
import { buildKufaCampus } from './kufa-campus.mjs';

export class DrivingScene {
  constructor(canvas) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.shadowMap.autoUpdate = false;
    this.scene = new THREE.Scene();
    this.atmosphere = new THREE.Fog('#b7c8ce', 380, 1600);
    this.desertHaze = new THREE.Fog('#d9d3c2', 450, 2300);
    this.scene.fog = this.atmosphere;
    this.camera = new THREE.PerspectiveCamera(68, 1, .1, 3200);
    this.followCamera = new THREE.PerspectiveCamera(60, 1, .1, 3600);
    this.inspectionCamera = new THREE.PerspectiveCamera(50, 1, 1, 5200);
    this.hemisphere = new THREE.HemisphereLight('#d9e7f4', '#43503b', 1.65);
    this.scene.add(this.hemisphere);
    this.sun = new THREE.DirectionalLight('#fff1d9', 2.8);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    Object.assign(this.sun.shadow.camera, { left: -160, right: 160, top: 160, bottom: -160, near: 1, far: 650 });
    this.sun.shadow.bias = -.00015;
    this.sun.shadow.normalBias = .16;
    this.sun.shadow.radius = 2;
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
    this.person = createPerson(); this.person.visible = false;
    this.scene.add(this.carModel, this.person);
    this.createSky(); this.createHood(); this.resize();
    this.ready = new THREE.TextureLoader().loadAsync(new URL('./assets/kufa-official-seal.jpg', import.meta.url).href).then(texture => {
      texture.colorSpace = THREE.SRGBColorSpace; texture.anisotropy = 8; this.seal = texture;
    });
    window.addEventListener('resize', () => this.resize());
    let drag = null;
    canvas.addEventListener('pointerdown', event => {
      if (this.mode === 'drive' && !this.thirdPerson) return;
      drag = { x: event.clientX, y: event.clientY }; canvas.setPointerCapture(event.pointerId);
    });
    canvas.addEventListener('pointermove', event => {
      if (!drag) return;
      const dx = event.clientX - drag.x, dy = event.clientY - drag.y;
      if (this.mode === 'drive') {
        this.follow.yaw -= dx * .006;
        this.follow.pitch = THREE.MathUtils.clamp(this.follow.pitch + dy * .004, -.15, 1.2);
        this.follow.dragged = performance.now();
      } else {
        this.orbit.angle -= dx * .005;
        this.orbit.elevation = THREE.MathUtils.clamp(this.orbit.elevation + dy * .004, .12, 1.35);
      }
      drag = { x: event.clientX, y: event.clientY };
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
      const [min, max] = this.mode === 'campus' ? [40, 420] : [180, this.realScale ? 4200 : 2300];
      this.orbit.radius = THREE.MathUtils.clamp(this.orbit.radius * Math.exp(event.deltaY * .001), min, max);
    }, { passive: false });
  }

  get thirdPerson() { return this.onFoot || this.cameraMode === 'chase'; }

  createSky() {
    const material = new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false,
      uniforms: { sunDirection: { value: new THREE.Vector3(-100, 160, -80).normalize() }, horizon: { value: new THREE.Color(.70, .79, .83) } },
      vertexShader: 'varying vec3 direction; void main(){direction=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}',
      fragmentShader: `varying vec3 direction; uniform vec3 sunDirection; uniform vec3 horizon;
        void main(){
          vec3 d=normalize(direction); float y=max(d.y,0.0);
          vec3 zenith=vec3(.20,.43,.65);
          vec3 sky=mix(horizon,zenith,pow(y,.5));
          float sun=max(dot(d,sunDirection),0.0);
          sky+=vec3(1.,.79,.43)*pow(sun,240.)*.32+vec3(1.,.91,.72)*pow(sun,2600.)*.8;
          float cloud=sin(d.x*12.+d.z*8.)*sin(d.z*16.-d.x*6.);
          float band=smoothstep(.08,.18,y)*(1.-smoothstep(.3,.55,y));
          sky=mix(sky,vec3(.9,.92,.9),smoothstep(.3,.85,cloud)*band*.3);
          gl_FragColor=vec4(sky,1.);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    this.sky = new THREE.Mesh(new THREE.SphereGeometry(3000, 32, 16), material);
    this.sky.renderOrder = -10; this.scene.add(this.sky);
  }

  resize() {
    this.renderer.setSize(innerWidth, innerHeight, false);
    for (const camera of [this.camera, this.followCamera, this.inspectionCamera]) { camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); }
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

  /** Build the world for a server map. `campus` is the Kufa geometry for the kufa map. */
  build(data, goal, campus = null) {
    disposeGroup(this.world); disposeGroup(this.route);
    this.data = data;
    this.geometry = worldGeometry(data);
    this.positions = this.geometry.positions;
    this.realScale = this.geometry.realScale;
    this.markers = new Map(); this.mapMarkers = new Map(); this.districts = []; this.flags = [];
    this.campusFocus = null;
    if (campus) this.buildCampusWorld(campus);
    else this.buildGraphWorld(data);
    for (const [city, center] of Object.entries(this.positions)) {
      if (!campus) {
        const texture = signTexture([city, data.id === 'grid' ? 'GRID DISTRICT' : 'CITY CENTRE'], { width: 512, height: 128 });
        const marker = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, depthWrite: false }));
        marker.position.set(center.x, 16, center.z); marker.scale.set(22, 5.5, 1);
        this.world.add(marker); this.markers.set(city, marker);
      }
      const mapLabel = new THREE.Sprite(new THREE.SpriteMaterial({ map: signTexture([city], { width: 768, height: 112 }), depthTest: false, depthWrite: false, fog: false }));
      mapLabel.position.set(center.x, 30, center.z); mapLabel.renderOrder = 5; mapLabel.visible = false;
      this.world.add(mapLabel); this.mapMarkers.set(city, mapLabel);
    }
    const beaconMat = new THREE.MeshBasicMaterial({ color: '#ebbc72', transparent: true, opacity: .12, depthWrite: false });
    this.beacon = new THREE.Mesh(new THREE.CylinderGeometry(.65, .65, 44, 12), beaconMat); this.world.add(this.beacon);
    this.scene.fog = this.realScale ? this.desertHaze : this.atmosphere;
    this.hood.position.y = this.realScale ? .78 : 0;
    // The desert campus is far brighter than the green Romanian valleys.
    this.renderer.toneMappingExposure = this.realScale ? .8 : 1.05;
    this.sun.intensity = this.realScale ? 2.35 : 2.8;
    this.hemisphere.intensity = this.realScale ? 1.15 : 1.65;
    this.sky.material.uniforms.horizon.value.set(this.realScale ? '#d4d6cc' : '#b3c9d4');
    this.hemisphere.groundColor.set(this.realScale ? '#8a7a5c' : '#43503b');
    this.setDestination(goal);
    this.shadowCenter.set(10000, 0, 0);
    this.follow.ready = false;
    if (this.mode === 'campus' && !this.campusFocus) this.setView('map');
  }

  buildCampusWorld(campus) {
    const group = buildKufaCampus(campus, this.data, this.materials, this.seal, this.campusMaterials);
    this.world.add(group);
    this.collision = group.userData.collision;
    this.flags = group.userData.flags;
    this.minimap = group.userData.minimap;
    this.campusFocus = group.userData.csmath;
  }

  buildGraphWorld(data) {
    this.plan = districtPlan(data);
    this.minimap = null;
    const m = this.materials;
    this.buildTerrain(); this.buildRoads();
    for (const [city, center] of Object.entries(this.positions)) {
      const district = buildDistrict(this.plan.buildings.filter(b => b.city === city), m);
      district.userData.center = center; this.districts.push(district); this.world.add(district);
    }
    this.collision = new CollisionWorld(24);
    this.collision.bounds = { minX: -560, maxX: 560, minZ: -560, maxZ: 560 };
    for (const b of this.plan.buildings) this.collision.addBox(b.x, b.z, b.width + .4, b.depth + .4, b.yaw);
    this.buildVegetation();
  }

  buildTerrain() {
    const geo = new THREE.PlaneGeometry(6000, 6000, 192, 192); geo.rotateX(-Math.PI / 2);
    const p = geo.attributes.position, colors = [];
    const low = new THREE.Color('#c4d1ae'), high = new THREE.Color('#a7b5ad');
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), z = p.getZ(i);
      const edge = Math.max(Math.abs(x), Math.abs(z));
      const rise = THREE.MathUtils.smoothstep(edge, 580, 1000);
      const hills = 65 + 80 * Math.sin(x * .008) * Math.cos(z * .006) + 42 * Math.sin(z * .016 + x * .004);
      const y = Math.max(0, hills) * rise - .16;
      p.setY(i, y); const c = low.clone().lerp(high, Math.min(1, y / 140)); colors.push(c.r, c.g, c.b);
    }
    geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3)); geo.computeVertexNormals();
    const land = new THREE.Mesh(geo, this.materials.terrainGrass); land.receiveShadow = true; this.world.add(land);
  }

  buildRoads() {
    const m = this.materials, roads = this.plan.roads;
    const asphalt = new MeshBatch(this.world, m.asphalt), pavement = new MeshBatch(this.world, m.paving);
    const curb = new MeshBatch(this.world, m.concrete), paint = new MeshBatch(this.world, m.white);
    const metal = new MeshBatch(this.world, m.metal), lights = new MeshBatch(this.world, m.lamp);
    const poles = new MeshBatch(this.world, m.metal, new THREE.CylinderGeometry(.1, .16, 1, 8));
    const along = (batch, a, b, width, y, height = .02) => batch.add((a.x + b.x) / 2, y, (a.z + b.z) / 2, width, height, distance(a, b), Math.atan2(b.x - a.x, b.z - a.z));
    for (const road of roads) {
      const p = road.start, q = road.end, len = distance(p, q), dx = (q.x - p.x) / len, dz = (q.z - p.z) / len;
      along(asphalt, p, q, 18, .025, .1);
      const at = (d, side = 0) => ({ x: p.x + dx * d + dz * side, z: p.z + dz * d - dx * side });
      for (const side of [-1, 1]) {
        along(paint, at(16, side * 8.35), at(len - 16, side * 8.35), .16, .085);
        along(pavement, at(17, side * 11), at(len - 17, side * 11), 3.5, .14, .28);
        along(curb, at(17, side * 9.2), at(len - 17, side * 9.2), .3, .2, .4);
        for (let d = 33; d < len - 25; d += 52) {
          const loc = at(d, side * 12.8);
          if (clearance(loc, roads) < 10.5) continue;
          poles.add(loc.x, 4.4, loc.z, 1, 8.8, 1);
          const arm = at(d, side * 11.7);
          metal.add(arm.x, 8.7, arm.z, 2.5, .15, .15, Math.atan2(dx, dz));
          const lamp = at(d, side * 10.7);
          lights.add(lamp.x, 8.61, lamp.z, 1.2, .13, .5, Math.atan2(dx, dz));
        }
      }
      for (let d = 18; d < len - 18; d += 11) along(paint, at(d), at(Math.min(d + 3.8, len - 17)), .2, .088);
      // Zebra crossings are set back from each junction, keeping every exit open.
      for (const d of [18, len - 18]) for (let stripe = -7; stripe < 8; stripe += 2) {
        const loc = at(d, stripe); paint.add(loc.x, .09, loc.z, 1.05, .018, 3, Math.atan2(dx, dz));
      }
    }
    for (const center of Object.values(this.positions)) {
      const junction = new THREE.Mesh(new THREE.CircleGeometry(JUNCTION_RADIUS, 48), m.asphalt);
      junction.rotation.x = -Math.PI / 2; junction.position.set(center.x, .081, center.z); junction.receiveShadow = true; this.world.add(junction);
    }
    asphalt.flush(false); pavement.flush(false); curb.flush(false); paint.flush(false);
    metal.flush(); lights.flush(false); poles.flush();
  }

  buildVegetation() {
    const m = this.materials, random = seededRandom(311), roads = this.plan.roads;
    const locations = [];
    const clear = p => clearance(p, roads) > 16 && !this.plan.buildings.some(b => distance(p, b) < b.footprint + 3);
    for (const road of roads) {
      const len = distance(road.start, road.end), dx = (road.end.x - road.start.x) / len, dz = (road.end.z - road.start.z) / len;
      for (let d = 28; d < len - 28; d += 29) for (const side of [-1, 1]) {
        const p = { x: road.start.x + dx * d + dz * side * 19, z: road.start.z + dz * d - dx * side * 19 };
        if (clear(p)) locations.push({ ...p, size: 7 + random() * 4 });
      }
    }
    for (let i = 0; i < 1200; i++) {
      const p = { x: (random() - .5) * 1400, z: (random() - .5) * 1400 };
      if (clear(p) && clearance(p, roads) > 27) locations.push({ ...p, size: 7 + random() * 8 });
    }
    const trunks = new MeshBatch(this.world, m.trunk, new THREE.CylinderGeometry(.3, .55, 1, 7));
    const crowns = new MeshBatch(this.world, m.leaves, new THREE.IcosahedronGeometry(1, 1));
    for (const p of locations) {
      const h = p.size, color = ['#81915f', '#537548', '#73865b', '#627a4b'][Math.floor(random() * 4)];
      trunks.add(p.x, h * .3, p.z, 1, h * .6, 1);
      crowns.add(p.x, h * .84, p.z, h * .29, h * .29, h * .28, random() * 6, color);
      for (let branch = 0; branch < 6; branch++) {
        const angle = branch * Math.PI / 3 + random() * .4, spread = h * (.16 + random() * .08);
        crowns.add(p.x + Math.cos(angle) * spread, h * (.6 + random() * .16), p.z + Math.sin(angle) * spread, h * .23, h * (.22 + random() * .08), h * .23, random() * 6, color);
      }
      this.collision.addCircle(p.x, p.z, .55, 8);
    }
    trunks.flush(); crowns.flush();
  }

  setDestination(goal) {
    this.goal = goal; const dest = this.positions[goal];
    this.beacon.position.set(dest.x, 22, dest.z);
    this.markers.forEach((marker, city) => marker.material.color.set(city === goal ? '#ffe2a4' : '#ffffff'));
    this.mapMarkers.forEach((marker, city) => marker.material.color.set(city === goal ? '#ffe2a4' : '#ffffff'));
  }

  strip(a, b, width, y, mat, group = this.route) {
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, distance(a, b)), mat);
    mesh.rotation.set(-Math.PI / 2, 0, Math.atan2(b.x - a.x, b.z - a.z));
    mesh.position.set((a.x + b.x) / 2, y, (a.z + b.z) / 2); group.add(mesh); return mesh;
  }

  setRoute(path, color = '#a3eed1') {
    disposeGroup(this.route);
    const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: .9, depthWrite: false, toneMapped: false });
    const spacing = this.realScale ? 14 : 25;
    for (let i = 0; i < path.length - 1; i++) {
      const road = this.geometry.roads.get(`${path[i]}\u0000${path[i + 1]}`);
      if (!road) continue;
      const pts = road.points;
      for (let k = 1; k < pts.length; k++) {
        const line = this.strip(pts[k - 1], pts[k], this.realScale ? .3 : .38, .13, mat); line.userData.routeLine = true;
      }
      // Chevrons along the curve point toward the next junction.
      for (let s = spacing; s < road.length - 12; s += spacing) {
        const p = road.at(s), back = road.at(s - 2.1), dx = p.x - back.x, dz = p.z - back.z, len = Math.hypot(dx, dz) || 1;
        for (const side of [-1, 1]) this.strip({ x: back.x + dz / len * side * 1.3, z: back.z - dx / len * side * 1.3 }, p, .28, .14, mat);
      }
    }
    if (path.length < 2) mat.dispose();
  }

  setView(mode) {
    if (mode === 'campus' && !this.campusFocus) mode = 'map';
    this.mode = mode;
    if (mode === 'campus') {
      const f = this.campusFocus;
      this.orbit.target.set(f.x, 6, f.z);
      // Open on the main entrance arm, looking across the forecourt.
      this.orbit.radius = 150; this.orbit.angle = f.armAngle + Math.PI / 2 + .55; this.orbit.elevation = .42;
    } else if (mode === 'map') {
      const points = Object.values(this.positions), bounds = new THREE.Box3().setFromPoints(points.map(p => new THREE.Vector3(p.x, 0, p.z)));
      bounds.getCenter(this.orbit.target);
      // The campus runs NNW–SSE; turn it across the wide screen.
      this.orbit.radius = 1000; this.orbit.angle = this.realScale ? 1.9 : -.35; this.orbit.elevation = this.realScale ? 1.0 : 1.1;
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
    this.scene.fog = mode === 'map' ? null : this.realScale ? this.desertHaze : this.atmosphere;
    this.shadowCenter.x = 10000;
    this.follow.ready = false;
  }

  /** Point the follow camera behind a heading (used when leaving or entering the car). */
  alignFollow(yaw) { this.follow.yaw = yaw; this.follow.ready = false; }

  render(car, time, state = {}) {
    const { onFoot = false, walker = null, braking = false, dt = 1 / 60 } = state;
    this.onFoot = onFoot;
    const overview = this.mode !== 'drive';
    const cockpit = !overview && !onFoot && this.cameraMode === 'cockpit';
    updateCar(this.carModel, car, dt, braking);
    this.carModel.visible = !cockpit;
    this.person.visible = onFoot && !!walker;
    if (walker) updatePerson(this.person, walker, time);
    this.hood.visible = cockpit;

    const vibration = Math.sin(time * .012) * Math.min(Math.abs(car.speed) / 30, 1) * .012;
    this.camera.position.set(car.x, (this.realScale ? 1.25 : 2.65) + vibration, car.z);
    this.camera.rotation.set(-.13, car.yaw, -car.steer * Math.abs(car.speed) * .0006, 'YXZ');
    const { target, radius, angle, elevation } = this.orbit;
    this.inspectionCamera.position.set(target.x + Math.sin(angle) * Math.cos(elevation) * radius, target.y + Math.sin(elevation) * radius, target.z + Math.cos(angle) * Math.cos(elevation) * radius);
    this.inspectionCamera.lookAt(target);
    if (!overview && !cockpit) this.updateFollow(car, walker, onFoot, dt);
    const camera = overview ? this.inspectionCamera : cockpit ? this.camera : this.followCamera;
    this.sky.position.copy(camera.position);
    const subject = onFoot && walker ? walker : car;
    const focus = overview ? target : new THREE.Vector3(subject.x, 0, subject.z);
    if (this.shadowCenter.distanceTo(focus) > 8) {
      this.shadowCenter.copy(focus);
      this.sun.position.set(focus.x - 100, 170, focus.z - 80); this.sun.target.position.set(focus.x, 0, focus.z);
      this.sun.target.updateMatrixWorld(); this.renderer.shadowMap.needsUpdate = true;
    }
    for (const group of this.districts) group.visible = overview || distance(subject, group.userData.center) < 480;
    this.markers.forEach((marker, city) => {
      const d = distance(subject, this.positions[city]); marker.visible = this.mode === 'drive' && d < 500 && d > 18;
    });
    this.mapMarkers.forEach((marker, city) => {
      // On the campus only gates, colleges and the destination are labelled.
      marker.visible = this.mode === 'map' && (!this.realScale || city === this.goal || !/\(|Road near|Roundabout/.test(city));
      const size = camera.position.distanceTo(marker.position) * (this.data.id === 'grid' ? .065 : this.realScale ? .055 : .10);
      marker.scale.set(size * 1.5, size * 112 / 512, 1);
    });
    this.route.children.forEach(mesh => {
      mesh.scale.x = this.mode === 'map' && mesh.userData.routeLine ? (this.realScale ? 30 : 14) : 1;
      mesh.visible = this.mode !== 'map' || !!mesh.userData.routeLine;
    });
    this.beacon.visible = this.mode !== 'campus';
    this.beacon.scale.y = this.realScale ? 1.6 : 1;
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
    this.person.visible = this.person.visible && camera.position.distanceTo(targetPoint) > .9;
  }
}

const tmp = new THREE.Vector3();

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
