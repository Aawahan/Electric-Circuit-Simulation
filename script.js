/* =========================================================
   CircuitLab - Minimal Circuit Schematic Editor & Simulator
   ========================================================= */

/* 1. DOM ELEMENTS */
const canvas = document.getElementById("schematic");
const ctx = canvas.getContext("2d");
const scopeCanvas = document.getElementById("scope");
const scopeCtx = scopeCanvas.getContext("2d");

const btnNew = document.getElementById("btn-new");
const btnSave = document.getElementById("btn-save");
const btnLoad = document.getElementById("btn-load");
const btnUndo = document.getElementById("btn-undo");
const btnRedo = document.getElementById("btn-redo");
const modeSelect = document.getElementById("mode");
const btnRun = document.getElementById("btn-run");
const btnPause = document.getElementById("btn-pause");
const btnReset = document.getElementById("btn-reset");
const statusBadge = document.getElementById("status");

const partButtons = document.querySelectorAll(".part");
const btnZoomOut = document.getElementById("btn-zoom-out");
const btnZoomIn = document.getElementById("btn-zoom-in");
const zoomLabel = document.getElementById("zoom-level");
const snapCheck = document.getElementById("snap");
const flowCheck = document.getElementById("show-flow");

const propsEmpty = document.getElementById("props-empty");
const propsFields = document.getElementById("props-fields");
const propName = document.getElementById("prop-name");
const propValue = document.getElementById("prop-value");
const propUnit = document.getElementById("prop-unit");
const propDt = document.getElementById("prop-dt");
const propDuration = document.getElementById("prop-duration");
const btnDelete = document.getElementById("btn-delete");

const scopeTimeSelect = document.getElementById("scope-time");
const scopeVoltsSelect = document.getElementById("scope-volts");
const scopeLegend = document.querySelector(".legend");

const coordsLabel = document.getElementById("coords");
const footerMsg = document.getElementById("msg");
const nodeCountLabel = document.getElementById("node-count");

/* 2. STATE & DEFAULTS */
const GRID = 20;
const BASE_WIDTH = 1200;
const BASE_HEIGHT = 800;
const PROBE_COLORS = ["#9CFF3A", "#FFB74D", "#38BDF8", "#F472B6"];

const PART_DEFAULTS = {
  wire:      { prefix: "W",   value: 0,    unit: "Ω",  units: [] },
  resistor:  { prefix: "R",   value: 1000, unit: "Ω",  units: ["Ω", "kΩ"] },
  capacitor: { prefix: "C",   value: 10,   unit: "µF", units: ["µF"] },
  inductor:  { prefix: "L",   value: 100,  unit: "mH", units: ["mH"] },
  vsource:   { prefix: "V",   value: 5,    unit: "V",  units: ["V"] },
  acsource:  { prefix: "AC",  value: 5,    unit: "V",  units: ["V"] },
  isource:   { prefix: "I",   value: 1,    unit: "A",  units: ["A"] },
  diode:     { prefix: "D",   value: 0.7,  unit: "V",  units: ["V"] },
  led:       { prefix: "LED", value: 2,    unit: "V",  units: ["V"] },
  switch:    { prefix: "SW",  value: 0,    unit: "V",  units: [] },
  lamp:      { prefix: "LP",  value: 100,  unit: "Ω",  units: ["Ω", "kΩ"] },
  fuse:      { prefix: "F",   value: 1,    unit: "A",  units: ["A"] },
  ground:    { prefix: "GND", value: 0,    unit: "V",  units: [] },
  probe:     { prefix: "P",   value: 0,    unit: "V",  units: [] }
};

let parts = [];
let nextId = 1;
let selectedId = null;
let activeTool = null; // e.g., "wire" or a part type to place on click
let zoom = 1;

// Undo/Redo history
let history = [];
let historyIndex = -1;

// Mouse / Wire interaction state
let wireStart = null;       // { x, y } while drawing a wire
let mousePos = { x: 0, y: 0 };
let dragInfo = null;        // { id, startX, startY, ... }

// Simulation state
let simState = "idle";      // "idle" | "running" | "paused" | "error"
let simData = null;         // { mode, net, frames, dtMs, durationMs }
let animFrameId = null;
let animStep = 0;
let flowPos = {};           // Smooth pixel offset per animated segment

/* 3. COMPONENT & GEOMETRY HELPERS */
function snapVal(val) {
  return snapCheck.checked ? Math.round(val / GRID) * GRID : Math.round(val);
}

function getCanvasPoint(clientX, clientY) {
  const rect = canvas.getBoundingClientRect();
  return {
    x: (clientX - rect.left) / zoom,
    y: (clientY - rect.top) / zoom
  };
}

function getNextName(type) {
  const prefix = PART_DEFAULTS[type].prefix;
  let num = 1;
  while (parts.some((p) => p.name === prefix + num)) num++;
  return prefix + num;
}

function createPart(type, x, y) {
  const def = PART_DEFAULTS[type];
  const sx = snapVal(x);
  const sy = snapVal(y);
  const part = {
    id: nextId++,
    type,
    name: getNextName(type),
    x: sx,
    y: sy,
    angle: 0,
    value: def.value,
    unit: def.unit
  };
  if (type === "wire") {
    part.x1 = sx - 40;
    part.y1 = sy;
    part.x2 = sx + 40;
    part.y2 = sy;
  } else if (type === "switch") {
    part.closed = true;
  } else if (type === "fuse") {
    part.blown = false;
  }
  return part;
}

function getTerminals(part) {
  if (part.type === "wire") {
    return [
      { x: part.x1, y: part.y1 },
      { x: part.x2, y: part.y2 }
    ];
  }
  if (part.type === "ground" || part.type === "probe") {
    return [{ x: part.x, y: part.y }];
  }
  const rad = (part.angle * Math.PI) / 180;
  const dx = Math.round(Math.cos(rad) * 40);
  const dy = Math.round(Math.sin(rad) * 40);
  return [
    { x: part.x - dx, y: part.y - dy },
    { x: part.x + dx, y: part.y + dy }
  ];
}

function distToSegment(px, py, x1, y1, x2, y2) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len2 = dx * dx + dy * dy;
  if (len2 === 0) return Math.hypot(px - x1, py - y1);
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / len2));
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

function findTerminalAt(x, y, maxDist = 10) {
  for (let i = parts.length - 1; i >= 0; i--) {
    const terms = getTerminals(parts[i]);
    for (let t = 0; t < terms.length; t++) {
      if (Math.hypot(x - terms[t].x, y - terms[t].y) <= maxDist) {
        return { part: parts[i], index: t, x: terms[t].x, y: terms[t].y };
      }
    }
  }
  return null;
}

function findPartAt(x, y) {
  for (let i = parts.length - 1; i >= 0; i--) {
    const p = parts[i];
    if (p.type === "wire") {
      if (distToSegment(x, y, p.x1, p.y1, p.x2, p.y2) <= 8) return p;
    } else if (p.type === "ground") {
      if (Math.abs(x - p.x) <= 18 && y >= p.y - 6 && y <= p.y + 30) return p;
    } else if (p.type === "probe") {
      if (Math.hypot(x - (p.x + 12), y - (p.y - 12)) <= 20 || Math.hypot(x - p.x, y - p.y) <= 12) return p;
    } else {
      const terms = getTerminals(p);
      if (distToSegment(x, y, terms[0].x, terms[0].y, terms[1].x, terms[1].y) <= 18) return p;
    }
  }
  return null;
}

function getSIValue(part) {
  const v = Number(part.value) || 0;
  if (part.unit === "kΩ") return v * 1e3;
  if (part.unit === "µF") return v * 1e-6;
  if (part.unit === "mH") return v * 1e-3;
  return v; // Ω, V, A
}

function formatVal(num, unit) {
  if (!Number.isFinite(num)) return "0 " + unit;
  const abs = Math.abs(num);
  if (abs > 0 && abs < 1e-3) return (num * 1e6).toFixed(1) + " µ" + unit;
  if (abs > 0 && abs < 1) return (num * 1e3).toFixed(1) + " m" + unit;
  if (abs >= 1e3) return (num / 1e3).toFixed(2) + " k" + unit;
  return num.toFixed(2) + " " + unit;
}

/* 4. UNDO / REDO & SAVE / LOAD */
function pushHistory() {
  const snap = JSON.stringify(parts);
  if (history[historyIndex] === snap) return;
  history = history.slice(0, historyIndex + 1);
  history.push(snap);
  historyIndex = history.length - 1;
  updateUndoButtons();
}

function updateUndoButtons() {
  btnUndo.disabled = historyIndex <= 0;
  btnRedo.disabled = historyIndex >= history.length - 1;
}

function restoreSnapshot(snap) {
  parts = JSON.parse(snap);
  nextId = parts.reduce((m, p) => Math.max(m, p.id + 1), 1);
  if (!parts.some((p) => p.id === selectedId)) selectedId = null;
  stopSimulation(false);
  refreshAll();
}

function loadSampleCircuit() {
  // Simple 5V -> 1kΩ Resistor -> 10µF Capacitor -> Ground circuit with a Probe
  parts = [
    { id: 1, type: "vsource", name: "V1", x: 200, y: 260, angle: 90, value: 5, unit: "V" },
    { id: 2, type: "resistor", name: "R1", x: 340, y: 160, angle: 0, value: 1000, unit: "Ω" },
    { id: 3, type: "capacitor", name: "C1", x: 460, y: 260, angle: 90, value: 10, unit: "µF" },
    { id: 4, type: "ground", name: "GND1", x: 200, y: 360, angle: 0, value: 0, unit: "V" },
    { id: 5, type: "probe", name: "P1", x: 460, y: 160, angle: 0, value: 0, unit: "V" },
    { id: 6, type: "wire", name: "W1", x1: 200, y1: 220, x2: 200, y2: 160 },
    { id: 7, type: "wire", name: "W2", x1: 200, y1: 160, x2: 300, y2: 160 },
    { id: 8, type: "wire", name: "W3", x1: 380, y1: 160, x2: 460, y2: 160 },
    { id: 9, type: "wire", name: "W4", x1: 460, y1: 160, x2: 460, y2: 220 },
    { id: 10, type: "wire", name: "W5", x1: 460, y1: 300, x2: 460, y2: 360 },
    { id: 11, type: "wire", name: "W6", x1: 460, y1: 360, x2: 200, y2: 360 },
    { id: 12, type: "wire", name: "W7", x1: 200, y1: 300, x2: 200, y2: 360 }
  ];
  nextId = 13;
  selectedId = null;
}

/* 5. ELECTRICAL NODE DETECTION (UNION-FIND) */
function buildCircuitNet() {
  // Each component terminal gets a point entry: { partId, termIdx, x, y, type }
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

  // Disjoint-set (Union-Find) to group connected points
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
      const [a, b] = termMap[p.id];
      union(a, b);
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

/* 6. CIRCUIT SOLVER (MODIFIED NODAL ANALYSIS) */
function solveLinearSystem(A, b) {
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]]);

  for (let col = 0; col < n; col++) {
    // Partial pivoting
    let maxRow = col;
    for (let r = col + 1; r < n; r++) {
      if (Math.abs(M[r][col]) > Math.abs(M[maxRow][col])) maxRow = r;
    }
    if (Math.abs(M[maxRow][col]) < 1e-12) return null;

    [M[col], M[maxRow]] = [M[maxRow], M[col]];

    // Eliminate rows below
    for (let r = col + 1; r < n; r++) {
      const factor = M[r][col] / M[col][col];
      for (let c = col; c <= n; c++) {
        M[r][c] -= factor * M[col][c];
      }
    }
  }

  // Back substitution
  const x = new Array(n).fill(0);
  for (let r = n - 1; r >= 0; r--) {
    let sum = M[r][n];
    for (let c = r + 1; c < n; c++) {
      sum -= M[r][c] * x[c];
    }
    x[r] = sum / M[r][r];
  }
  return x;
}

function solveStep(net, simMode, dt, prevState, t) {
  const N = net.nodeCount;
  const vsources = parts.filter((p) => p.type === "vsource" || p.type === "acsource");
  const diodes = parts.filter((p) => p.type === "diode" || p.type === "led");
  const fuses = parts.filter((p) => p.type === "fuse");
  const size = N + vsources.length;
  const diodeOn = { ...(prevState.diodeOn || {}) };

  const runMnaOnce = () => {
    const A = Array.from({ length: size }, () => new Array(size).fill(0));
    const rhs = new Array(size).fill(0);

    // Tiny conductance to ground prevents floating-node singular matrices
    for (let i = 0; i < N; i++) A[i][i] += 1e-12;

    const stampConductance = (na, nb, G) => {
      if (na > 0) A[na - 1][na - 1] += G;
      if (nb > 0) A[nb - 1][nb - 1] += G;
      if (na > 0 && nb > 0) {
        A[na - 1][nb - 1] -= G;
        A[nb - 1][na - 1] -= G;
      }
    };

    for (const p of parts) {
      const nodes = net.partNodes[p.id];
      if (nodes.length < 2) continue;
      const [na, nb] = nodes;

      if (p.type === "resistor" || p.type === "lamp") {
        const R = Math.max(1e-6, getSIValue(p));
        stampConductance(na, nb, 1 / R);
      } else if (p.type === "switch") {
        stampConductance(na, nb, p.closed !== false ? 1e3 : 1e-12);
      } else if (p.type === "fuse") {
        stampConductance(na, nb, p.blown ? 1e-12 : 1e3);
      } else if (p.type === "diode" || p.type === "led") {
        if (diodeOn[p.id]) {
          const G = 0.1; // 10 Ω forward resistance
          const Ieq = G * getSIValue(p);
          stampConductance(na, nb, G);
          if (na > 0) rhs[na - 1] += Ieq;
          if (nb > 0) rhs[nb - 1] -= Ieq;
        } else {
          stampConductance(na, nb, 1e-9);
        }
      } else if (p.type === "capacitor") {
        if (simMode === "dc") {
          stampConductance(na, nb, 1e-12); // Open circuit in DC
        } else {
          const C = Math.max(1e-12, getSIValue(p));
          const G = C / dt;
          const vPrev = prevState.capV[p.id] || 0;
          const Ieq = G * vPrev;
          stampConductance(na, nb, G);
          if (na > 0) rhs[na - 1] += Ieq;
          if (nb > 0) rhs[nb - 1] -= Ieq;
        }
      } else if (p.type === "inductor") {
        if (simMode === "dc") {
          stampConductance(na, nb, 1e3); // Short circuit (1 mΩ) in DC
        } else {
          const L = Math.max(1e-9, getSIValue(p));
          const G = dt / L;
          const iPrev = prevState.indI[p.id] || 0;
          stampConductance(na, nb, G);
          if (na > 0) rhs[na - 1] -= iPrev;
          if (nb > 0) rhs[nb - 1] += iPrev;
        }
      } else if (p.type === "isource") {
        const I = getSIValue(p);
        if (na > 0) rhs[na - 1] -= I;
        if (nb > 0) rhs[nb - 1] += I;
      }
    }

    vsources.forEach((vs, idx) => {
      const [na, nb] = net.partNodes[vs.id];
      const row = N + idx;
      const amp = getSIValue(vs);
      const V =
        vs.type === "acsource"
          ? simMode === "transient"
            ? amp * Math.sin(2 * Math.PI * 100 * t)
            : 0
          : amp;
      if (na > 0) {
        A[na - 1][row] += 1;
        A[row][na - 1] += 1;
      }
      if (nb > 0) {
        A[nb - 1][row] -= 1;
        A[row][nb - 1] -= 1;
      }
      rhs[row] = V;
    });

    return solveLinearSystem(A, rhs);
  };

  let x = null;
  for (let iter = 0; iter < 10; iter++) {
    x = runMnaOnce();
    if (!x) return null;

    let changed = false;
    for (const d of diodes) {
      const [na, nb] = net.partNodes[d.id];
      const va = na > 0 ? x[na - 1] : 0;
      const vb = nb > 0 ? x[nb - 1] : 0;
      const shouldBeOn = va - vb > getSIValue(d);
      if (Boolean(diodeOn[d.id]) !== shouldBeOn) {
        diodeOn[d.id] = shouldBeOn;
        changed = true;
      }
    }
    for (const f of fuses) {
      if (f.blown) continue;
      const [na, nb] = net.partNodes[f.id];
      const va = na > 0 ? x[na - 1] : 0;
      const vb = nb > 0 ? x[nb - 1] : 0;
      if (Math.abs((va - vb) * 1e3) > Math.max(1e-6, getSIValue(f))) {
        f.blown = true;
        changed = true;
      }
    }
    if (!changed) break;
  }

  const voltages = [0, ...x.slice(0, N)];
  const currents = {};
  const nextCapV = {};
  const nextIndI = {};

  for (const p of parts) {
    const nodes = net.partNodes[p.id];
    if (nodes.length < 2) continue;
    const [na, nb] = nodes;
    const dv = voltages[na] - voltages[nb];

    if (p.type === "resistor" || p.type === "lamp") {
      currents[p.id] = dv / Math.max(1e-6, getSIValue(p));
    } else if (p.type === "switch") {
      currents[p.id] = dv * (p.closed !== false ? 1e3 : 1e-12);
    } else if (p.type === "fuse") {
      currents[p.id] = dv * (p.blown ? 1e-12 : 1e3);
    } else if (p.type === "diode" || p.type === "led") {
      currents[p.id] = diodeOn[p.id] ? (dv - getSIValue(p)) * 0.1 : dv * 1e-9;
    } else if (p.type === "capacitor") {
      nextCapV[p.id] = dv;
      if (simMode === "dc") {
        currents[p.id] = dv * 1e-12;
      } else {
        const C = Math.max(1e-12, getSIValue(p));
        currents[p.id] = (C / dt) * (dv - (prevState.capV[p.id] || 0));
      }
    } else if (p.type === "inductor") {
      if (simMode === "dc") {
        currents[p.id] = dv * 1e3;
      } else {
        const L = Math.max(1e-9, getSIValue(p));
        currents[p.id] = (dt / L) * dv + (prevState.indI[p.id] || 0);
      }
      nextIndI[p.id] = currents[p.id];
    } else if (p.type === "isource") {
      currents[p.id] = getSIValue(p);
    }
  }

  vsources.forEach((vs, idx) => {
    currents[vs.id] = x[N + idx];
  });

  return { t, voltages, currents, nextState: { capV: nextCapV, indI: nextIndI, diodeOn } };
}

// Compute current along each wire by summing KCL on a spanning tree per node
function computeWireCurrents(net, frame) {
  const wireFlows = {};
  const wires = parts.filter((p) => p.type === "wire");
  if (!frame || wires.length === 0) return wireFlows;

  // Group wires by node
  for (let nodeId = 0; nodeId <= net.nodeCount; nodeId++) {
    const nodeWires = wires.filter((w) => net.partNodes[w.id][0] === nodeId);
    if (nodeWires.length === 0) continue;

    // Split wires at any T-junction points lying along them
    const nodePoints = net.points.filter((pt) => {
      const n = net.partNodes[pt.partId][pt.termIdx];
      return n === nodeId;
    });

    const key = (x, y) => Math.round(x) + "," + Math.round(y);
    const adj = {};
    const addEdge = (a, b, segIdx, dir) => {
      if (!adj[a]) adj[a] = [];
      if (!adj[b]) adj[b] = [];
      adj[a].push({ to: b, segIdx, dir });
      adj[b].push({ to: a, segIdx, dir: -dir });
    };

    const segments = [];
    for (const w of nodeWires) {
      const dx = w.x2 - w.x1;
      const dy = w.y2 - w.y1;
      const len2 = dx * dx + dy * dy;
      const stops = [{ t: 0, x: w.x1, y: w.y1 }, { t: 1, x: w.x2, y: w.y2 }];

      if (len2 > 0) {
        for (const pt of nodePoints) {
          if (distToSegment(pt.x, pt.y, w.x1, w.y1, w.x2, w.y2) <= 5) {
            const t = ((pt.x - w.x1) * dx + (pt.y - w.y1) * dy) / len2;
            if (t > 0.02 && t < 0.98) stops.push({ t, x: pt.x, y: pt.y });
          }
        }
      }
      stops.sort((a, b) => a.t - b.t);
      for (let i = 0; i < stops.length - 1; i++) {
        const a = key(stops[i].x, stops[i].y);
        const b = key(stops[i + 1].x, stops[i + 1].y);
        if (a !== b) {
          const seg = { wireId: w.id, x1: stops[i].x, y1: stops[i].y, x2: stops[i + 1].x, y2: stops[i + 1].y, current: 0 };
          segments.push(seg);
          addEdge(a, b, segments.length - 1, 1);
        }
      }
    }

    // Current injected into each vertex from non-wire components
    const inject = {};
    for (const p of parts) {
      if (p.type === "wire" || p.type === "ground" || p.type === "probe") continue;
      const I = frame.currents[p.id] || 0;
      const terms = getTerminals(p);
      const nodes = net.partNodes[p.id];
      if (nodes[0] === nodeId) {
        const k = key(terms[0].x, terms[0].y);
        inject[k] = (inject[k] || 0) - I; // leaves node into terminal[0]
      }
      if (nodes[1] === nodeId) {
        const k = key(terms[1].x, terms[1].y);
        inject[k] = (inject[k] || 0) + I; // enters node from terminal[1]
      }
    }

    // Spanning tree DFS to solve wire segment currents (start from ground vertices first)
    const groundKeys = new Set(
      nodePoints.filter((pt) => pt.type === "ground").map((pt) => key(pt.x, pt.y))
    );
    const vertices = Object.keys(adj).sort(
      (a, b) => (groundKeys.has(b) ? 1 : 0) - (groundKeys.has(a) ? 1 : 0)
    );
    const visited = new Set();
    const dfs = (u) => {
      visited.add(u);
      let netFlow = inject[u] || 0;
      for (const edge of adj[u] || []) {
        if (!visited.has(edge.to)) {
          const childFlow = dfs(edge.to);
          segments[edge.segIdx].current = -childFlow * edge.dir;
          netFlow += childFlow;
        }
      }
      return netFlow;
    };

    for (const v of vertices) {
      if (!visited.has(v)) dfs(v);
    }

    for (const seg of segments) {
      if (!wireFlows[seg.wireId]) wireFlows[seg.wireId] = [];
      wireFlows[seg.wireId].push(seg);
    }
  }
  return wireFlows;
}

function runSimulation() {
  const net = buildCircuitNet();
  const hasSource = parts.some((p) => p.type === "vsource" || p.type === "acsource" || p.type === "isource");

  if (!net.hasGround || !hasSource) {
    setError("Error: Place a ground and at least one source to simulate.");
    return;
  }
  if (net.nodeCount === 0) {
    setError("Error: Connect components into a closed circuit.");
    return;
  }

  for (const vs of parts.filter((p) => p.type === "vsource" || p.type === "acsource")) {
    const [na, nb] = net.partNodes[vs.id];
    if (na === nb) {
      setError(`Error: Voltage source ${vs.name} is shorted.`);
      return;
    }
  }

  // Reset fuses before running
  parts.forEach((p) => {
    if (p.type === "fuse") p.blown = false;
  });

  const mode = modeSelect.value; // "dc" or "transient"
  const dtMs = Math.max(0.01, Number(propDt.value) || 1);
  const durationMs = Math.max(1, Number(propDuration.value) || 100);
  const dtSec = dtMs / 1000;
  const frames = [];

  if (mode === "dc") {
    const frame = solveStep(net, "dc", dtSec, { capV: {}, indI: {}, diodeOn: {} }, 0);
    if (!frame) {
      setError("Error: Circuit cannot be solved (check connections).");
      return;
    }
    frames.push(frame);
  } else {
    const steps = Math.min(2000, Math.max(10, Math.round(durationMs / dtMs)));
    let state = { capV: {}, indI: {}, diodeOn: {} };
    for (let s = 0; s <= steps; s++) {
      const t = s * dtSec;
      const frame = solveStep(net, "transient", dtSec, state, t);
      if (!frame) {
        setError("Error: Circuit cannot be solved during transient step.");
        return;
      }
      frames.push(frame);
      state = frame.nextState;
    }
  }

  const blownFuse = parts.find((p) => p.type === "fuse" && p.blown);
  simData = { mode, net, frames, dtMs, durationMs };
  simState = "running";
  animStep = 0;
  flowPos = {};
  statusBadge.textContent = "Running";
  statusBadge.className = "status running";
  if (blownFuse) {
    footerMsg.textContent = `Fuse ${blownFuse.name} blew (> ${blownFuse.value} ${blownFuse.unit})!`;
  } else {
    footerMsg.textContent =
      mode === "dc"
        ? `DC simulation running (${net.nodeCount} node${net.nodeCount === 1 ? "" : "s"}).`
        : `AC transient simulation running (${frames.length - 1} steps).`;
  }

  startAnimationLoop();
}

function setError(message) {
  stopAnimationLoop();
  simState = "error";
  simData = null;
  flowPos = {};
  statusBadge.textContent = "Error";
  statusBadge.className = "status error";
  footerMsg.textContent = message;
  drawAll();
}

function stopSimulation(updateMessage = true) {
  stopAnimationLoop();
  simState = "idle";
  simData = null;
  flowPos = {};
  parts.forEach((p) => {
    if (p.type === "fuse") p.blown = false;
  });
  statusBadge.textContent = "Idle";
  statusBadge.className = "status idle";
  if (updateMessage) footerMsg.textContent = "Simulation reset to idle state.";
  drawAll();
}

function stopAnimationLoop() {
  if (animFrameId !== null) {
    cancelAnimationFrame(animFrameId);
    animFrameId = null;
  }
}

function startAnimationLoop() {
  stopAnimationLoop();
  const tick = () => {
    if (simState !== "running" || !simData) return;
    if (simData.mode === "transient") {
      const stepStride = Math.max(1, Math.round(simData.frames.length / 120));
      animStep = (animStep + stepStride) % simData.frames.length;
    }
    drawAll();
    animFrameId = requestAnimationFrame(tick);
  };
  animFrameId = requestAnimationFrame(tick);
}

/* 7. DRAWING SCHEMATIC & OSCILLOSCOPE */
function drawFlowDots(flowKey, x1, y1, x2, y2, current) {
  if (!flowCheck.checked || Math.abs(current) < 1e-6) return;
  const len = Math.hypot(x2 - x1, y2 - y1);
  if (len < 12) return;

  const dir = current >= 0 ? 1 : -1;
  const speed = Math.min(2.5, Math.max(0.3, Math.log10(Math.abs(current) * 1000 + 1)));
  if (simState === "running") {
    flowPos[flowKey] = (flowPos[flowKey] || 0) + speed * dir * 1.4;
  }

  const spacing = 24;
  const offset = (((flowPos[flowKey] || 0) % spacing) + spacing) % spacing;

  ctx.save();
  ctx.fillStyle = "#9CFF3A";
  for (let d = offset; d < len; d += spacing) {
    const t = d / len;
    ctx.beginPath();
    ctx.arc(x1 + (x2 - x1) * t, y1 + (y2 - y1) * t, 3, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function drawPart(p, isSelected, frame, net) {
  ctx.save();
  const color = isSelected ? "#fbbf24" : "#38bdf8";
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = isSelected ? 3 : 2;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  if (p.type === "wire") {
    ctx.beginPath();
    ctx.moveTo(p.x1, p.y1);
    ctx.lineTo(p.x2, p.y2);
    ctx.stroke();

    // Terminal dots
    for (const pt of getTerminals(p)) {
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, 3.5, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
    return;
  }

  ctx.translate(p.x, p.y);
  ctx.rotate((p.angle * Math.PI) / 180);

  if (p.type === "resistor") {
    ctx.beginPath();
    ctx.moveTo(-40, 0);
    ctx.lineTo(-24, 0);
    ctx.lineTo(-20, -8);
    ctx.lineTo(-12, 8);
    ctx.lineTo(-4, -8);
    ctx.lineTo(4, 8);
    ctx.lineTo(12, -8);
    ctx.lineTo(20, 8);
    ctx.lineTo(24, 0);
    ctx.lineTo(40, 0);
    ctx.stroke();
  } else if (p.type === "capacitor") {
    ctx.beginPath();
    ctx.moveTo(-40, 0);
    ctx.lineTo(-6, 0);
    ctx.moveTo(-6, -14);
    ctx.lineTo(-6, 14);
    ctx.moveTo(6, -14);
    ctx.lineTo(6, 14);
    ctx.moveTo(6, 0);
    ctx.lineTo(40, 0);
    ctx.stroke();
  } else if (p.type === "inductor") {
    ctx.beginPath();
    ctx.moveTo(-40, 0);
    ctx.lineTo(-24, 0);
    for (let i = 0; i < 4; i++) {
      ctx.arc(-18 + i * 12, 0, 6, Math.PI, 0, false);
    }
    ctx.lineTo(40, 0);
    ctx.stroke();
  } else if (p.type === "vsource") {
    ctx.beginPath();
    ctx.moveTo(-40, 0);
    ctx.lineTo(-16, 0);
    ctx.moveTo(16, 0);
    ctx.lineTo(40, 0);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(0, 0, 16, 0, Math.PI * 2);
    ctx.stroke();
    // + and - signs
    ctx.beginPath();
    ctx.moveTo(-10, 0);
    ctx.lineTo(-4, 0);
    ctx.moveTo(-7, -3);
    ctx.lineTo(-7, 3);
    ctx.moveTo(4, 0);
    ctx.lineTo(10, 0);
    ctx.stroke();
  } else if (p.type === "acsource") {
    ctx.beginPath();
    ctx.moveTo(-40, 0);
    ctx.lineTo(-16, 0);
    ctx.moveTo(16, 0);
    ctx.lineTo(40, 0);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(0, 0, 16, 0, Math.PI * 2);
    ctx.stroke();
    // Sine wave inside circle
    ctx.beginPath();
    ctx.moveTo(-10, 0);
    ctx.quadraticCurveTo(-5, -9, 0, 0);
    ctx.quadraticCurveTo(5, 9, 10, 0);
    ctx.stroke();
  } else if (p.type === "isource") {
    ctx.beginPath();
    ctx.moveTo(-40, 0);
    ctx.lineTo(-16, 0);
    ctx.moveTo(16, 0);
    ctx.lineTo(40, 0);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(0, 0, 16, 0, Math.PI * 2);
    ctx.stroke();
    // Arrow pointing from left (+) to right
    ctx.beginPath();
    ctx.moveTo(-9, 0);
    ctx.lineTo(9, 0);
    ctx.moveTo(4, -4);
    ctx.lineTo(9, 0);
    ctx.lineTo(4, 4);
    ctx.stroke();
  } else if (p.type === "diode" || p.type === "led") {
    const lit = p.type === "led" && frame && (frame.currents[p.id] || 0) > 0.001;
    if (lit) {
      ctx.save();
      ctx.fillStyle = "rgba(156, 255, 58, 0.32)";
      ctx.beginPath();
      ctx.arc(0, 0, 22, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
    ctx.beginPath();
    ctx.moveTo(-40, 0);
    ctx.lineTo(-10, 0);
    ctx.moveTo(10, 0);
    ctx.lineTo(40, 0);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(-10, -10);
    ctx.lineTo(-10, 10);
    ctx.lineTo(10, 0);
    ctx.closePath();
    if (lit) {
      ctx.fillStyle = "#9CFF3A";
      ctx.fill();
    }
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(10, -11);
    ctx.lineTo(10, 11);
    ctx.stroke();
    if (p.type === "led") {
      ctx.beginPath();
      ctx.moveTo(2, -12);
      ctx.lineTo(9, -19);
      ctx.moveTo(8, -9);
      ctx.lineTo(15, -16);
      ctx.stroke();
    }
  } else if (p.type === "switch") {
    ctx.beginPath();
    ctx.moveTo(-40, 0);
    ctx.lineTo(-14, 0);
    ctx.moveTo(14, 0);
    ctx.lineTo(40, 0);
    if (p.closed !== false) {
      ctx.moveTo(-14, 0);
      ctx.lineTo(14, 0);
    } else {
      ctx.moveTo(-14, 0);
      ctx.lineTo(12, -13);
    }
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(-14, 0, 3, 0, Math.PI * 2);
    ctx.arc(14, 0, 3, 0, Math.PI * 2);
    ctx.fill();
  } else if (p.type === "lamp") {
    const iLamp = frame ? frame.currents[p.id] || 0 : 0;
    const power = iLamp * iLamp * getSIValue(p);
    if (power > 0.005) {
      ctx.save();
      ctx.fillStyle = `rgba(250, 204, 21, ${Math.min(0.65, 0.2 + power * 0.8)})`;
      ctx.beginPath();
      ctx.arc(0, 0, 16, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
    ctx.beginPath();
    ctx.moveTo(-40, 0);
    ctx.lineTo(-16, 0);
    ctx.moveTo(16, 0);
    ctx.lineTo(40, 0);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(0, 0, 16, 0, Math.PI * 2);
    ctx.moveTo(-11, -11);
    ctx.lineTo(11, 11);
    ctx.moveTo(11, -11);
    ctx.lineTo(-11, 11);
    ctx.stroke();
  } else if (p.type === "fuse") {
    ctx.beginPath();
    ctx.moveTo(-40, 0);
    ctx.lineTo(-16, 0);
    ctx.moveTo(16, 0);
    ctx.lineTo(40, 0);
    ctx.stroke();
    ctx.beginPath();
    if (p.blown) {
      ctx.strokeStyle = "#ef4444";
      ctx.moveTo(-16, 0);
      ctx.lineTo(-5, -4);
      ctx.moveTo(5, 4);
      ctx.lineTo(16, 0);
    } else {
      ctx.moveTo(-16, 0);
      ctx.quadraticCurveTo(-8, -10, 0, 0);
      ctx.quadraticCurveTo(8, 10, 16, 0);
    }
    ctx.stroke();
  } else if (p.type === "ground") {
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(0, 14);
    ctx.moveTo(-14, 14);
    ctx.lineTo(14, 14);
    ctx.moveTo(-9, 20);
    ctx.lineTo(9, 20);
    ctx.moveTo(-4, 26);
    ctx.lineTo(4, 26);
    ctx.stroke();
  } else if (p.type === "probe") {
    const probes = parts.filter((item) => item.type === "probe");
    const idx = probes.findIndex((item) => item.id === p.id);
    const pColor = isSelected ? "#fbbf24" : PROBE_COLORS[idx % PROBE_COLORS.length];
    ctx.strokeStyle = pColor;
    ctx.fillStyle = pColor;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(14, -14);
    ctx.lineTo(24, -14);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(0, 0, 4, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();

  // Terminal dots
  ctx.save();
  ctx.fillStyle = isSelected ? "#fbbf24" : "#38bdf8";
  for (const pt of getTerminals(p)) {
    ctx.beginPath();
    ctx.arc(pt.x, pt.y, 4, 0, Math.PI * 2);
    ctx.fill();
  }

  // Labels (upright, readable)
  ctx.font = "12px Segoe UI, sans-serif";
  ctx.fillStyle = "#f1f5f9";
  ctx.textAlign = "center";
  const labelY = p.type === "ground" ? p.y + 40 : p.y - 22;
  let text = p.name;
  if (p.type === "switch") {
    text += p.closed !== false ? " (ON)" : " (OFF)";
  } else if (p.type === "fuse" && p.blown) {
    text += " (BLOWN)";
  } else if (PART_DEFAULTS[p.type].units.length > 0) {
    text += ` (${p.value} ${p.unit})`;
  }
  if (frame && p.type === "probe") {
    const node = net.partNodes[p.id][0];
    text = `${p.name}: ${frame.voltages[node].toFixed(2)} V`;
  }
  ctx.fillText(text, p.x, labelY);

  // Show current next to 2-terminal parts when simulated
  if (frame && frame.currents[p.id] !== undefined) {
    ctx.fillStyle = "#9CFF3A";
    ctx.font = "11px Segoe UI, sans-serif";
    ctx.fillText(formatVal(frame.currents[p.id], "A"), p.x, p.y + 32);
  }
  ctx.restore();
}

function drawSchematic() {
  ctx.setTransform(zoom, 0, 0, zoom, 0, 0);
  ctx.clearRect(0, 0, BASE_WIDTH, BASE_HEIGHT);

  const frame = simData ? simData.frames[animStep] : null;
  const net = simData ? simData.net : null;

  // Draw all parts
  for (const p of parts) {
    drawPart(p, p.id === selectedId, frame, net);
  }

  // Draw animated current dots along wires and components
  if (simData && frame && flowCheck.checked) {
    const wireFlows = computeWireCurrents(simData.net, frame);
    for (const [wireId, segs] of Object.entries(wireFlows)) {
      segs.forEach((seg, i) => {
        drawFlowDots(`w_${wireId}_${i}`, seg.x1, seg.y1, seg.x2, seg.y2, seg.current);
      });
    }
    for (const p of parts) {
      if (p.type !== "wire" && frame.currents[p.id] !== undefined) {
        const terms = getTerminals(p);
        drawFlowDots(`p_${p.id}`, terms[0].x, terms[0].y, terms[1].x, terms[1].y, frame.currents[p.id]);
      }
    }
  }

  // Highlight hovered terminal
  const hovered = findTerminalAt(mousePos.x, mousePos.y, 10);
  if (hovered) {
    ctx.save();
    ctx.strokeStyle = "#9CFF3A";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(hovered.x, hovered.y, 7, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  // Preview wire being drawn
  if (wireStart) {
    const endX = hovered ? hovered.x : snapVal(mousePos.x);
    const endY = hovered ? hovered.y : snapVal(mousePos.y);
    ctx.save();
    ctx.strokeStyle = "#9CFF3A";
    ctx.lineWidth = 2;
    ctx.setLineDash([6, 4]);
    ctx.beginPath();
    ctx.moveTo(wireStart.x, wireStart.y);
    ctx.lineTo(endX, endY);
    ctx.stroke();
    ctx.restore();
  }
}

function getScopeTraces() {
  if (!simData) return [];
  const { net, frames } = simData;
  const probes = parts.filter((p) => p.type === "probe");
  const traces = [];

  if (probes.length > 0) {
    probes.forEach((probe, idx) => {
      const node = net.partNodes[probe.id][0];
      traces.push({
        label: `${probe.name} · V(n${node})`,
        color: PROBE_COLORS[idx % PROBE_COLORS.length],
        unit: "V",
        values: frames.map((f) => f.voltages[node])
      });
    });
  } else {
    // Auto-pick first non-ground node voltage and first component current
    if (net.nodeCount >= 1) {
      traces.push({
        label: "Probe 1 · V(n1)",
        color: PROBE_COLORS[0],
        unit: "V",
        values: frames.map((f) => f.voltages[1])
      });
    }
    const firstLoad = parts.find((p) =>
      ["resistor", "capacitor", "inductor", "lamp", "diode", "led"].includes(p.type)
    );
    if (firstLoad) {
      traces.push({
        label: `Probe 2 · I(${firstLoad.name})`,
        color: PROBE_COLORS[1],
        unit: "A",
        values: frames.map((f) => f.currents[firstLoad.id] || 0)
      });
    }
  }
  return traces;
}

function drawScope() {
  const w = scopeCanvas.width;
  const h = scopeCanvas.height;
  scopeCtx.clearRect(0, 0, w, h);

  // Center 0V axis line
  scopeCtx.strokeStyle = "#234a7c";
  scopeCtx.lineWidth = 1;
  scopeCtx.beginPath();
  scopeCtx.moveTo(0, h / 2);
  scopeCtx.lineTo(w, h / 2);
  scopeCtx.moveTo(w / 2, 0);
  scopeCtx.lineTo(w / 2, h);
  scopeCtx.stroke();

  const traces = getScopeTraces();
  if (traces.length === 0) {
    scopeLegend.innerHTML =
      '<li><i style="--c:#9CFF3A"></i>Probe 1 · V(n1)</li>' +
      '<li><i style="--c:#FFB74D"></i>Probe 2 · I(R1)</li>';
    return;
  }

  const msPerDiv = parseFloat(scopeTimeSelect.value) || 1;
  const voltsPerDiv = parseFloat(scopeVoltsSelect.value) || 1;
  const totalMs = 8 * msPerDiv;
  const pxPerVolt = h / (6 * voltsPerDiv);
  const curMs = simData.frames[animStep] ? simData.frames[animStep].t * 1000 : 0;
  const winStart = Math.floor(curMs / totalMs) * totalMs;

  // Draw each trace
  traces.forEach((trace) => {
    scopeCtx.strokeStyle = trace.color;
    scopeCtx.lineWidth = 2;
    scopeCtx.beginPath();

    if (simData.mode === "dc") {
      const y = h / 2 - trace.values[0] * pxPerVolt;
      scopeCtx.moveTo(0, y);
      scopeCtx.lineTo(w, y);
    } else {
      let started = false;
      for (let i = 0; i < trace.values.length; i++) {
        const tMs = simData.frames[i].t * 1000;
        if (tMs < winStart || tMs > winStart + totalMs) continue;
        const x = ((tMs - winStart) / totalMs) * w;
        const y = h / 2 - trace.values[i] * pxPerVolt;
        if (!started) {
          scopeCtx.moveTo(x, y);
          started = true;
        } else {
          scopeCtx.lineTo(x, y);
        }
      }
    }
    scopeCtx.stroke();
  });

  // Playback cursor in AC transient mode
  if (simData.mode === "transient" && simData.frames[animStep]) {
    const cx = ((curMs - winStart) / totalMs) * w;
    scopeCtx.strokeStyle = "rgba(255, 255, 255, 0.35)";
    scopeCtx.lineWidth = 1;
    scopeCtx.beginPath();
    scopeCtx.moveTo(cx, 0);
    scopeCtx.lineTo(cx, h);
    scopeCtx.stroke();
  }

  // Update legend with current value
  scopeLegend.innerHTML = traces
    .map((tr) => {
      const val = tr.values[Math.min(animStep, tr.values.length - 1)] || 0;
      return `<li><i style="--c:${tr.color}"></i>${tr.label}: ${formatVal(val, tr.unit)}</li>`;
    })
    .join("");
}

function drawAll() {
  drawSchematic();
  drawScope();
}

/* 8. UI SYNC HELPERS */
function updatePropsPanel() {
  const selected = parts.find((p) => p.id === selectedId);
  if (!selected) {
    propsEmpty.style.display = "block";
    propsFields.style.display = "none";
    return;
  }

  propsEmpty.style.display = "none";
  propsFields.style.display = "flex";
  propName.value = selected.name;

  const validUnits = PART_DEFAULTS[selected.type].units;
  const hasVal = validUnits.length > 0;
  propValue.disabled = !hasVal;
  propUnit.disabled = !hasVal;
  propValue.value = selected.value;

  for (const opt of propUnit.options) {
    opt.disabled = hasVal && !validUnits.includes(opt.value);
  }
  propUnit.value = selected.unit;
}

function updateNodeCount() {
  const net = buildCircuitNet();
  nodeCountLabel.textContent = `Nodes: ${net.nodeCount}`;
}

function setActiveTool(type) {
  activeTool = activeTool === type ? null : type;
  partButtons.forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.type === activeTool);
  });
  canvas.style.cursor = activeTool === "wire" ? "crosshair" : activeTool ? "copy" : "default";
  if (activeTool === "wire") {
    footerMsg.textContent = "Wire mode: click two points or terminals to draw a wire (Esc to cancel).";
  } else if (activeTool) {
    footerMsg.textContent = `Click on the canvas to place ${activeTool}.`;
  }
}

function setZoom(newZoom) {
  zoom = Math.min(2, Math.max(0.5, newZoom));
  canvas.width = BASE_WIDTH * zoom;
  canvas.height = BASE_HEIGHT * zoom;
  canvas.style.backgroundSize = `${GRID * zoom}px ${GRID * zoom}px`;
  zoomLabel.textContent = Math.round(zoom * 100) + "%";
  drawAll();
}

function refreshAll() {
  updatePropsPanel();
  updateNodeCount();
  drawAll();
}

/* 9. EVENT LISTENERS */
// Toolbar buttons
btnNew.addEventListener("click", () => {
  parts = [];
  selectedId = null;
  wireStart = null;
  stopSimulation(false);
  pushHistory();
  footerMsg.textContent = "New schematic. Place a ground and a source to begin.";
  refreshAll();
});

btnSave.addEventListener("click", () => {
  try {
    localStorage.setItem("circuitlab_save", JSON.stringify(parts));
    footerMsg.textContent = "Circuit saved to browser storage.";
  } catch {
    footerMsg.textContent = "Could not save to browser storage.";
  }
});

btnLoad.addEventListener("click", () => {
  let saved = null;
  try {
    saved = localStorage.getItem("circuitlab_save");
  } catch {
    saved = null;
  }
  if (saved) {
    try {
      parts = JSON.parse(saved);
      nextId = parts.reduce((m, p) => Math.max(m, p.id + 1), 1);
      selectedId = null;
      footerMsg.textContent = "Saved circuit loaded.";
    } catch {
      loadSampleCircuit();
      footerMsg.textContent = "Saved data invalid; loaded sample RC circuit.";
    }
  } else {
    loadSampleCircuit();
    footerMsg.textContent = "Loaded sample RC circuit (no saved circuit found).";
  }
  stopSimulation(false);
  pushHistory();
  refreshAll();
});

btnUndo.addEventListener("click", () => {
  if (historyIndex > 0) {
    historyIndex--;
    restoreSnapshot(history[historyIndex]);
    updateUndoButtons();
    footerMsg.textContent = "Undid last change.";
  }
});

btnRedo.addEventListener("click", () => {
  if (historyIndex < history.length - 1) {
    historyIndex++;
    restoreSnapshot(history[historyIndex]);
    updateUndoButtons();
    footerMsg.textContent = "Redid change.";
  }
});

btnRun.addEventListener("click", () => {
  if (simState === "paused" && simData) {
    simState = "running";
    statusBadge.textContent = "Running";
    statusBadge.className = "status running";
    footerMsg.textContent = "Simulation resumed.";
    startAnimationLoop();
  } else {
    runSimulation();
  }
});

btnPause.addEventListener("click", () => {
  if (simState !== "running") return;
  stopAnimationLoop();
  simState = "paused";
  statusBadge.textContent = "Paused";
  statusBadge.className = "status idle";
  footerMsg.textContent = "Simulation paused.";
});

btnReset.addEventListener("click", () => stopSimulation(true));

modeSelect.addEventListener("change", () => {
  if (simState === "running" || simState === "paused") runSimulation();
});

// Zoom and toggles
btnZoomIn.addEventListener("click", () => setZoom(zoom + 0.25));
btnZoomOut.addEventListener("click", () => setZoom(zoom - 0.25));
flowCheck.addEventListener("change", drawAll);
scopeTimeSelect.addEventListener("change", drawScope);
scopeVoltsSelect.addEventListener("change", drawScope);

// Palette drag-and-drop + click selection
partButtons.forEach((btn) => {
  btn.addEventListener("dragstart", (e) => {
    e.dataTransfer.setData("text/plain", btn.dataset.type);
  });
  btn.addEventListener("click", () => setActiveTool(btn.dataset.type));
});

canvas.addEventListener("dragover", (e) => e.preventDefault());

canvas.addEventListener("drop", (e) => {
  e.preventDefault();
  const type = e.dataTransfer.getData("text/plain");
  if (!PART_DEFAULTS[type]) return;
  const pt = getCanvasPoint(e.clientX, e.clientY);
  const part = createPart(type, pt.x, pt.y);
  parts.push(part);
  selectedId = part.id;
  stopSimulation(false);
  pushHistory();
  footerMsg.textContent = `Added ${part.name}.`;
  refreshAll();
});

// Schematic canvas mouse interactions
canvas.addEventListener("mousedown", (e) => {
  if (e.button !== 0) return;
  const pt = getCanvasPoint(e.clientX, e.clientY);
  mousePos = pt;

  // 1) Placing a chosen palette component on click
  if (activeTool && activeTool !== "wire") {
    const part = createPart(activeTool, pt.x, pt.y);
    parts.push(part);
    selectedId = part.id;
    setActiveTool(null);
    stopSimulation(false);
    pushHistory();
    refreshAll();
    return;
  }

  const term = findTerminalAt(pt.x, pt.y, 10);

  // 2) Finish or start a wire
  if (wireStart) {
    const endX = term ? term.x : snapVal(pt.x);
    const endY = term ? term.y : snapVal(pt.y);
    if (Math.hypot(endX - wireStart.x, endY - wireStart.y) >= 8) {
      const wire = createPart("wire", 0, 0);
      wire.x1 = wireStart.x;
      wire.y1 = wireStart.y;
      wire.x2 = endX;
      wire.y2 = endY;
      parts.push(wire);
      selectedId = wire.id;
      stopSimulation(false);
      pushHistory();
    }
    wireStart = null;
    refreshAll();
    return;
  }

  if (activeTool === "wire" || term) {
    const sx = term ? term.x : snapVal(pt.x);
    const sy = term ? term.y : snapVal(pt.y);
    wireStart = { x: sx, y: sy };
    drawAll();
    return;
  }

  // 3) Select and start dragging an existing part
  const hit = findPartAt(pt.x, pt.y);
  if (hit) {
    selectedId = hit.id;
    if (hit.type === "switch") {
      footerMsg.textContent = "Double-click switch (or press Space) to toggle ON/OFF.";
    }
    dragInfo = {
      id: hit.id,
      startX: pt.x,
      startY: pt.y,
      origX: hit.x,
      origY: hit.y,
      origX1: hit.x1,
      origY1: hit.y1,
      origX2: hit.x2,
      origY2: hit.y2,
      moved: false
    };
  } else {
    selectedId = null;
  }
  refreshAll();
});

canvas.addEventListener("mousemove", (e) => {
  const pt = getCanvasPoint(e.clientX, e.clientY);
  mousePos = pt;
  coordsLabel.textContent = `x: ${Math.round(pt.x)}, y: ${Math.round(pt.y)}`;

  if (dragInfo) {
    const p = parts.find((item) => item.id === dragInfo.id);
    if (p) {
      const dx = pt.x - dragInfo.startX;
      const dy = pt.y - dragInfo.startY;
      if (Math.abs(dx) > 3 || Math.abs(dy) > 3) dragInfo.moved = true;

      if (p.type === "wire") {
        const sdx = snapVal(dragInfo.origX1 + dx) - dragInfo.origX1;
        const sdy = snapVal(dragInfo.origY1 + dy) - dragInfo.origY1;
        p.x1 = dragInfo.origX1 + sdx;
        p.y1 = dragInfo.origY1 + sdy;
        p.x2 = dragInfo.origX2 + sdx;
        p.y2 = dragInfo.origY2 + sdy;
      } else {
        p.x = snapVal(dragInfo.origX + dx);
        p.y = snapVal(dragInfo.origY + dy);
      }
      updateNodeCount();
    }
  }
  drawAll();
});

window.addEventListener("mouseup", (e) => {
  if (dragInfo) {
    if (dragInfo.moved) {
      stopSimulation(false);
      pushHistory();
      updateNodeCount();
    }
    dragInfo = null;
  }

  // If user dragged to draw a wire, finish on mouseup
  if (wireStart && e.target === canvas) {
    const pt = getCanvasPoint(e.clientX, e.clientY);
    const term = findTerminalAt(pt.x, pt.y, 10);
    const endX = term ? term.x : snapVal(pt.x);
    const endY = term ? term.y : snapVal(pt.y);
    const draggedDist = Math.hypot(endX - wireStart.x, endY - wireStart.y);

    if (draggedDist >= 15) {
      const wire = createPart("wire", 0, 0);
      wire.x1 = wireStart.x;
      wire.y1 = wireStart.y;
      wire.x2 = endX;
      wire.y2 = endY;
      parts.push(wire);
      selectedId = wire.id;
      wireStart = null;
      stopSimulation(false);
      pushHistory();
      refreshAll();
    }
  }
});

// Properties panel editing
propName.addEventListener("input", () => {
  const p = parts.find((item) => item.id === selectedId);
  if (!p) return;
  p.name = propName.value;
  drawAll();
});

propName.addEventListener("change", () => pushHistory());

propValue.addEventListener("input", () => {
  const p = parts.find((item) => item.id === selectedId);
  if (!p) return;
  p.value = parseFloat(propValue.value) || 0;
  if (simState === "running") runSimulation();
  else drawAll();
});

propValue.addEventListener("change", () => pushHistory());

propUnit.addEventListener("change", () => {
  const p = parts.find((item) => item.id === selectedId);
  if (!p) return;
  p.unit = propUnit.value;
  pushHistory();
  if (simState === "running") runSimulation();
  else drawAll();
});

propDt.addEventListener("change", () => {
  if (simState === "running") runSimulation();
});

propDuration.addEventListener("change", () => {
  if (simState === "running") runSimulation();
});

btnDelete.addEventListener("click", () => {
  if (selectedId === null) return;
  parts = parts.filter((p) => p.id !== selectedId);
  selectedId = null;
  stopSimulation(false);
  pushHistory();
  refreshAll();
});

// Double-click a Switch to toggle ON/OFF
canvas.addEventListener("dblclick", (e) => {
  const pt = getCanvasPoint(e.clientX, e.clientY);
  const hit = findPartAt(pt.x, pt.y);
  if (hit && hit.type === "switch") {
    hit.closed = !(hit.closed !== false);
    pushHistory();
    if (simState === "running") runSimulation();
    else refreshAll();
  }
});

// Keyboard shortcuts (R to rotate, Space to toggle switch, Delete to remove, Escape to cancel)
window.addEventListener("keydown", (e) => {
  if (document.activeElement && ["INPUT", "SELECT", "TEXTAREA"].includes(document.activeElement.tagName)) {
    return;
  }

  if (e.key === "Escape") {
    wireStart = null;
    if (activeTool) setActiveTool(null);
    drawAll();
  } else if (e.key === " " && selectedId !== null) {
    const p = parts.find((item) => item.id === selectedId);
    if (p && p.type === "switch") {
      e.preventDefault();
      p.closed = !(p.closed !== false);
      pushHistory();
      if (simState === "running") runSimulation();
      else refreshAll();
    }
  } else if ((e.key === "r" || e.key === "R") && selectedId !== null) {
    const p = parts.find((item) => item.id === selectedId);
    if (p && p.type !== "wire") {
      p.angle = (p.angle + 90) % 360;
      stopSimulation(false);
      pushHistory();
      refreshAll();
    }
  } else if ((e.key === "Delete" || e.key === "Backspace") && selectedId !== null) {
    btnDelete.click();
  } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
    e.preventDefault();
    btnUndo.click();
  } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "y") {
    e.preventDefault();
    btnRedo.click();
  }
});

/* 10. INITIALIZE */
pushHistory();
refreshAll();
