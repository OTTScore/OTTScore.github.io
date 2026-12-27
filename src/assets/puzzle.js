import { trackEvent } from "./analytics.js";

// Three verified solvable 5x5 "connect the same color balls" levels.
// Each pair contains [[rowA, colA], [rowB, colB]] with guaranteed non-crossing orthogonal solutions.
const LEVELS = [
  {
    size: 5,
    pairs: [
      { id: "red", color: "#ef4444", points: [[0, 0], [0, 4]] },
      { id: "blue", color: "#38bdf8", points: [[1, 0], [4, 2]] },
      { id: "amber", color: "#f5c518", points: [[1, 1], [3, 1]] },
      { id: "green", color: "#22c55e", points: [[1, 3], [4, 3]] },
    ],
  },
  {
    size: 5,
    pairs: [
      { id: "red", color: "#ef4444", points: [[0, 0], [2, 3]] },
      { id: "blue", color: "#38bdf8", points: [[0, 4], [4, 2]] },
      { id: "green", color: "#22c55e", points: [[1, 0], [3, 3]] },
      { id: "amber", color: "#f5c518", points: [[2, 0], [4, 1]] },
    ],
  },
  {
    size: 5,
    pairs: [
      { id: "red", color: "#ef4444", points: [[0, 0], [0, 4]] },
      { id: "purple", color: "#a855f7", points: [[1, 0], [4, 2]] },
      { id: "blue", color: "#38bdf8", points: [[1, 1], [2, 2]] },
      { id: "amber", color: "#f5c518", points: [[1, 2], [4, 3]] },
      { id: "green", color: "#22c55e", points: [[1, 4], [4, 4]] },
    ],
  },
];

const SVG_NS = "http://www.w3.org/2000/svg";
const CELL = 64;

function keyOf(r, c) {
  return `${r},${c}`;
}

function sameCell(a, b) {
  return a && b && a[0] === b[0] && a[1] === b[1];
}

function isAdjacent(a, b) {
  return Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) === 1;
}

function createEl(tag, attrs = {}) {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    el.setAttribute(k, String(v));
  }
  return el;
}

function initPuzzleWidget(section) {
  const board = section.querySelector("[data-puzzle-board]");
  const statusEl = section.querySelector("[data-puzzle-status]");
  const levelLabel = section.querySelector("[data-puzzle-level-label]");
  const resetBtn = section.querySelector("[data-puzzle-reset]");
  const nextBtn = section.querySelector("[data-puzzle-next]");
  const placement = board?.dataset.puzzlePlacement || "unknown";

  if (!board) return;

  let levelIndex = 0;
  let paths = new Map(); // pair.id -> Array<[r,c]>
  let draggingId = null;
  let startedThisLevel = false;
  let solvedThisLevel = false;

  const svg = createEl("svg", {
    viewBox: `0 0 ${CELL * 5} ${CELL * 5}`,
    role: "img",
    "aria-label": "5 by 5 color ball connecting puzzle",
  });
  board.innerHTML = "";
  board.appendChild(svg);

  function getLevel() {
    return LEVELS[levelIndex];
  }

  function findEndpointColor(r, c) {
    for (const pair of getLevel().pairs) {
      if (sameCell(pair.points[0], [r, c]) || sameCell(pair.points[1], [r, c])) {
        return pair;
      }
    }
    return null;
  }

  function findOwner(r, c) {
    for (const [id, cells] of paths.entries()) {
      if (cells.some((cell) => cell[0] === r && cell[1] === c)) {
        return id;
      }
    }
    return null;
  }

  function isPairComplete(pair) {
    const cells = paths.get(pair.id);
    if (!cells || cells.length < 2) return false;
    const first = cells[0];
    const last = cells[cells.length - 1];
    return (
      (sameCell(first, pair.points[0]) && sameCell(last, pair.points[1])) ||
      (sameCell(first, pair.points[1]) && sameCell(last, pair.points[0]))
    );
  }

  function countComplete() {
    return getLevel().pairs.filter(isPairComplete).length;
  }

  function updateStatus() {
    const level = getLevel();
    const done = countComplete();
    const total = level.pairs.length;

    if (levelLabel) {
      levelLabel.textContent = `Level ${levelIndex + 1} of ${LEVELS.length}`;
    }

    if (!statusEl) return;

    if (done === total) {
      statusEl.textContent = `Solved! ${total}/${total} pairs connected — try the next level or get the full app!`;
      statusEl.classList.add("solved");
      if (!solvedThisLevel) {
        solvedThisLevel = true;
        trackEvent("mini_puzzle_complete", { level: levelIndex + 1, placement });
      }
    } else {
      statusEl.textContent = `${done}/${total} pairs connected. Drag matching balls together.`;
      statusEl.classList.remove("solved");
    }
  }

  function render() {
    const level = getLevel();
    const viewSize = CELL * level.size;
    svg.setAttribute("viewBox", `0 0 ${viewSize} ${viewSize}`);
    svg.innerHTML = "";

    // Grid cells
    for (let r = 0; r < level.size; r++) {
      for (let c = 0; c < level.size; c++) {
        svg.appendChild(
          createEl("rect", {
            x: c * CELL + 2,
            y: r * CELL + 2,
            width: CELL - 4,
            height: CELL - 4,
            rx: 10,
            fill: "rgba(255,255,255,0.035)",
            stroke: "rgba(255,255,255,0.08)",
            "stroke-width": 1,
          })
        );
      }
    }

    // Paths
    for (const pair of level.pairs) {
      const cells = paths.get(pair.id);
      if (!cells || cells.length < 2) continue;
      const d = cells
        .map(([r, c], i) => `${i === 0 ? "M" : "L"} ${c * CELL + CELL / 2} ${r * CELL + CELL / 2}`)
        .join(" ");
      svg.appendChild(
        createEl("path", {
          d,
          fill: "none",
          stroke: pair.color,
          "stroke-width": 18,
          "stroke-linecap": "round",
          "stroke-linejoin": "round",
          opacity: isPairComplete(pair) ? "0.9" : "0.7",
        })
      );
    }

    // Colored ball endpoints
    for (const pair of level.pairs) {
      for (const [r, c] of pair.points) {
        const cx = c * CELL + CELL / 2;
        const cy = r * CELL + CELL / 2;
        svg.appendChild(
          createEl("circle", {
            cx,
            cy,
            r: 19,
            fill: pair.color,
            stroke: "#0b0f19",
            "stroke-width": 3,
          })
        );
        svg.appendChild(
          createEl("circle", {
            cx: cx - 5,
            cy: cy - 5,
            r: 5,
            fill: "rgba(255,255,255,0.38)",
          })
        );
      }
    }

    updateStatus();
  }

  function cellFromPointer(event) {
    const rect = svg.getBoundingClientRect();
    const level = getLevel();
    const x = event.clientX - rect.left;
    const y = event.clientY - rect.top;
    const col = Math.floor((x / rect.width) * level.size);
    const row = Math.floor((y / rect.height) * level.size);
    if (row < 0 || row >= level.size || col < 0 || col >= level.size) return null;
    return [row, col];
  }

  function handlePointerDown(event) {
    const cell = cellFromPointer(event);
    if (!cell) return;
    const [r, c] = cell;

    const endpoint = findEndpointColor(r, c);
    if (endpoint) {
      draggingId = endpoint.id;
      paths.set(endpoint.id, [[r, c]]);
      if (!startedThisLevel) {
        startedThisLevel = true;
        trackEvent("mini_puzzle_start", { level: levelIndex + 1, placement });
      }
      svg.setPointerCapture?.(event.pointerId);
      render();
      return;
    }

    const ownerId = findOwner(r, c);
    if (ownerId) {
      const cells = paths.get(ownerId) || [];
      const idx = cells.findIndex((pt) => pt[0] === r && pt[1] === c);
      if (idx >= 0) {
        draggingId = ownerId;
        paths.set(ownerId, cells.slice(0, idx + 1));
        svg.setPointerCapture?.(event.pointerId);
        render();
      }
    }
  }

  function handlePointerMove(event) {
    if (!draggingId) return;
    const cell = cellFromPointer(event);
    if (!cell) return;
    const [r, c] = cell;
    const cells = paths.get(draggingId);
    if (!cells || cells.length === 0) return;

    const last = cells[cells.length - 1];
    if (sameCell(last, cell)) return;

    // Allow dragging backward to erase
    const existingIdx = cells.findIndex((pt) => sameCell(pt, cell));
    if (existingIdx >= 0) {
      paths.set(draggingId, cells.slice(0, existingIdx + 1));
      render();
      return;
    }

    if (!isAdjacent(last, cell)) return;

    // Prevent entering a different color's endpoint
    const endpoint = findEndpointColor(r, c);
    if (endpoint && endpoint.id !== draggingId) return;

    // Stop extending past our own completed pair
    const pair = getLevel().pairs.find((p) => p.id === draggingId);
    if (cells.length >= 2) {
      const first = cells[0];
      if (
        (sameCell(first, pair.points[0]) && sameCell(last, pair.points[1])) ||
        (sameCell(first, pair.points[1]) && sameCell(last, pair.points[0]))
      ) {
        return;
      }
    }

    // Clear colliding path segment of another color cleanly (like Flow Free)
    const owner = findOwner(r, c);
    if (owner && owner !== draggingId) {
      const otherCells = paths.get(owner) || [];
      const hitIdx = otherCells.findIndex((pt) => keyOf(pt[0], pt[1]) === keyOf(r, c));
      if (hitIdx >= 0) {
        paths.set(owner, otherCells.slice(0, hitIdx));
      }
    }

    cells.push(cell);
    render();
  }

  function handlePointerUp() {
    draggingId = null;
  }

  svg.addEventListener("pointerdown", handlePointerDown);
  svg.addEventListener("pointermove", handlePointerMove);
  window.addEventListener("pointerup", handlePointerUp);
  window.addEventListener("pointercancel", handlePointerUp);

  resetBtn?.addEventListener("click", () => {
    paths = new Map();
    solvedThisLevel = false;
    draggingId = null;
    render();
  });

  nextBtn?.addEventListener("click", () => {
    levelIndex = (levelIndex + 1) % LEVELS.length;
    paths = new Map();
    startedThisLevel = false;
    solvedThisLevel = false;
    draggingId = null;
    render();
  });

  render();
}

for (const section of document.querySelectorAll(".puzzle-section")) {
  initPuzzleWidget(section);
}
