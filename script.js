/* =========================================================
   script.js - CircuitLab entry point (initializes app)
   Modules loaded in index.html before this file:
   1. js/state.js      - DOM elements, defaults, shared state
   2. js/parts.js      - Component creation, geometry, units
   3. js/history.js    - Undo/redo snapshots & sample circuit
   4. js/netlist.js    - Union-Find electrical node builder
   5. js/solver.js     - MNA DC/AC solver & KCL wire flows
   6. js/schematic.js  - Canvas schematic & flow dot renderer
   7. js/scope.js      - Oscilloscope waveform & legend plot
   8. js/events.js     - UI helpers & mouse/keyboard events
   ========================================================= */

pushHistory();
refreshAll();
