import { point, distance, segmentDistance } from './physics.mjs';

export function seededRandom(seed = 51) {
  return () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
}

export function roadGraph(data) {
  const positions = Object.fromEntries(Object.entries(data.nodes).map(([name, xy]) => [name, point(xy)]));
  const roads = [];
  const seen = new Set();
  for (const [a, neighbors] of Object.entries(data.edges)) for (const [b, cost] of Object.entries(neighbors)) {
    const key = [a, b].sort().join('|');
    if (!seen.has(key)) { seen.add(key); roads.push({ a, b, start: positions[a], end: positions[b], cost }); }
  }
  return { positions, roads };
}

export const clearance = (p, roads) => Math.min(...roads.map(r => segmentDistance(p, r.start, r.end)));

export function districtPlan(data) {
  const { positions, roads } = roadGraph(data);
  const random = seededRandom(174);
  const buildings = [];
  for (const [city, center] of Object.entries(positions)) {
    const wanted = data.id === 'grid' ? 4 : city === 'Bucharest' ? 15 : 9;
    let placed = 0;
    for (let attempt = 0; attempt < 130 && placed < wanted; attempt++) {
      const angle = random() * Math.PI * 2;
      const radius = 37 + random() * (city === 'Bucharest' ? 112 : 68);
      const p = { x: center.x + Math.cos(angle) * radius, z: center.z + Math.sin(angle) * radius };
      const type = Math.floor(random() * 3);
      const width = type === 0 ? 9 + random() * 6 : 12 + random() * 10;
      const depth = 9 + random() * 8;
      const footprint = Math.hypot(width, depth) / 2 + 3;
      if (clearance(p, roads) < 15 + footprint) continue;
      if (buildings.some(b => distance(p, b) < footprint + b.footprint + 5)) continue;
      const floors = type === 0 ? 2 + Math.floor(random() * 2) : 3 + Math.floor(random() * (city === 'Bucharest' ? 7 : 4));
      buildings.push({ ...p, city, type, width, depth, floors, footprint, palette: Math.floor(random() * 5), yaw: Math.atan2(p.x - center.x, p.z - center.z) });
      placed++;
    }
  }
  return { positions, roads, buildings };
}
