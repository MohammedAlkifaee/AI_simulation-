// The car is continuous in 3D space; graph transitions only happen at junctions.
// Romania and the grid use straight roads in a compressed world. The Kufa campus
// is real scale (1 unit = 1 metre) with curved roads of individual widths.
export const WORLD_SIZE = 1100;
export const ROAD_HALF_WIDTH = 9;
export const JUNCTION_RADIUS = 13;
export const point = ([x, y], size = WORLD_SIZE) => ({ x: (x - 0.5) * size, z: (y - 0.5) * size });
export const distance = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
export const heading = (a, b) => Math.atan2(-(b.x - a.x), -(b.z - a.z));
export function roadProgress(p, a, b) {
  const dx = b.x - a.x, dz = b.z - a.z;
  return ((p.x - a.x) * dx + (p.z - a.z) * dz) / (dx * dx + dz * dz || 1);
}

export function segmentDistance(p, a, b) {
  const dx = b.x - a.x, dz = b.z - a.z;
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.z - a.z) * dz) / (dx * dx + dz * dz || 1)));
  return Math.hypot(p.x - a.x - t * dx, p.z - a.z - t * dz);
}

/** A road between two junctions: a polyline with cumulative lengths. */
export class Road {
  constructor(a, b, points, halfWidth) {
    this.a = a; this.b = b; this.points = points; this.halfWidth = halfWidth;
    this.cumulative = [0];
    for (let i = 1; i < points.length; i++) this.cumulative.push(this.cumulative[i - 1] + distance(points[i - 1], points[i]));
    this.length = this.cumulative.at(-1) || 1;
  }
  reversed() {
    return new Road(this.b, this.a, [...this.points].reverse(), this.halfWidth);
  }
  distance(p) {
    let best = Infinity;
    for (let i = 1; i < this.points.length; i++) best = Math.min(best, segmentDistance(p, this.points[i - 1], this.points[i]));
    return best;
  }
  /** Arc length of the closest point on the road, as a fraction of its length. */
  progress(p) {
    let best = Infinity, along = 0;
    for (let i = 1; i < this.points.length; i++) {
      const a = this.points[i - 1], b = this.points[i], t = Math.max(0, Math.min(1, roadProgress(p, a, b)));
      const d = Math.hypot(p.x - a.x - t * (b.x - a.x), p.z - a.z - t * (b.z - a.z));
      if (d < best) { best = d; along = this.cumulative[i - 1] + t * (this.cumulative[i] - this.cumulative[i - 1]); }
    }
    return along / this.length;
  }
  /** The point at a given arc length (clamped to the road). */
  at(s) {
    s = Math.max(0, Math.min(this.length, s));
    let i = 1;
    while (i < this.points.length - 1 && this.cumulative[i] < s) i++;
    const a = this.points[i - 1], b = this.points[i], span = this.cumulative[i] - this.cumulative[i - 1] || 1;
    const t = (s - this.cumulative[i - 1]) / span;
    return { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t };
  }
}

/** Positions, roads, and dimensions for any world returned by the server. */
export function worldGeometry(world) {
  const size = world.size || WORLD_SIZE;
  const positions = Object.fromEntries(Object.entries(world.nodes).map(([name, xy]) => [name, point(xy, size)]));
  const roads = new Map();
  const add = road => { roads.set(`${road.a}\u0000${road.b}`, road); roads.set(`${road.b}\u0000${road.a}`, road.reversed()); };
  if (world.roads) {
    for (const r of world.roads) add(new Road(r.a, r.b, r.points.map(p => point(p, size)), r.halfWidth));
  } else {
    for (const [a, neighbors] of Object.entries(world.edges)) for (const b of Object.keys(neighbors)) {
      if (!roads.has(`${a}\u0000${b}`)) add(new Road(a, b, [positions[a], positions[b]], ROAD_HALF_WIDTH));
    }
  }
  const unique = [...roads.values()].filter(road => road.a < road.b);
  return { size, positions, roads, unique, junctionRadius: world.junctionRadius || JUNCTION_RADIUS, realScale: Boolean(world.size) };
}

/** Top speed multiplier while Shift (boost) is held. */
export const BOOST = 1.75;

export class DrivingModel {
  constructor(world, start, next) {
    this.world = world;
    this.geometry = worldGeometry(world);
    this.positions = this.geometry.positions;
    this.junctionRadius = this.geometry.junctionRadius;
    this.maxSpeed = this.geometry.realScale ? 22 : 30;
    // Free driving (the game turns it on): leave the roads and drive anywhere.
    // `collide(p)` pushes a point out of buildings, walls and the fence and
    // returns true on contact.
    this.free = false; this.collide = null;
    this.reset(start, next);
  }

  road(from, to) {
    return this.geometry.roads.get(`${from}\u0000${to}`);
  }

  /** A point a little way along the road toward `next`, for headings and turn cues. */
  aimPoint(next) {
    if (this.segment === next) {
      const road = this.road(this.current, next);
      return road.at(road.progress(this) * road.length + 20);
    }
    const road = this.road(this.current, next);
    return road ? road.at(Math.min(road.length, this.junctionRadius + 14)) : this.positions[next];
  }

  headingTo(next) {
    return heading(this, this.aimPoint(next));
  }

  reset(start, next) {
    this.current = start;
    Object.assign(this, this.positions[start]);
    const target = next || Object.keys(this.world.edges[start])[0];
    this.speed = 0;
    this.steer = 0;
    this.segment = null;
    this.yaw = target ? this.headingTo(target) : 0;
    this.cost = 0;
    this.history = [start];
    this.blocked = false;
    this.distanceDriven = 0;
    this.legDistance = 0;
    this.offRoad = false;
  }

  step(input, delta) {
    const arrivals = [];
    const steps = Math.max(1, Math.ceil(Math.min(delta, 0.1) / (1 / 120)));
    const dt = Math.min(delta, 0.1) / steps;
    const radius = this.junctionRadius;
    this.blocked = false;
    for (let i = 0; i < steps; i++) {
      const steering = Number(Boolean(input.left)) - Number(Boolean(input.right));
      this.steer += (steering - this.steer) * Math.min(1, dt * 9);
      if (input.brake || (input.forward && input.reverse)) {
        this.speed = approach(this.speed, 0, dt * 35);
      } else if (input.forward) {
        // Shift boost: a higher top speed and stronger acceleration; let go and
        // the car eases back down to its normal top speed.
        const top = input.boost ? this.maxSpeed * BOOST : this.maxSpeed;
        if (this.speed > top) this.speed = approach(this.speed, top, dt * 6);
        else this.speed = Math.min(top, this.speed + dt * (this.speed < 0 ? 28 : input.boost ? 20 : 12));
      } else if (input.reverse) {
        this.speed = Math.max(-10, this.speed - dt * (this.speed > 0 ? 28 : 9));
      } else {
        this.speed = approach(this.speed, 0, dt * 4);
      }
      // Low-speed steering assist lets a keyboard driver turn around at a junction.
      const turnRate = 1.25 / (1 + Math.abs(this.speed) / 30);
      this.yaw += this.steer * turnRate * dt * (this.speed < -0.1 ? -1 : 1);
      const proposed = {
        x: this.x - Math.sin(this.yaw) * this.speed * dt,
        z: this.z - Math.cos(this.yaw) * this.speed * dt,
      };
      const origin = this.positions[this.current];
      const neighbors = Object.keys(this.world.edges[this.current]);
      if (this.free) {
        const arrived = this.freeStep(proposed, origin, neighbors, radius, dt);
        if (arrived) arrivals.push(arrived);
        continue;
      }
      // Lock the road between graph nodes; crossing drawn roads is not a junction.
      const candidates = this.segment ? [this.segment] : neighbors;
      const allowed = distance(proposed, origin) < radius - 1 || candidates.some(name => {
        const road = this.road(this.current, name);
        return road.distance(proposed) < road.halfWidth - 1 || distance(proposed, this.positions[name]) < radius - 1;
      });
      if (!allowed) {
        this.speed = 0;
        this.blocked = true;
        continue;
      }
      this.distanceDriven += distance(this, proposed);
      Object.assign(this, proposed);
      if (distance(this, origin) < radius - 1) this.segment = null;
      if (!this.segment && distance(this, origin) >= radius - 1) {
        this.segment = neighbors.reduce((best, name) => !best ||
          this.road(this.current, name).distance(this) < this.road(this.current, best).distance(this) ? name : best, null);
      }
      // Recognize the full lane at a city's entrance, not just its center point.
      // Otherwise a perfectly valid drive 6–8 units off-center misses the city.
      const target = this.positions[this.segment];
      const road = target && this.road(this.current, this.segment);
      const arrived = target && distance(this, target) < radius - 1 &&
        road.progress(this) >= 1 - 4 / road.length;
      if (arrived) {
        this.cost += this.world.edges[this.current][this.segment];
        this.current = this.segment;
        this.history.push(this.current);
        arrivals.push(this.current);
        this.segment = null;
      }
    }
    return arrivals;
  }
}

/**
 * Free driving: move anywhere (solid buildings, walls and fence aside). Entering
 * any junction other than the current one is an arrival. Following a road
 * charges its length; a cross-country leg charges the distance actually driven.
 */
DrivingModel.prototype.freeStep = function freeStep(proposed, origin, neighbors, radius, dt) {
  const half = this.geometry.size / 2;
  proposed.x = Math.max(-half, Math.min(half, proposed.x));
  proposed.z = Math.max(-half, Math.min(half, proposed.z));
  if (this.collide) {
    const intended = distance(this, proposed), wanted = { x: proposed.x, z: proposed.z };
    if (this.collide(proposed) && distance(wanted, proposed) > .001) {
      // Keep only the share of the motion the obstacle allowed: head-on stops the
      // car, grazing a wall slides along it with little loss.
      this.blocked = true;
      if (intended > 1e-6) this.speed *= Math.max(0, Math.min(1, distance(this, proposed) / intended));
    }
  }
  const step = distance(this, proposed);
  this.distanceDriven += step; this.legDistance += step;
  Object.assign(this, proposed);
  // The road you are on, if any (within its width plus a little verge).
  const inJunction = distance(this, origin) < radius - 1;
  this.segment = inJunction ? null : neighbors.reduce((best, name) => {
    const road = this.road(this.current, name), d = road.distance(this);
    return d < road.halfWidth + 2 && (!best || d < best.d) ? { name, d } : best;
  }, null)?.name || null;
  this.offRoad = !inJunction && !this.segment;
  if (inJunction) return null;
  // Arrival: the junction zone of any other node.
  let reached = null, best = radius - 1;
  for (const [name, p] of Object.entries(this.positions)) {
    if (name === this.current) continue;
    const d = distance(this, p);
    if (d < best) { best = d; reached = name; }
  }
  if (!reached) return null;
  const cost = this.world.edges[this.current][reached], shape = this.road(this.current, reached);
  if (this.costPerMetre === undefined) {
    // Map units per metre (1 on the real-scale campus), for cross-country legs.
    let ratio = Infinity;
    for (const road of this.geometry.unique) ratio = Math.min(ratio, this.world.edges[road.a][road.b] / road.length);
    this.costPerMetre = this.geometry.realScale ? 1 : ratio;
  }
  this.cost += cost !== undefined && this.legDistance < shape.length * 1.25 + 30 ? cost : Math.round(this.legDistance * this.costPerMetre);
  this.current = reached; this.history.push(reached);
  this.segment = null; this.offRoad = false; this.legDistance = 0;
  return reached;
};

function approach(value, target, amount) {
  return value < target ? Math.min(target, value + amount) : Math.max(target, value - amount);
}
