import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { districtPlan, clearance } from '../driving/world-layout.mjs';
import { distance, ROAD_HALF_WIDTH } from '../driving/physics.mjs';

// Exercise the shipped maps, including dense intersections and Bucharest's exits.
const worlds = JSON.parse(execFileSync('python3', ['-c', 'import json; from driving_server import world_data; print(json.dumps([world_data("romania"), world_data("grid")]))'], { cwd: new URL('..', import.meta.url), encoding: 'utf8' }));
for (const world of worlds) {
  test(`${world.id}: buildings leave every road and sidewalk clear`, () => {
    const plan = districtPlan(world);
    assert.ok(plan.buildings.length > Object.keys(world.nodes).length);
    for (const building of plan.buildings) {
      assert.ok(clearance(building, plan.roads) - building.footprint >= ROAD_HALF_WIDTH + 6);
      for (const other of plan.buildings) if (other !== building) {
        assert.ok(distance(building, other) > building.footprint + other.footprint);
      }
    }
  });
  test(`${world.id}: rebuilding preserves the city layout`, () => {
    assert.deepEqual(districtPlan(world), districtPlan(world));
  });
}
test('the stylised Bucharest landmark is gone: Kufa is its own real-scale map', () => {
  for (const world of worlds) assert.equal(districtPlan(world).campus, undefined);
  const bucharest = districtPlan(worlds[0]).buildings.filter(b => b.city === 'Bucharest');
  assert.ok(bucharest.length >= 10);
});
