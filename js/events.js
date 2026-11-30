/* =========================================================
   events.js - UI sync helpers, mouse/keyboard/button events
   ========================================================= */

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
  nodeCountLabel.textContent = `Nodes: ${buildCircuitNet().nodeCount}`;
}

function setActiveTool(type) {
  activeTool = activeTool === type ? null : type;
  partButtons.forEach((btn) => btn.classList.toggle("active", btn.dataset.type === activeTool));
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

function finishWire(start, endX, endY) {
  const wire = createPart("wire", 0, 0);
  wire.x1 = start.x;
  wire.y1 = start.y;
  wire.x2 = endX;
  wire.y2 = endY;
  parts.push(wire);
  selectedId = wire.id;
  stopSimulation(false);
  pushHistory();
}

function toggleSwitch(part) {
  part.closed = !(part.closed !== false);
  pushHistory();
  if (simState === "running") runSimulation();
  else refreshAll();
}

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
  btn.addEventListener("dragstart", (e) => e.dataTransfer.setData("text/plain", btn.dataset.type));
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

// Canvas mouse interactions
canvas.addEventListener("mousedown", (e) => {
  if (e.button !== 0) return;
  const pt = getCanvasPoint(e.clientX, e.clientY);
  mousePos = pt;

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

  if (wireStart) {
    const endX = term ? term.x : snapVal(pt.x);
    const endY = term ? term.y : snapVal(pt.y);
    if (Math.hypot(endX - wireStart.x, endY - wireStart.y) >= 8) {
      finishWire(wireStart, endX, endY);
    }
    wireStart = null;
    refreshAll();
    return;
  }

  if (activeTool === "wire" || term) {
    wireStart = { x: term ? term.x : snapVal(pt.x), y: term ? term.y : snapVal(pt.y) };
    drawAll();
    return;
  }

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

  if (wireStart && e.target === canvas) {
    const pt = getCanvasPoint(e.clientX, e.clientY);
    const term = findTerminalAt(pt.x, pt.y, 10);
    const endX = term ? term.x : snapVal(pt.x);
    const endY = term ? term.y : snapVal(pt.y);
    if (Math.hypot(endX - wireStart.x, endY - wireStart.y) >= 15) {
      finishWire(wireStart, endX, endY);
      wireStart = null;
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

canvas.addEventListener("dblclick", (e) => {
  const pt = getCanvasPoint(e.clientX, e.clientY);
  const hit = findPartAt(pt.x, pt.y);
  if (hit && hit.type === "switch") toggleSwitch(hit);
});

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
      toggleSwitch(p);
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
