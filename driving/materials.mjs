import * as THREE from './vendor/three.module.min.js';

/** Deterministic pseudo-random numbers, so the campus is identical on every load. */
export function seededRandom(seed = 51) {
  return () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
}

export function canvasTexture(width, height, draw) {
  const canvas = document.createElement('canvas'); canvas.width = width; canvas.height = height;
  draw(canvas.getContext('2d'), width, height);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function surface(kind) {
  const random = seededRandom(43);
  return canvasTexture(512, 512, (ctx, w, h) => {
    const base = { asphalt: '#343a3e', grass: '#66794d', stone: '#c9c5b7', brick: '#b6a084', plaster: '#dedbd0', roof: '#815445' }[kind];
    ctx.fillStyle = base; ctx.fillRect(0, 0, w, h);
    const count = kind === 'grass' ? 32000 : 18000;
    for (let i = 0; i < count; i++) {
      ctx.fillStyle = random() > .5 ? `rgba(255,255,235,${random() * .1})` : `rgba(15,20,15,${random() * .13})`;
      ctx.fillRect(random() * w, random() * h, 1 + random() * 3, kind === 'grass' ? 2 + random() * 6 : 1 + random() * 2);
    }
    if (kind === 'brick' || kind === 'roof' || kind === 'stone') {
      const row = kind === 'brick' ? 32 : kind === 'roof' ? 52 : 128;
      const col = kind === 'brick' ? 100 : kind === 'roof' ? 42 : 128;
      ctx.lineWidth = kind === 'stone' ? 2 : 3;
      ctx.strokeStyle = kind === 'brick' ? '#c9bc9e' : kind === 'roof' ? '#623e35' : '#9e9f95';
      for (let y = 0, i = 0; y <= h; y += row, i++) {
        ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke();
        for (let x = -(i % 2) * col / 2; x < w; x += col) {
          ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x, y + row); ctx.stroke();
        }
      }
    }
    if (kind === 'asphalt') {
      ctx.strokeStyle = '#222a2d30'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(0, 170); ctx.lineTo(170, 186); ctx.lineTo(250, 176); ctx.lineTo(512, 202); ctx.stroke();
    }
  });
}

// Project repeating materials in world coordinates: bricks and paving keep their
// physical scale on differently sized, rotated, and instanced buildings.
export function tiledMaterial(texture, tileSize, options = {}, bump = null, bumpStrength = .9) {
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.anisotropy = 8;
  if (bump) { bump.wrapS = bump.wrapT = THREE.RepeatWrapping; bump.colorSpace = THREE.NoColorSpace; }
  const material = new THREE.MeshStandardMaterial({ map: texture, roughness: .9, ...options });
  material.onBeforeCompile = shader => {
    shader.uniforms.worldTileSize = { value: tileSize };
    if (bump) {
      // World-space bump mapping: perturb the normal by the height gradient along
      // the same projection axes used for the colour, so bricks show real relief.
      shader.uniforms.bumpTexture = { value: bump };
      shader.uniforms.bumpStrength = { value: bumpStrength };
      shader.fragmentShader = shader.fragmentShader.replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        {
          vec3 bAxis = abs(normalize(textureNormal));
          vec2 bUV; vec3 tu, tv;
          if (bAxis.y > .65) { bUV = texturePosition.xz; tu = vec3(1., 0., 0.); tv = vec3(0., 0., 1.); }
          else if (bAxis.x > bAxis.z) { bUV = texturePosition.zy; tu = vec3(0., 0., 1.); tv = vec3(0., 1., 0.); }
          else { bUV = texturePosition.xy; tu = vec3(1., 0., 0.); tv = vec3(0., 1., 0.); }
          bUV /= worldTileSize;
          float e = 1.5 / 512.;
          float h0 = texture2D(bumpTexture, bUV).r;
          float hu = texture2D(bumpTexture, bUV + vec2(e, 0.)).r, hv = texture2D(bumpTexture, bUV + vec2(0., e)).r;
          vec3 slope = (tu * (h0 - hu) + tv * (h0 - hv)) * bumpStrength;
          normal = normalize(normal + (viewMatrix * vec4(slope, 0.)).xyz);
        }`);
      shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nuniform sampler2D bumpTexture; uniform float bumpStrength;');
    }
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 texturePosition; varying vec3 textureNormal;');
    shader.vertexShader = shader.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      vec4 textureVertex = vec4(transformed, 1.0);
      vec3 textureLocalNormal = normal;
      #ifdef USE_INSTANCING
        textureVertex = instanceMatrix * textureVertex;
        textureLocalNormal = mat3(instanceMatrix) * textureLocalNormal;
      #endif
      texturePosition = (modelMatrix * textureVertex).xyz;
      textureNormal = normalize(mat3(modelMatrix) * textureLocalNormal);
    `);
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 texturePosition; varying vec3 textureNormal; uniform float worldTileSize;');
    shader.fragmentShader = shader.fragmentShader.replace('#include <map_fragment>', `
      vec3 axis = abs(normalize(textureNormal));
      vec2 surfaceUV = axis.y > .65 ? texturePosition.xz : (axis.x > axis.z ? texturePosition.zy : texturePosition.xy);
      diffuseColor *= texture2D(map, surfaceUV / worldTileSize);
    `);
  };
  material.customProgramCacheKey = () => bump ? 'world-surface-bump-v1' : 'world-surface-v1';
  material.userData.persistent = true;
  return material;
}

export function createMaterials(renderer) {
  const std = (color, other = {}) => {
    const m = new THREE.MeshStandardMaterial({ color, roughness: .75, ...other }); m.userData.persistent = true; return m;
  };
  const mats = {
    asphalt: tiledMaterial(surface('asphalt'), 7),
    grass: tiledMaterial(surface('grass'), 8),
    terrainGrass: tiledMaterial(surface('grass'), 8, { vertexColors: true }),
    paving: tiledMaterial(surface('stone'), 6),
    brick: tiledMaterial(surface('brick'), 5),
    plaster: tiledMaterial(surface('plaster'), 5),
    roof: tiledMaterial(surface('roof'), 5),
    concrete: std('#aeb3ad'), stone: std('#eee6d2'), darkStone: std('#595f5b'),
    metal: std('#3f4a4e', { metalness: .75, roughness: .32 }),
    frame: std('#c5c4ae', { metalness: .55, roughness: .4 }),
    gold: std('#bd9853', { metalness: .72, roughness: .3 }),
    glass: std('#426c83', { metalness: .78, roughness: .18, envMapIntensity: 1.5 }),
    blueGlass: std('#194d78', { metalness: .62, roughness: .14, envMapIntensity: 1.6 }),
    darkGlass: std('#203942', { metalness: .65, roughness: .24 }),
    white: std('#e9e6d5'), yellow: std('#e2bd65'), green: std('#234b37'),
    leaves: std('#c0c7ab'), trunk: std('#655039'), hedge: std('#385a33'),
    red: std('#8e4034'), flowers: std('#c48172'), lamp: std('#ffdf9c', { emissive: '#ffcf7e', emissiveIntensity: 1 }),
    water: std('#477e87', { metalness: .4, roughness: .14 }),
    facade: ['#f0dfbf', '#c9b6a0', '#bfc7c3', '#dec5ac', '#b8bec0'].map(color => std(color)),
  };
  // Reflection environment: Najaf's dusty sky, the afternoon sun, a soft band of
  // low buildings on the horizon and sun-bleached sand below.
  const env = canvasTexture(1024, 512, (ctx, w, h) => {
    const gradient = ctx.createLinearGradient(0, 0, 0, h);
    gradient.addColorStop(0, '#5f8fbe'); gradient.addColorStop(.3, '#a9c3d6'); gradient.addColorStop(.47, '#dcd8cb');
    gradient.addColorStop(.5, '#c9b998'); gradient.addColorStop(.62, '#b39c75'); gradient.addColorStop(1, '#8a7656');
    ctx.fillStyle = gradient; ctx.fillRect(0, 0, w, h);
    const sun = ctx.createRadialGradient(w * .62, h * .2, 2, w * .62, h * .2, 70);
    sun.addColorStop(0, '#fffaf0'); sun.addColorStop(.2, '#fff3d8cc'); sun.addColorStop(1, '#fff3d800');
    ctx.fillStyle = sun; ctx.fillRect(0, 0, w, h);
    const skyline = ctx.createLinearGradient(0, h / 2 - 14, 0, h / 2);
    skyline.addColorStop(0, 'rgba(196,184,158,0)'); skyline.addColorStop(1, 'rgba(196,184,158,.9)');
    ctx.fillStyle = skyline; ctx.fillRect(0, h / 2 - 14, w, 14);
  });
  env.mapping = THREE.EquirectangularReflectionMapping;
  const pmrem = new THREE.PMREMGenerator(renderer);
  mats.environment = pmrem.fromEquirectangular(env);
  pmrem.dispose(); env.dispose();
  return mats;
}

export class MeshBatch {
  /** `options.chunk` sets the spatial chunk size; `options.lod` hides chunks beyond that distance. */
  constructor(group, material, geometry = new THREE.BoxGeometry(1, 1, 1), options = {}) {
    this.group = group; this.material = material; this.geometry = geometry; this.items = [];
    this.chunk = options.chunk || CHUNK; this.lod = options.lod || 0;
  }
  add(x, y, z, sx, sy, sz, yaw = 0, color) {
    this.items.push({ x, y, z, sx, sy, sz, yaw, color });
  }
  flush(castShadow = true) {
    if (!this.items.length) { this.geometry.dispose(); return null; }
    // Campus-wide batches are split into spatial chunks so off-screen areas
    // (and shadow casters outside the sun's view) are culled.
    const xs = this.items.map(i => i.x), zs = this.items.map(i => i.z);
    const span = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...zs) - Math.min(...zs));
    const buckets = new Map();
    for (const item of this.items) {
      const key = span > CHUNK_SPAN ? `${Math.floor(item.x / this.chunk)}:${Math.floor(item.z / this.chunk)}` : '0';
      if (!buckets.has(key)) buckets.set(key, []);
      buckets.get(key).push(item);
    }
    const dummy = new THREE.Object3D();
    let first = null;
    for (const items of buckets.values()) {
      const mesh = new THREE.InstancedMesh(this.geometry, this.material, items.length);
      items.forEach((item, i) => {
        dummy.position.set(item.x, item.y, item.z); dummy.scale.set(item.sx, item.sy, item.sz); dummy.rotation.set(0, item.yaw, 0); dummy.updateMatrix();
        mesh.setMatrixAt(i, dummy.matrix);
        if (item.color) mesh.setColorAt(i, new THREE.Color(item.color));
      });
      // Thin panes (glass) skip receiving shadows: it only produces acne stripes.
      mesh.castShadow = castShadow; mesh.receiveShadow = !this.material.userData.noShadowReceive;
      mesh.computeBoundingSphere(); this.group.add(mesh);
      if (this.lod) mesh.userData.lod = this.lod;
      first ||= mesh;
    }
    return first;
  }
}

/** Chunk size and the extent above which batches are split, metres. */
export const CHUNK = 320, CHUNK_SPAN = 480;

export function box(group, material, x, y, z, width, height, depth, cast = true) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(width, height, depth), material);
  mesh.position.set(x, y, z); mesh.castShadow = cast; mesh.receiveShadow = true; group.add(mesh); return mesh;
}

export function signTexture(lines, { color = '#f1e9ce', background = '#1c3a35', width = 1024, height = 256 } = {}) {
  return canvasTexture(width, height, (ctx, w, h) => {
    ctx.fillStyle = background; ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#bda469'; ctx.lineWidth = 8; ctx.strokeRect(9, 9, w - 18, h - 18);
    ctx.fillStyle = color; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    lines.forEach((line, i) => { ctx.font = `${i === 0 ? 600 : 400} ${h / (lines.length + 1) * .95}px Arial, sans-serif`; ctx.fillText(line, w / 2, (i + 1) * h / (lines.length + 1), w * .90); });
  });
}

export function plaque(group, texture, x, y, z, width, height) {
  const material = new THREE.MeshStandardMaterial({ map: texture, roughness: .55, metalness: .1 });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, height), material);
  mesh.position.set(x, y, z); group.add(mesh); return mesh;
}
