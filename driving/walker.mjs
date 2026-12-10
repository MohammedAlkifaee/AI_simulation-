// On-foot movement: a capsule (circle in plan) that walks around obstacles.
// Obstacles are 2D segments with a thickness, indexed in a uniform grid so
// a real-scale campus with hundreds of buildings stays cheap to query.

export const PLAYER_RADIUS = 0.38;
export const WALK_SPEED = 2.1;
export const RUN_SPEED = 5.6;
export const ENTER_DISTANCE = 3.4;

export class CollisionWorld {
  constructor(cell = 24) {
    this.cell = cell;
    this.grid = new Map();
    this.segments = [];
    this.polygons = [];
    this.dynamic = [];
    this.bounds = null;
  }

  key(i, j) { return i * 73856093 ^ j * 19349663; }

  addSegment(a, b, thickness = 0.12, polygon = -1) {
    const s = { ax: a.x, az: a.z, bx: b.x, bz: b.z, t: thickness, polygon };
    const index = this.segments.push(s) - 1;
    const pad = thickness + 1;
    const i0 = Math.floor((Math.min(a.x, b.x) - pad) / this.cell), i1 = Math.floor((Math.max(a.x, b.x) + pad) / this.cell);
    const j0 = Math.floor((Math.min(a.z, b.z) - pad) / this.cell), j1 = Math.floor((Math.max(a.z, b.z) + pad) / this.cell);
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
      const k = this.key(i, j);
      if (!this.grid.has(k)) this.grid.set(k, []);
      this.grid.get(k).push(index);
    }
    return index;
  }

  /** A closed footprint: walls along each edge; standing inside is resolved outward. */
  addPolygon(points, thickness = 0.12) {
    if (points.length < 3) return;
    const polygon = this.polygons.push(points) - 1;
    for (let i = 0; i < points.length; i++) this.addSegment(points[i], points[(i + 1) % points.length], thickness, polygon);
  }

  /** An oriented rectangle, e.g. a building block or a pier. */
  addBox(x, z, width, depth, yaw = 0) {
    this.addPolygon(boxCorners(x, z, width, depth, yaw));
  }

  addPolyline(points, thickness = 0.15) {
    for (let i = 1; i < points.length; i++) this.addSegment(points[i - 1], points[i], thickness);
  }

  addCircle(x, z, radius, sides = 10) {
    const points = [];
    for (let i = 0; i < sides; i++) points.push({ x: x + Math.cos(i / sides * Math.PI * 2) * radius, z: z + Math.sin(i / sides * Math.PI * 2) * radius });
    this.addPolygon(points);
  }

  /** Moving obstacles (the parked car) are rebuilt every frame without the grid. */
  setDynamic(polygons) { this.dynamic = polygons; }

  nearby(x, z, radius) {
    const result = new Set();
    const i0 = Math.floor((x - radius) / this.cell), i1 = Math.floor((x + radius) / this.cell);
    const j0 = Math.floor((z - radius) / this.cell), j1 = Math.floor((z + radius) / this.cell);
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) for (const index of this.grid.get(this.key(i, j)) || []) result.add(index);
    return result;
  }

  /** Push a circle out of every wall it overlaps. Returns true if anything was hit. */
  resolve(p, radius = PLAYER_RADIUS) {
    let hit = false;
    const walls = [...this.nearby(p.x, p.z, radius + 2)].map(i => this.segments[i]);
    for (const polygon of this.dynamic) for (let i = 0; i < polygon.length; i++) {
      const a = polygon[i], b = polygon[(i + 1) % polygon.length];
      walls.push({ ax: a.x, az: a.z, bx: b.x, bz: b.z, t: 0.05, polygon: -2, points: polygon });
    }
    // Escape a footprint first, in case a teleport (exiting the car) lands inside one.
    const checked = new Set();
    for (const wall of walls) {
      const points = wall.polygon >= 0 ? this.polygons[wall.polygon] : wall.points;
      if (!points || checked.has(points)) continue;
      checked.add(points);
      if (pointInPolygon(p, points)) { pushToEdge(p, points, radius); hit = true; }
    }
    for (let pass = 0; pass < 3; pass++) {
      let moved = false;
      for (const s of walls) {
        const dx = s.bx - s.ax, dz = s.bz - s.az, length = dx * dx + dz * dz || 1;
        const t = Math.max(0, Math.min(1, ((p.x - s.ax) * dx + (p.z - s.az) * dz) / length));
        const cx = s.ax + t * dx, cz = s.az + t * dz;
        let nx = p.x - cx, nz = p.z - cz;
        const d = Math.hypot(nx, nz), limit = radius + s.t;
        if (d >= limit) continue;
        if (d < 1e-6) { nx = -dz; nz = dx; } // exactly on the wall: step out sideways
        const n = Math.hypot(nx, nz) || 1;
        p.x = cx + nx / n * limit; p.z = cz + nz / n * limit;
        moved = hit = true;
      }
      if (!moved) break;
    }
    if (this.bounds) {
      p.x = Math.max(this.bounds.minX, Math.min(this.bounds.maxX, p.x));
      p.z = Math.max(this.bounds.minZ, Math.min(this.bounds.maxZ, p.z));
    }
    return hit;
  }

  /**
   * Fraction (0–1) of the way from `a` to `b` before a wall is crossed. Used to
   * keep the third-person camera in front of buildings.
   */
  raycast(a, b, margin = 0.4) {
    let best = 1;
    const mid = { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 };
    const reach = Math.hypot(b.x - a.x, b.z - a.z) / 2 + 2;
    for (const index of this.nearby(mid.x, mid.z, reach)) {
      const s = this.segments[index];
      const t = intersect(a, b, s);
      if (t !== null) best = Math.min(best, t);
    }
    const length = Math.hypot(b.x - a.x, b.z - a.z) || 1;
    return Math.max(0, best - (best < 1 ? margin / length : 0));
  }
}

export class Walker {
  constructor(collision) {
    this.collision = collision;
    this.x = 0; this.z = 0; this.yaw = 0; this.speed = 0;
    this.phase = 0; this.moving = false;
  }

  place(x, z, yaw = this.yaw) {
    Object.assign(this, { x, z, yaw, speed: 0, moving: false });
    this.collision?.resolve(this);
  }

  /** Movement is relative to the camera; the character turns toward its direction of travel. */
  step(input, cameraYaw, dt) {
    dt = Math.min(dt, 0.1);
    const forward = Number(Boolean(input.forward)) - Number(Boolean(input.reverse));
    const strafe = Number(Boolean(input.right)) - Number(Boolean(input.left));
    let dx = -Math.sin(cameraYaw) * forward + Math.cos(cameraYaw) * strafe;
    let dz = -Math.cos(cameraYaw) * forward - Math.sin(cameraYaw) * strafe;
    const magnitude = Math.hypot(dx, dz);
    // `pace` (m/s) lets a companion match the leader's speed exactly.
    const target = magnitude ? (input.pace ?? (input.run ? RUN_SPEED : WALK_SPEED)) : 0;
    this.speed += (target - this.speed) * Math.min(1, dt * 10);
    this.moving = this.speed > 0.15;
    if (magnitude) {
      dx /= magnitude; dz /= magnitude;
      const desired = Math.atan2(-dx, -dz);
      const turn = Math.atan2(Math.sin(desired - this.yaw), Math.cos(desired - this.yaw));
      this.yaw += turn * Math.min(1, dt * 12);
      this.direction = { x: dx, z: dz };
    }
    if (this.moving && this.direction) {
      // Sub-steps keep a fast runner from tunnelling through thin walls.
      const distance = this.speed * dt, steps = Math.max(1, Math.ceil(distance / 0.2));
      for (let i = 0; i < steps; i++) {
        this.x += this.direction.x * distance / steps;
        this.z += this.direction.z * distance / steps;
        this.collision?.resolve(this);
      }
      this.phase += distance * (this.speed > 3.2 ? 2.2 : 2.9);
    }
    return this;
  }
}

export function boxCorners(x, z, width, depth, yaw = 0) {
  const c = Math.cos(yaw), s = Math.sin(yaw);
  return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([u, v]) => {
    const lx = u * width / 2, lz = v * depth / 2;
    // Matches three.js rotation.y: local x/z rotate into world x/z.
    return { x: x + c * lx + s * lz, z: z - s * lx + c * lz };
  });
}

/** The car's footprint, slightly padded, for walking around it and for the door check. */
export function carFootprint(car, length = 4.7, width = 1.95) {
  return boxCorners(car.x, car.z, width, length, car.yaw);
}

/** Where the driver steps out: beside the front-left door. */
export function driverDoor(car) {
  const left = { x: -Math.cos(car.yaw), z: Math.sin(car.yaw) };
  const forward = { x: -Math.sin(car.yaw), z: -Math.cos(car.yaw) };
  return { x: car.x + left.x * 1.75 + forward.x * 0.35, z: car.z + left.z * 1.75 + forward.z * 0.35 };
}

/** Where the front passenger steps out: beside the front-right door. */
export function passengerDoor(car) {
  const right = { x: Math.cos(car.yaw), z: -Math.sin(car.yaw) };
  const forward = { x: -Math.sin(car.yaw), z: -Math.cos(car.yaw) };
  return { x: car.x + right.x * 1.75 + forward.x * 0.35, z: car.z + right.z * 1.75 + forward.z * 0.35 };
}

export function canEnter(walker, car) {
  const door = driverDoor(car);
  return Math.hypot(walker.x - car.x, walker.z - car.z) < ENTER_DISTANCE || Math.hypot(walker.x - door.x, walker.z - door.z) < 1.6;
}

export function pointInPolygon(p, points) {
  let inside = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const a = points[i], b = points[j];
    if ((a.z > p.z) !== (b.z > p.z) && p.x < (b.x - a.x) * (p.z - a.z) / (b.z - a.z) + a.x) inside = !inside;
  }
  return inside;
}

function pushToEdge(p, points, radius) {
  let best = Infinity, target = null;
  for (let i = 0; i < points.length; i++) {
    const a = points[i], b = points[(i + 1) % points.length];
    const dx = b.x - a.x, dz = b.z - a.z, length = dx * dx + dz * dz || 1;
    const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.z - a.z) * dz) / length));
    const cx = a.x + t * dx, cz = a.z + t * dz, d = Math.hypot(p.x - cx, p.z - cz);
    if (d < best) { best = d; target = { cx, cz }; }
  }
  if (!target) return;
  const nx = target.cx - p.x, nz = target.cz - p.z, n = Math.hypot(nx, nz) || 1;
  p.x = target.cx + nx / n * (radius + 0.2); p.z = target.cz + nz / n * (radius + 0.2);
}

function intersect(a, b, s) {
  const rx = b.x - a.x, rz = b.z - a.z, sx = s.bx - s.ax, sz = s.bz - s.az;
  const denominator = rx * sz - rz * sx;
  if (Math.abs(denominator) < 1e-9) return null;
  const t = ((s.ax - a.x) * sz - (s.az - a.z) * sx) / denominator;
  const u = ((s.ax - a.x) * rz - (s.az - a.z) * rx) / denominator;
  return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? t : null;
}
