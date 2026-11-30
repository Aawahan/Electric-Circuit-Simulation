/* =========================================================
   state.js - DOM elements, component defaults, and app state
   ========================================================= */

// DOM references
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

// Constants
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

// Editor state
let parts = [];
let nextId = 1;
let selectedId = null;
let activeTool = null; // "wire" or a part type to place on click
let zoom = 1;

// Undo/Redo history
let history = [];
let historyIndex = -1;

// Mouse / Wire interaction state
let wireStart = null;
let mousePos = { x: 0, y: 0 };
let dragInfo = null;

// Simulation state
let simState = "idle"; // "idle" | "running" | "paused" | "error"
let simData = null;    // { mode, net, frames, dtMs, durationMs }
let animFrameId = null;
let animStep = 0;
let flowPos = {};
