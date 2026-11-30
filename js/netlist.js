/* =========================================================
   netlist.js - Electrical node detection via Union-Find
   ========================================================= */

function buildCircuitNet() {
  const points = [];
  const termMap = {}; // partId -> [pointIndex, ...]

  for (const p of parts) {
    const terms = getTerminals(p);
    termMap[p.id] = [];
    for (let i = 0; i < terms.length; i++) {
      termMap[p.id].push(points.length);
      points.push({ partId: p.id, termIdx: i, x: terms[i].x, y: terms[i].y, type: p.type });
    }
  }

  // Disjoint-Set (Union-Find) to group connected points
  const parent = points.map((_, i) => i);
  const find = (i) => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  const union = (a, b) => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent[rb] = ra;
  };

  // 1) Connect two endpoints of every wire
  for (const p of parts) {
    if (p.type === "wire") {
      union(termMap[p.id][0], termMap[p.id][1]);
    }
  }

  // 2) Connect overlapping points (distance <= 6px)
  for (let i = 0; i < points.length; i++) {
    for (let j = i + 1; j < points.length; j++) {
      if (Math.hypot(points[i].x - points[j].x, points[i].y - points[j].y) <= 6) {
        union(i, j);
      }
    }
  }

  // 3) Connect any point touching the middle of a wire segment (T-junction)
  for (const p of parts) {
    if (p.type !== "wire") continue;
    const wirePtIdx = termMap[p.id][0];
    for (let i = 0; i < points.length; i++) {
      if (distToSegment(points[i].x, points[i].y, p.x1, p.y1, p.x2, p.y2) <= 5) {
        union(wirePtIdx, i);
      }
    }
  }

  // Assign electrical node IDs: Ground = 0, others = 1, 2, ...
  const groundRoots = new Set();
  for (let i = 0; i < points.length; i++) {
    if (points[i].type === "ground") groundRoots.add(find(i));
  }

  const rootToNode = {};
  let nodeCount = 0;
  for (let i = 0; i < points.length; i++) {
    const r = find(i);
    if (groundRoots.has(r)) {
      rootToNode[r] = 0;
    } else if (rootToNode[r] === undefined) {
      nodeCount++;
      rootToNode[r] = nodeCount;
    }
  }

  const partNodes = {};
  for (const p of parts) {
    partNodes[p.id] = termMap[p.id].map((ptIdx) => rootToNode[find(ptIdx)]);
  }

  return { nodeCount, hasGround: groundRoots.size > 0, partNodes, points, termMap };
}
