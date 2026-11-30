/* =========================================================
   scope.js - Oscilloscope trace extraction & waveform plot
   ========================================================= */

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

  // Center 0V axis lines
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

  if (simData.mode === "transient" && simData.frames[animStep]) {
    const cx = ((curMs - winStart) / totalMs) * w;
    scopeCtx.strokeStyle = "rgba(255, 255, 255, 0.35)";
    scopeCtx.lineWidth = 1;
    scopeCtx.beginPath();
    scopeCtx.moveTo(cx, 0);
    scopeCtx.lineTo(cx, h);
    scopeCtx.stroke();
  }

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
