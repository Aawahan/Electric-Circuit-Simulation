/* =========================================================
   schematic.js - Canvas rendering for parts, wires, and flow
   ========================================================= */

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

function drawCircleBody() {
  ctx.beginPath();
  ctx.moveTo(-40, 0);
  ctx.lineTo(-16, 0);
  ctx.moveTo(16, 0);
  ctx.lineTo(40, 0);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(0, 0, 16, 0, Math.PI * 2);
  ctx.stroke();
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
    for (let i = 0; i < 4; i++) ctx.arc(-18 + i * 12, 0, 6, Math.PI, 0, false);
    ctx.lineTo(40, 0);
    ctx.stroke();
  } else if (p.type === "vsource") {
    drawCircleBody();
    ctx.beginPath();
    ctx.moveTo(-10, 0);
    ctx.lineTo(-4, 0);
    ctx.moveTo(-7, -3);
    ctx.lineTo(-7, 3);
    ctx.moveTo(4, 0);
    ctx.lineTo(10, 0);
    ctx.stroke();
  } else if (p.type === "acsource") {
    drawCircleBody();
    ctx.beginPath();
    ctx.moveTo(-10, 0);
    ctx.quadraticCurveTo(-5, -9, 0, 0);
    ctx.quadraticCurveTo(5, 9, 10, 0);
    ctx.stroke();
  } else if (p.type === "isource") {
    drawCircleBody();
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
    ctx.moveTo(-14, 0);
    if (p.closed !== false) ctx.lineTo(14, 0);
    else ctx.lineTo(12, -13);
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
    drawCircleBody();
    ctx.beginPath();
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

  // Terminal dots and component labels
  ctx.save();
  ctx.fillStyle = isSelected ? "#fbbf24" : "#38bdf8";
  for (const pt of getTerminals(p)) {
    ctx.beginPath();
    ctx.arc(pt.x, pt.y, 4, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.font = "12px Segoe UI, sans-serif";
  ctx.fillStyle = "#f1f5f9";
  ctx.textAlign = "center";
  const labelY = p.type === "ground" ? p.y + 40 : p.y - 22;
  let text = p.name;
  if (p.type === "switch") text += p.closed !== false ? " (ON)" : " (OFF)";
  else if (p.type === "fuse" && p.blown) text += " (BLOWN)";
  else if (PART_DEFAULTS[p.type].units.length > 0) text += ` (${p.value} ${p.unit})`;

  if (frame && p.type === "probe") {
    const node = net.partNodes[p.id][0];
    text = `${p.name}: ${frame.voltages[node].toFixed(2)} V`;
  }
  ctx.fillText(text, p.x, labelY);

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

  for (const p of parts) {
    drawPart(p, p.id === selectedId, frame, net);
  }

  if (simData && frame && flowCheck.checked) {
    const wireFlows = computeWireCurrents(simData.net, frame);
    for (const [wireId, segs] of Object.entries(wireFlows)) {
      segs.forEach((seg, i) => drawFlowDots(`w_${wireId}_${i}`, seg.x1, seg.y1, seg.x2, seg.y2, seg.current));
    }
    for (const p of parts) {
      if (p.type !== "wire" && frame.currents[p.id] !== undefined) {
        const terms = getTerminals(p);
        drawFlowDots(`p_${p.id}`, terms[0].x, terms[0].y, terms[1].x, terms[1].y, frame.currents[p.id]);
      }
    }
  }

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
