import * as THREE from './vendor/three.module.min.js';
import { CHUNK, CHUNK_SPAN } from './materials.mjs';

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

  /** Ground skirt around a footprint (v = 0 at the wall, 1 at `width` outward). */
  skirt(points, width, y = .075) {
    const normals = outwardNormals(points), n = [0, 1, 0];
    points.forEach((a, i) => {
      const b = points[(i + 1) % points.length], o = normals[i];
      if (Math.hypot(b.x - a.x, b.z - a.z) < .05) return;
      const A = [a.x, y, a.z], B = [b.x, y, b.z], C = [b.x + o.x * width, y, b.z + o.z * width], D = [a.x + o.x * width, y, a.z + o.z * width];
      const up = (B[2] - A[2]) * (C[0] - A[0]) - (B[0] - A[0]) * (C[2] - A[2]) > 0;
      const tri = up ? [[A, 0], [B, 0], [C, 1], [A, 0], [C, 1], [D, 1]] : [[A, 0], [C, 1], [B, 0], [A, 0], [D, 1], [C, 1]];
      for (const [p, v] of tri) this.vertex(p, n, [0, v]);
    });
  }

  get empty() { return !this.position.length; }

  /**
   * One mesh, or for campus-wide collections a group of spatial chunks (split by
   * triangle centroid) so frustum culling skips areas out of view.
   */
  mesh(material, { cast = true, receive = true } = {}) {
    const triangles = this.position.length / 9;
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (let i = 0; i < this.position.length; i += 3) {
      minX = Math.min(minX, this.position[i]); maxX = Math.max(maxX, this.position[i]);
      minZ = Math.min(minZ, this.position[i + 2]); maxZ = Math.max(maxZ, this.position[i + 2]);
    }
    const build = indices => {
      const take = (source, size) => {
        if (!source) return null;
        const out = new Float32Array(indices.length * 3 * size);
        indices.forEach((t, j) => out.set(source.slice(t * 3 * size, (t + 1) * 3 * size), j * 3 * size));
        return out;
      };
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.BufferAttribute(take(this.position, 3), 3));
      geometry.setAttribute('normal', new THREE.BufferAttribute(take(this.normal, 3), 3));
      geometry.setAttribute('uv', new THREE.BufferAttribute(take(this.uv, 2), 2));
      if (this.color) geometry.setAttribute('color', new THREE.BufferAttribute(take(this.color, 3), 3));
      geometry.computeBoundingSphere();
      const mesh = new THREE.Mesh(geometry, material);
      mesh.castShadow = cast; mesh.receiveShadow = receive;
      return mesh;
    };
    if (Math.max(maxX - minX, maxZ - minZ) <= CHUNK_SPAN) return build([...Array(triangles).keys()]);
    const buckets = new Map();
    for (let t = 0; t < triangles; t++) {
      const o = t * 9, cx = (this.position[o] + this.position[o + 3] + this.position[o + 6]) / 3, cz = (this.position[o + 2] + this.position[o + 5] + this.position[o + 8]) / 3;
      const key = `${Math.floor(cx / CHUNK)}:${Math.floor(cz / CHUNK)}`;
      if (!buckets.has(key)) buckets.set(key, []);
      buckets.get(key).push(t);
    }
    const group = new THREE.Group();
    for (const indices of buckets.values()) group.add(build(indices));
    return group;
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

/** Merge transformed geometries into one non-indexed geometry (position + normal + uv). */
export function mergeGeometries(parts) {
  const position = [], normal = [], uv = [];
  for (const { geometry, matrix } of parts) {
    const g = geometry.index ? geometry.toNonIndexed() : geometry.clone();
    if (matrix) g.applyMatrix4(matrix);
    position.push(...g.attributes.position.array); normal.push(...g.attributes.normal.array);
    uv.push(...(g.attributes.uv ? g.attributes.uv.array : new Float32Array(g.attributes.position.count * 2)));
    g.dispose();
  }
  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  merged.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
  merged.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  return merged;
}

/** Grow a footprint outward by `d` metres (mitred corners, clamped on sharp angles). */
export function inflate(points, d) {
  const normals = outwardNormals(points);
  return points.map((p, i) => {
    const a = normals[(i - 1 + points.length) % points.length], b = normals[i];
    let mx = a.x + b.x, mz = a.z + b.z;
    const len = Math.hypot(mx, mz) || 1; mx /= len; mz /= len;
    const scale = d / Math.max(.35, mx * b.x + mz * b.z);
    return { x: p.x + mx * scale, z: p.z + mz * scale };
  });
}

/** A low gable roof over a rectangular footprint: ridge along the long axis, gable ends closed. */
export function gableRoof(collector, points, eave, rise) {
  if (points.length !== 4) { collector.cap(points, eave); return; }
  const [a, b, c, d] = points;
  const long = Math.hypot(b.x - a.x, b.z - a.z) >= Math.hypot(c.x - b.x, c.z - b.z);
  // Short edges are p0→p1 and p2→p3; the ridge joins their raised midpoints.
  const [p0, p1, p2, p3] = long ? [b, c, d, a] : [a, b, c, d];
  const m1 = { x: (p0.x + p1.x) / 2, z: (p0.z + p1.z) / 2 }, m2 = { x: (p2.x + p3.x) / 2, z: (p2.z + p3.z) / 2 };
  const V = (p, y) => [p.x, y, p.z];
  const face = (A, B, C) => {
    const u = [B[0] - A[0], B[1] - A[1], B[2] - A[2]], v = [C[0] - A[0], C[1] - A[1], C[2] - A[2]];
    let n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const centre = { x: (a.x + b.x + c.x + d.x) / 4, z: (a.z + b.z + c.z + d.z) / 4 };
    const mid = [(A[0] + B[0] + C[0]) / 3, (A[2] + B[2] + C[2]) / 3];
    const outward = Math.abs(n[1]) > .01 ? n[1] > 0 : (n[0] * (mid[0] - centre.x) + n[2] * (mid[1] - centre.z)) > 0;
    if (!outward) { [B, C] = [C, B]; n = n.map(k => -k); }
    const len = Math.hypot(...n) || 1; n = n.map(k => k / len);
    for (const P of [A, B, C]) collector.vertex(P, n, [P[0] / 4, P[2] / 4]);
  };
  const r1 = V(m1, eave + rise), r2 = V(m2, eave + rise);
  // Sloped planes over the long sides p1→p2 and p3→p0, and the two gable triangles.
  face(V(p1, eave), V(p2, eave), r2); face(V(p1, eave), r2, r1);
  face(V(p3, eave), V(p0, eave), r1); face(V(p3, eave), r1, r2);
  face(V(p0, eave), V(p1, eave), r1); face(V(p2, eave), V(p3, eave), r2);
}
