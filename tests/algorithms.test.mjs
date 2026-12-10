import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { ALGORITHMS, COLORS, DASHES, LANES, QUADRANTS, edgeKey, offsetPolyline, replay, timeline } from '../driving/algorithms.mjs';

const root = new URL('..', import.meta.url);
const lab = (start, goal) => JSON.parse(execFileSync('python3', ['-c',
  `import json, sys; from driving_server import search_lab; print(json.dumps(search_lab("kufa", sys.argv[1], sys.argv[2], rounds=3)))`, start, goal], { cwd: root, encoding: 'utf8' }));

test('each algorithm has its own colour, lane, quarter and dash', () => {
  for (const table of [COLORS, LANES, QUADRANTS]) assert.equal(new Set(ALGORITHMS.map(a => table[a])).size, 4);
  assert.equal(new Set(ALGORITHMS.map(a => DASHES[a].join(','))).size, 4);
});

test('replaying the recorded search reproduces the server metrics exactly', () => {
  const data = lab('Main Gate', 'Computer Science & Math College');
  for (const run of data.algorithms) {
    const steps = timeline(run.events);
    assert.equal(steps.length, run.expanded, run.algorithm);
    const end = replay(steps, steps.length, data.start);
    assert.equal(end.expanded.size, run.expanded, run.algorithm);
    assert.equal(end.reached.size, run.visited, run.algorithm);
    assert.ok(end.done);
    // The solution is a chain of first-discovery parents for BFS, and every solution road was examined.
    for (let i = 1; i < run.path.length; i++) assert.ok(end.edges.has(edgeKey(run.path[i - 1], run.path[i])), `${run.algorithm} ${run.path[i]}`);
    if (run.algorithm === 'BFS') {
      const chain = [data.goal];
      while (end.reached.get(chain[0])) chain.unshift(end.reached.get(chain[0]));
      assert.deepEqual(chain, run.path);
    }
    // Part way through, the counts only grow.
    const half = replay(steps, Math.floor(steps.length / 2), data.start);
    assert.ok(half.expanded.size <= end.expanded.size && half.reached.size <= end.reached.size);
    assert.equal(replay(steps, 0, data.start).reached.size, 1);
  }
  assert.ok(data.algorithms.find(a => a.algorithm === 'A*').optimal);
});

test('lanes keep the four algorithms apart on a shared road', () => {
  const road = [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 200, y: 40 }];
  const lanes = ALGORITHMS.map(a => offsetPolyline(road, LANES[a] * 2.7));
  for (let i = 1; i < lanes.length; i++) assert.ok(Math.abs(lanes[i][0].y - lanes[i - 1][0].y) > 2.5);
  assert.deepEqual(offsetPolyline(road, 0), road);
});
