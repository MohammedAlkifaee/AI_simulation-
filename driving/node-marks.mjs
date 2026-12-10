import * as THREE from './vendor/three.module.min.js';
import { ALGORITHMS, COLORS, QUADRANTS } from './algorithms.mjs';

// Every node of the road graph, marked on the ground: a white circle outline,
// and in each algorithm's quarter (as in the search lab) an arc once that search
// has reached the node and a filled wedge once it has expanded it. After each new
// search the marks light up in the order the algorithm expanded the nodes.

const RADIUS = 4.2, Y = .17, REVEAL_RATE = 24;          // expansions shown per second
const MAP_SCALE = 6;                                       // bigger marks in the 3D map view
// Quarter q spans angles (world, flat): 0 = north-east, 1 = south-east, 2 = south-west, 3 = north-west.
const QUARTER_START = [0, -Math.PI / 2, Math.PI, Math.PI / 2];

function flat(geometry) { geometry.rotateX(-Math.PI / 2); return geometry; }

export class NodeMarks {
  constructor(parent, positions) {
    this.names = Object.keys(positions);
    this.positions = this.names.map(n => positions[n]);
    this.index = new Map(this.names.map((n, i) => [n, i]));
    this.group = new THREE.Group(); this.group.name = 'Graph nodes'; parent.add(this.group);
    const material = (color, opacity = .95) => new THREE.MeshBasicMaterial({
      color, transparent: true, opacity, depthWrite: false, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -6,
    });
    const make = (geometry, mat, order) => {
      const mesh = new THREE.InstancedMesh(geometry, mat, this.names.length);
      mesh.renderOrder = order; mesh.frustumCulled = false; this.group.add(mesh); return mesh;
    };
    this.base = make(flat(new THREE.CircleGeometry(RADIUS - .15, 32)), material('#0b161c', .5), 4);
    this.outline = make(flat(new THREE.RingGeometry(RADIUS - .15, RADIUS + .3, 40)), material('#f2f6f5'), 6);
    this.goalRing = new THREE.Mesh(flat(new THREE.RingGeometry(RADIUS + 1.1, RADIUS + 1.6, 40)), material('#ffca84')); this.goalRing.renderOrder = 6;
    this.group.add(this.goalRing);
    this.wedges = {}; this.arcs = {};
    for (const algorithm of ALGORITHMS) {
      const start = QUARTER_START[QUADRANTS[algorithm]];
      this.wedges[algorithm] = make(flat(new THREE.CircleGeometry(RADIUS - .5, 10, start + .04, Math.PI / 2 - .08)), material(COLORS[algorithm]), 5);
      this.arcs[algorithm] = make(flat(new THREE.RingGeometry(RADIUS + .45, RADIUS + 1.0, 10, 1, start + .06, Math.PI / 2 - .12)), material(COLORS[algorithm]), 5);
    }
    this.search = null; this.scale = 1; this.visible = true;
    this.layout();
  }

  /** The searches from the car's junction: `results` carry expandedNodes and reachedNodes. */
  setSearch(results, goal, now = performance.now()) {
    this.goal = goal;
    this.search = results?.length ? Object.fromEntries(results.filter(r => r.expandedNodes).map(r => [r.algorithm, r])) : null;
    this.started = now; this.shown = null;
    this.steps = this.search ? Math.max(0, ...Object.values(this.search).map(r => r.expandedNodes.length)) : 0;
    const g = this.positions[this.index.get(goal)];
    if (g) this.goalRing.position.set(g.x, Y, g.z);
    this.update(now, this.scale > 1, this.viewDistance);
  }

  /** The reveal animation, and bigger marks in the map view (sized to the zoom). */
  update(now, mapView, viewDistance = 3000) {
    this.viewDistance = viewDistance;
    const scale = mapView ? Math.min(MAP_SCALE, Math.max(1, Math.round(viewDistance / 450 * 4) / 4)) : 1;
    if (scale !== this.scale) { this.scale = scale; this.layout(); this.shown = null; }
    this.goalRing.scale.setScalar(scale);
    const steps = Math.min(this.steps || 0, Math.floor((now - (this.started || now)) / 1000 * REVEAL_RATE));
    const key = this.search ? `${steps}` : 'none';
    if (key === this.shown) return;
    this.shown = key;
    const matrix = new THREE.Matrix4(), hidden = new THREE.Matrix4().makeScale(0, 0, 0);
    for (const algorithm of ALGORITHMS) {
      const run = this.search?.[algorithm], wedges = this.wedges[algorithm], arcs = this.arcs[algorithm];
      const expandedNow = new Set(run ? run.expandedNodes.slice(0, steps) : []);
      // Reached nodes appear in step with the expansions that generated them.
      const share = run && run.expandedNodes.length ? Math.min(1, steps / run.expandedNodes.length) : 0;
      const reachedNow = new Set(run ? run.reachedNodes.slice(0, Math.ceil(run.reachedNodes.length * share)) : []);
      this.names.forEach((name, i) => {
        const p = this.positions[i];
        matrix.makeScale(this.scale, 1, this.scale).setPosition(p.x, Y, p.z);
        wedges.setMatrixAt(i, expandedNow.has(name) ? matrix : hidden);
        arcs.setMatrixAt(i, reachedNow.has(name) && !expandedNow.has(name) ? matrix : hidden);
      });
      wedges.instanceMatrix.needsUpdate = true; arcs.instanceMatrix.needsUpdate = true;
    }
  }

  layout() {
    const matrix = new THREE.Matrix4();
    this.positions.forEach((p, i) => {
      matrix.makeScale(this.scale, 1, this.scale).setPosition(p.x, Y, p.z);
      this.base.setMatrixAt(i, matrix); this.outline.setMatrixAt(i, matrix);
    });
    this.base.instanceMatrix.needsUpdate = true; this.outline.instanceMatrix.needsUpdate = true;
  }
}
