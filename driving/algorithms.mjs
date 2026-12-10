// One identity per search algorithm, used everywhere in the game: its colour,
// and the secondary cues that keep the four apart without colour (a lane beside
// the road, a quarter of every node, a dash pattern).

export const ALGORITHMS = ['A*', 'UCS', 'BFS', 'DFS'];

// Fixed categorical order, checked with the dataviz palette validator on the
// dark UI surface (#0f1d23): normal-vision ΔE ≥ 18 and colour-blind ΔE ≥ 9 for
// every pair. Colour follows the algorithm, never its rank.
export const COLORS = { 'A*': '#199e70', UCS: '#3987e5', BFS: '#d95926', DFS: '#c9a400' };
export const DASHES = { 'A*': [], UCS: [7, 4], BFS: [2, 4], DFS: [10, 4, 2, 4] };
export const LANES = { 'A*': -1.5, UCS: -.5, BFS: .5, DFS: 1.5 };
/** Quarter of each node: 0 = top-right, then clockwise. */
export const QUADRANTS = { 'A*': 0, UCS: 1, BFS: 2, DFS: 3 };
export const EXPLANATIONS = {
  'A*': 'Lowest cost using cost + heuristic', UCS: 'Lowest cost using distance travelled',
  BFS: 'Fewest roads; road costs are ignored', DFS: 'First depth-first route; may be longer',
};

/**
 * Group recorded events into expansion steps: each step is one node expanded
 * and the successors it generated, in the order the algorithm produced them.
 */
export function timeline(events) {
  const steps = [];
  for (const event of events) {
    if (event[0] === 'expand') steps.push({ node: event[1], reached: [] });
    else if (event[0] === 'reach' && steps.length) steps.at(-1).reached.push(event[2]);
  }
  return steps;
}

export const edgeKey = (a, b) => (a < b ? `${a}\u0000${b}` : `${b}\u0000${a}`);

/** The search after `count` expansions: expanded order, first parent of every reached node, examined edges. */
export function replay(steps, count, start) {
  const expanded = new Map(), reached = new Map([[start, null]]), edges = new Set();
  const n = Math.max(0, Math.min(count, steps.length));
  for (let i = 0; i < n; i++) {
    const step = steps[i];
    expanded.set(step.node, i + 1);
    for (const child of step.reached) {
      if (!reached.has(child)) reached.set(child, step.node);
      edges.add(edgeKey(step.node, child));
    }
  }
  return { expanded, reached, edges, current: n ? steps[n - 1].node : null, done: n >= steps.length };
}

/** Offset a screen-space polyline sideways by `d` pixels (positive = left of travel). */
export function offsetPolyline(points, d) {
  if (!d || points.length < 2) return points.map(p => ({ ...p }));
  return points.map((p, i) => {
    const a = points[Math.max(0, i - 1)], b = points[Math.min(points.length - 1, i + 1)];
    const dx = b.x - a.x, dy = b.y - a.y, length = Math.hypot(dx, dy) || 1;
    return { x: p.x - dy / length * d, y: p.y + dx / length * d };
  });
}
