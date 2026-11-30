/* =========================================================
   history.js - Undo/Redo snapshots and sample RC circuit
   ========================================================= */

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
