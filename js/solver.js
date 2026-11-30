/* =========================================================
   solver.js - MNA circuit solver, wire KCL & simulation loop
   ========================================================= */

function solveLinearSystem(A, b) {
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]]);

  for (let col = 0; col < n; col++) {
    let maxRow = col;
    for (let r = col + 1; r < n; r++) {
      if (Math.abs(M[r][col]) > Math.abs(M[maxRow][col])) maxRow = r;
    }
    if (Math.abs(M[maxRow][col]) < 1e-12) return null;

    [M[col], M[maxRow]] = [M[maxRow], M[col]];

    for (let r = col + 1; r < n; r++) {
      const factor = M[r][col] / M[col][col];
      for (let c = col; c <= n; c++) {
        M[r][c] -= factor * M[col][c];
      }
    }
  }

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
    for (let i = 0; i < N; i++) A[i][i] += 1e-12; // Prevent floating-node singularity

    const stampG = (na, nb, G) => {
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
        stampG(na, nb, 1 / Math.max(1e-6, getSIValue(p)));
      } else if (p.type === "switch") {
        stampG(na, nb, p.closed !== false ? 1e3 : 1e-12);
      } else if (p.type === "fuse") {
        stampG(na, nb, p.blown ? 1e-12 : 1e3);
      } else if (p.type === "diode" || p.type === "led") {
        if (diodeOn[p.id]) {
          const G = 0.1; // 10 Ω forward resistance
          const Ieq = G * getSIValue(p);
          stampG(na, nb, G);
          if (na > 0) rhs[na - 1] += Ieq;
          if (nb > 0) rhs[nb - 1] -= Ieq;
        } else {
          stampG(na, nb, 1e-9);
        }
      } else if (p.type === "capacitor") {
        if (simMode === "dc") {
          stampG(na, nb, 1e-12);
        } else {
          const G = Math.max(1e-12, getSIValue(p)) / dt;
          const Ieq = G * (prevState.capV[p.id] || 0);
          stampG(na, nb, G);
          if (na > 0) rhs[na - 1] += Ieq;
          if (nb > 0) rhs[nb - 1] -= Ieq;
        }
      } else if (p.type === "inductor") {
        if (simMode === "dc") {
          stampG(na, nb, 1e3);
        } else {
          const G = dt / Math.max(1e-9, getSIValue(p));
          const iPrev = prevState.indI[p.id] || 0;
          stampG(na, nb, G);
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
      const dv = (na > 0 ? x[na - 1] : 0) - (nb > 0 ? x[nb - 1] : 0);
      const shouldBeOn = dv > getSIValue(d);
      if (Boolean(diodeOn[d.id]) !== shouldBeOn) {
        diodeOn[d.id] = shouldBeOn;
        changed = true;
      }
    }
    for (const f of fuses) {
      if (f.blown) continue;
      const [na, nb] = net.partNodes[f.id];
      const dv = (na > 0 ? x[na - 1] : 0) - (nb > 0 ? x[nb - 1] : 0);
      if (Math.abs(dv * 1e3) > Math.max(1e-6, getSIValue(f))) {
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
      currents[p.id] =
        simMode === "dc"
          ? dv * 1e-12
          : (Math.max(1e-12, getSIValue(p)) / dt) * (dv - (prevState.capV[p.id] || 0));
    } else if (p.type === "inductor") {
      currents[p.id] =
        simMode === "dc"
          ? dv * 1e3
          : (dt / Math.max(1e-9, getSIValue(p))) * dv + (prevState.indI[p.id] || 0);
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

  for (let nodeId = 0; nodeId <= net.nodeCount; nodeId++) {
    const nodeWires = wires.filter(
      (w) => net.partNodes[w.id] && net.partNodes[w.id][0] === nodeId
    );
    if (nodeWires.length === 0) continue;

    const nodePoints = net.points.filter((pt) => {
      const nodes = net.partNodes[pt.partId];
      return nodes && nodes[pt.termIdx] === nodeId;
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
          segments.push({ wireId: w.id, x1: stops[i].x, y1: stops[i].y, x2: stops[i + 1].x, y2: stops[i + 1].y, current: 0 });
          addEdge(a, b, segments.length - 1, 1);
        }
      }
    }

    const inject = {};
    for (const p of parts) {
      if (p.type === "wire" || p.type === "ground" || p.type === "probe") continue;
      const I = frame.currents[p.id] || 0;
      const terms = getTerminals(p);
      const nodes = net.partNodes[p.id];
      if (!nodes || nodes.length < 2) continue;
      if (nodes[0] === nodeId) inject[key(terms[0].x, terms[0].y)] = (inject[key(terms[0].x, terms[0].y)] || 0) - I;
      if (nodes[1] === nodeId) inject[key(terms[1].x, terms[1].y)] = (inject[key(terms[1].x, terms[1].y)] || 0) + I;
    }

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

  parts.forEach((p) => {
    if (p.type === "fuse") p.blown = false;
  });

  const mode = modeSelect.value;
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
      const frame = solveStep(net, "transient", dtSec, state, s * dtSec);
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
  footerMsg.textContent = blownFuse
    ? `Fuse ${blownFuse.name} blew (> ${blownFuse.value} ${blownFuse.unit})!`
    : mode === "dc"
      ? `DC simulation running (${net.nodeCount} node${net.nodeCount === 1 ? "" : "s"}).`
      : `AC transient simulation running (${frames.length - 1} steps).`;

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
