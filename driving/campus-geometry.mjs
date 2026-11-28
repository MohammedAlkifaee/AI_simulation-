import * as THREE from './vendor/three.module.min.js';

// Geometry helpers for real-scale footprints: walls with facade UVs, roof caps,
// and a collector that merges thousands of faces into a single mesh per material.

export const FLOOR = 3.8;   // storey height, metres
export const BAY = 3.4;     // facade bay (one window) width, metres

export const toPoints = pts => pts.map(([x, z]) => ({ x, z }));

export function signedArea(points) {
  let area = 0;
  for (let i = 0; i < points.length; i++) {
    const a = points[i], b = points[(i + 1) % points.length];
    area += a.x * b.z - b.x * a.z;
  }
  return area / 2;
}

export function centroidOf(points) {
  let x = 0, z = 0;
  for (const p of points) { x += p.x; z += p.z; }
  return { x: x / points.length, z: z / points.length };
}

/** Outward unit normal of each edge i → i+1. */
export function outwardNormals(points) {
  const orientation = signedArea(points) > 0 ? 1 : -1;
  return points.map((a, i) => {
    const b = points[(i + 1) % points.length], dx = b.x - a.x, dz = b.z - a.z, length = Math.hypot(dx, dz) || 1;
    return { x: orientation * dz / length, z: -orientation * dx / length };
  });
}

export function insidePolygon(p, points) {
  let inside = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const a = points[i], b = points[j];
    if ((a.z > p.z) !== (b.z > p.z) && p.x < (b.x - a.x) * (p.z - a.z) / (b.z - a.z) + a.x) inside = !inside;
  }
  return inside;
}

export function polygonArea(points) { return Math.abs(signedArea(points)); }

export class Collector {
  constructor({ colors = false } = {}) {
    this.position = []; this.normal = []; this.uv = []; this.color = colors ? [] : null;
  }

  vertex(p, n, uv, color) {
    this.position.push(p[0], p[1], p[2]); this.normal.push(n[0], n[1], n[2]); this.uv.push(uv[0], uv[1]);
    if (this.color) this.color.push(color.r, color.g, color.b);
  }

  /** Vertical wall from p to q, facing `normal`; u/v ranges set the facade texture tiling. */
  wall(p, q, y0, y1, normal, u0, u1, v0, v1, color) {
    let a = p, b = q;
    if ((-(b.z - a.z)) * normal.x + (b.x - a.x) * normal.z < 0) { [a, b] = [b, a]; [u0, u1] = [u1, u0]; }
    const n = [normal.x, 0, normal.z];
    const A = [a.x, y0, a.z], B = [b.x, y0, b.z], C = [b.x, y1, b.z], D = [a.x, y1, a.z];
    this.vertex(A, n, [u0, v0], color); this.vertex(B, n, [u1, v0], color); this.vertex(C, n, [u1, v1], color);
    this.vertex(A, n, [u0, v0], color); this.vertex(C, n, [u1, v1], color); this.vertex(D, n, [u0, v1], color);
  }

  /** Every wall of a footprint, with u running continuously around the perimeter. */
  prism(points, y0, y1, { bay = BAY, floor = FLOOR, color, vOffset = 0 } = {}) {
    const normals = outwardNormals(points);
    let s = 0;
    for (let i = 0; i < points.length; i++) {
      const a = points[i], b = points[(i + 1) % points.length], length = Math.hypot(b.x - a.x, b.z - a.z);
      if (length < .05) continue;
      // Each edge starts on a whole bay so windows never wrap around corners.
      const u0 = Math.round(s / bay), u1 = u0 + length / bay;
      this.wall(a, b, y0, y1, normals[i], u0, u1, vOffset + y0 / floor, vOffset + y1 / floor, color);
      s = (u0 + Math.ceil(length / bay)) * bay;
    }
  }

  /** Horizontal polygon; faces up unless `down`. UVs are world metres / tile. */
  cap(points, y, { down = false, tile = 6, color } = {}) {
    let triangles;
    try {
      triangles = THREE.ShapeUtils.triangulateShape(points.map(p => new THREE.Vector2(p.x, p.z)), []);
    } catch { return; }
    const n = [0, down ? -1 : 1, 0];
    for (const [i, j, k] of triangles) {
      let a = points[i], b = points[j], c = points[k];
      const up = (b.z - a.z) * (c.x - a.x) - (b.x - a.x) * (c.z - a.z);
      if ((up < 0) !== down) [b, c] = [c, b];
      for (const p of [a, b, c]) this.vertex([p.x, y, p.z], n, [p.x / tile, p.z / tile], color);
    }
  }

  get empty() { return !this.position.length; }

  mesh(material, { cast = true, receive = true } = {}) {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(this.position, 3));
    geometry.setAttribute('normal', new THREE.Float32BufferAttribute(this.normal, 3));
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    if (this.color) geometry.setAttribute('color', new THREE.Float32BufferAttribute(this.color, 3));
    geometry.computeBoundingSphere();
    const mesh = new THREE.Mesh(geometry, material);
    mesh.castShadow = cast; mesh.receiveShadow = receive;
    return mesh;
  }
}

/** Random points inside a footprint, at least `margin` from its edges. */
export function scatterInside(points, count, random, margin = 1.5) {
  const xs = points.map(p => p.x), zs = points.map(p => p.z);
  const minX = Math.min(...xs), maxX = Math.max(...xs), minZ = Math.min(...zs), maxZ = Math.max(...zs);
  const result = [];
  for (let attempt = 0; attempt < count * 12 && result.length < count; attempt++) {
    const p = { x: minX + random() * (maxX - minX), z: minZ + random() * (maxZ - minZ) };
    if (!insidePolygon(p, points)) continue;
    let near = false;
    for (let i = 0; i < points.length && !near; i++) {
      const a = points[i], b = points[(i + 1) % points.length], dx = b.x - a.x, dz = b.z - a.z;
      const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.z - a.z) * dz) / (dx * dx + dz * dz || 1)));
      near = Math.hypot(p.x - a.x - t * dx, p.z - a.z - t * dz) < margin;
    }
    if (!near) result.push(p);
  }
  return result;
}
