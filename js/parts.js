/* =========================================================
   parts.js - Component creation, geometry, hit-testing, units
   ========================================================= */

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
  return v;
}

function formatVal(num, unit) {
  if (!Number.isFinite(num)) return "0 " + unit;
  const abs = Math.abs(num);
  if (abs > 0 && abs < 1e-3) return (num * 1e6).toFixed(1) + " µ" + unit;
  if (abs > 0 && abs < 1) return (num * 1e3).toFixed(1) + " m" + unit;
  if (abs >= 1e3) return (num / 1e3).toFixed(2) + " k" + unit;
  return num.toFixed(2) + " " + unit;
}
