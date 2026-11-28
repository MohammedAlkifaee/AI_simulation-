import * as THREE from './vendor/three.module.min.js';
import { distance, worldGeometry } from './physics.mjs';
import { createMaterials, signTexture } from './materials.mjs';
import { createCar, createPerson, updateCar, updatePerson } from './actors.mjs';
import { createCampusMaterials } from './campus-materials.mjs';
import { buildKufaCampus } from './kufa-campus.mjs';
import { CampusLife } from './campus-life.mjs';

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
    this.inspectionCamera = new THREE.PerspectiveCamera(50, 1, 1, 5200);
    // Sky light from above, warm bounce from the sand below.
    this.hemisphere = new THREE.HemisphereLight('#cfe0ef', '#a48a63', 1.05);
    this.scene.add(this.hemisphere);
    // Najaf is at 32° N: the afternoon sun stands high in the south-west.
    this.sunOffset = new THREE.Vector3(-95, 165, 125);
    this.sun = new THREE.DirectionalLight('#fff0d6', 3.4);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    Object.assign(this.sun.shadow.camera, { left: -120, right: 120, top: 120, bottom: -120, near: 1, far: 600 });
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
      const [min, max] = this.mode === 'campus' ? [40, 420] : [180, 4200];
      this.orbit.radius = THREE.MathUtils.clamp(this.orbit.radius * Math.exp(event.deltaY * .001), min, max);
    }, { passive: false });
  }

  get thirdPerson() { return this.onFoot || this.cameraMode === 'chase'; }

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
    this.life = new CampusLife(group, campus, this.geometry, this.collision);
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

  setRoute(path, color = '#a3eed1') {
    disposeGroup(this.route);
    const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: .9, depthWrite: false, toneMapped: false });
    const spacing = 14;
    for (let i = 0; i < path.length - 1; i++) {
      const road = this.geometry.roads.get(`${path[i]}\u0000${path[i + 1]}`);
      if (!road) continue;
      const pts = road.points;
      for (let k = 1; k < pts.length; k++) {
        const line = this.strip(pts[k - 1], pts[k], .3, .13, mat); line.userData.routeLine = true;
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
    this.life?.update(dt, onFoot && walker ? walker : car, car, walker, onFoot);
    this.hood.visible = cockpit;

    const vibration = Math.sin(time * .012) * Math.min(Math.abs(car.speed) / 30, 1) * .012;
    this.camera.position.set(car.x, 1.25 + vibration, car.z);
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
      this.sun.position.copy(focus).add(this.sunOffset); this.sun.target.position.set(focus.x, 0, focus.z);
      this.sun.target.updateMatrixWorld(); this.renderer.shadowMap.needsUpdate = true;
    }
    this.mapMarkers.forEach(marker => {
      marker.visible = this.mode === 'map';
      const size = camera.position.distanceTo(marker.position) * .05;
      marker.scale.set(size * 2, size * 112 / 512, 1);
    });
    this.route.children.forEach(mesh => {
      mesh.scale.x = this.mode === 'map' && mesh.userData.routeLine ? 30 : 1;
      mesh.visible = this.mode !== 'map' || !!mesh.userData.routeLine;
    });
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
