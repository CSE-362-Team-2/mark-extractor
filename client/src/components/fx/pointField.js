// A cloud of points that gathers into a shape. Plain canvas, no React.
// Every shape is drawn once on a hidden canvas, and its pixels become the
// places the points fly to.

const LIGHT = 0;
const ROLL = 1;
const MARK = 2;
const ALERT = 3;
const COLORS = ["#edeae4", "#86dcae", "#f2bd61", "#ee8f7d"];
const FOREST_COLORS = ["#16402b", "#5fae80", "#8a6420", "#8a4638"];
// Pure colours on the hidden canvas, so a pixel can be read back as a kind.
const INK = ["#ffffff", "#00ff00", "#0000ff"];

const ROWS = 11;
const STEP = 1000 / 60;

const bar = (ctx, kind, x, y, w, h) => {
  ctx.fillStyle = INK[kind];
  ctx.fillRect(x, y, w, h);
};

// Fixed "random" widths, so the drawing looks the same every time.
const vary = (row, salt) => 0.62 + 0.38 * Math.abs(Math.sin(row * 12.9 + salt * 78.2));

const frame = (ctx, x, y, w, h, line = 1.5) => {
  bar(ctx, LIGHT, x, y, w, line);
  bar(ctx, LIGHT, x, y + h - line, w, line);
  bar(ctx, LIGHT, x, y, line, h);
  bar(ctx, LIGHT, x + w - line, y, line, h);
};

const drawSheet = (ctx, { x, y, w, h }) => {
  frame(ctx, x, y, w, h);
  const pad = w * 0.1;
  const inner = w - pad * 2;
  bar(ctx, LIGHT, x + w * 0.28, y + h * 0.06, w * 0.44, h * 0.018);
  bar(ctx, LIGHT, x + w * 0.36, y + h * 0.1, w * 0.28, h * 0.01);
  bar(ctx, LIGHT, x + pad, y + h * 0.165, inner, 1.5);
  const top = y + h * 0.19;
  const step = (h * 0.75) / ROWS;
  for (let row = 0; row < ROWS; row += 1) {
    const line = top + row * step;
    const size = step * 0.4;
    bar(ctx, ROLL, x + pad, line, inner * 0.2, size);
    bar(ctx, LIGHT, x + pad + inner * 0.3, line, inner * 0.42 * vary(row, 1), size * 0.75);
    bar(ctx, MARK, x + pad + inner * 0.86, line, inner * 0.14, size);
  }
};

const drawGrid = (ctx, { x, y, w, h }) => {
  frame(ctx, x, y, w, h);
  const step = h / (ROWS + 1);
  const columns = [0, 0.16, 0.6, 1];
  for (let row = 1; row <= ROWS; row += 1) bar(ctx, LIGHT, x, y + row * step, w, 1);
  columns.slice(1, 3).forEach((at) => bar(ctx, LIGHT, x + w * at, y, 1, h));
  bar(ctx, LIGHT, x + w * 0.22, y + step * 0.34, w * 0.2, step * 0.3);
  bar(ctx, LIGHT, x + w * 0.66, y + step * 0.34, w * 0.2, step * 0.3);
  for (let row = 1; row <= ROWS; row += 1) {
    const line = y + row * step + step * 0.32;
    bar(ctx, LIGHT, x + w * 0.06, line, w * 0.05, step * 0.32);
    bar(ctx, ROLL, x + w * 0.22, line, w * 0.3, step * 0.38);
    bar(ctx, MARK, x + w * 0.66, line, w * 0.24 * vary(row, 2), step * 0.38);
  }
};

const drawTick = (ctx, { x, y, w, h }) => {
  const size = Math.min(w, h) * 0.72;
  const cx = x + w / 2;
  const cy = y + h / 2;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.strokeStyle = INK[LIGHT];
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(cx, cy, size / 2, 0, Math.PI * 2);
  ctx.stroke();
  ctx.strokeStyle = INK[ROLL];
  ctx.lineWidth = size * 0.07;
  ctx.beginPath();
  ctx.moveTo(cx - size * 0.2, cy + size * 0.02);
  ctx.lineTo(cx - size * 0.05, cy + size * 0.17);
  ctx.lineTo(cx + size * 0.23, cy - size * 0.15);
  ctx.stroke();
};

const drawText = (ctx, { x, y, w, h }, text) => {
  const family = '"Space Grotesk Variable", sans-serif';
  ctx.font = `700 100px ${family}`;
  const size = Math.min((w / ctx.measureText(text).width) * 100, h);
  ctx.font = `700 ${size}px ${family}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = INK[LIGHT];
  ctx.fillText(text, x + w / 2, y + h / 2);
};

const fit = (area, ratio) => {
  const h = Math.min(area.h, area.w / ratio);
  const w = h * ratio;
  return { x: area.x + (area.w - w) / 2, y: area.y + (area.h - h) / 2, w, h };
};

const SHEET_RATIO = 0.74;
const GRID_RATIO = 0.98;

// Reads `count` points out of a drawing, ordered by row and then left to right.
const sample = (width, height, count, box, draw) => {
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(width));
  canvas.height = Math.max(1, Math.round(height));
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  draw(ctx);
  const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const found = [];
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] < 120) continue;
    const kind = data[i] > 120 ? LIGHT : data[i + 1] > 120 ? ROLL : MARK;
    const pixel = i / 4;
    found.push([pixel % canvas.width, Math.floor(pixel / canvas.width), kind]);
  }
  if (!found.length) return null;
  const points = Array.from({ length: count }, () => {
    const [x, y, kind] = found[Math.floor(Math.random() * found.length)];
    return [x + Math.random(), y + Math.random(), kind];
  });
  const band = (y) => Math.floor(((y - box.y) / box.h) * (ROWS + 3));
  return points.sort((a, b) => band(a[1]) - band(b[1]) || a[0] - b[0]);
};

export function createPointField(canvas, { count = 2400 } = {}) {
  const ctx = canvas.getContext("2d");
  const still = window.matchMedia("(prefers-reduced-motion: reduce)");
  let options = { shape: "sheet", progress: 0, scan: false, alert: false, text: "", area: null, palette: "default" };
  let width = 0;
  let height = 0;
  let home = null; // where the points gather
  let next = null; // where they go as `progress` grows ("transfer" only)
  let box = null;
  let visible = true;
  let request = 0;
  let last = 0;
  let spare = 0;
  let time = 0;
  const pointer = { x: -1e4, y: -1e4, tilt: 0 };

  const points = Array.from({ length: count }, (_, index) => ({
    order: index / count,
    x: 0,
    y: 0,
    vx: 0,
    vy: 0,
    kind: LIGHT,
    pull: 0.012 + Math.random() * 0.03,
    phase: Math.random() * Math.PI * 2,
    depth: Math.random() * 2 - 1,
    size: 1 + Math.random() * 1.1,
    driftX: Math.random(),
    driftY: Math.random(),
  }));

  const shapeArea = () => {
    const { top = 0.1, right = 0.08, bottom = 0.1, left = 0.08 } = options.area ?? {};
    return {
      x: width * left,
      y: height * top,
      w: width * (1 - left - right),
      h: height * (1 - top - bottom),
    };
  };

  const build = () => {
    if (!width || !height) return;
    const area = shapeArea();
    const take = (target, draw) =>
      sample(width, height, count, target, (paint) => draw(paint, target, options.text));
    next = null;
    if (options.shape === "scatter") {
      home = null;
      box = null;
    } else if (options.shape === "transfer") {
      const gap = area.w * 0.1;
      const half = (area.w - gap) / 2;
      box = fit({ ...area, w: half }, SHEET_RATIO);
      // Keep the pair close together on wide screens.
      const grid = fit({ ...area, w: half, x: area.x + half + gap }, GRID_RATIO);
      const middle = width / 2;
      box.x = Math.max(box.x, middle - box.w - area.w * 0.09);
      grid.x = Math.min(grid.x, middle + area.w * 0.09);
      home = take(box, drawSheet);
      next = take(grid, drawGrid);
    } else {
      const drawings = {
        sheet: [SHEET_RATIO, drawSheet],
        grid: [GRID_RATIO, drawGrid],
        tick: [1, drawTick],
        text: [area.w / area.h, drawText],
      };
      const [ratio, draw] = drawings[options.shape] ?? drawings.sheet;
      box = fit(area, ratio);
      home = take(box, draw);
    }
  };

  const targetOf = (point, index) => {
    if (!home) {
      return [
        point.driftX * width + Math.sin(time * 0.16 + point.phase) * 26,
        point.driftY * height + Math.cos(time * 0.13 + point.phase) * 26,
        options.alert && index % 7 === 0 ? ALERT : index % 9 === 0 ? ROLL : LIGHT,
      ];
    }
    // The points wait a little after each other, so rows leave as a stream.
    return next && point.order < options.progress ? next[index] : home[index];
  };

  const step = () => {
    time += STEP / 1000;
    points.forEach((point, index) => {
      const [tx, ty, kind] = targetOf(point, index);
      point.kind = kind;
      const pull = home ? point.pull : point.pull * 0.12;
      point.vx += (tx - point.x) * pull + Math.sin(time * 0.9 + point.phase) * 0.018;
      point.vy += (ty - point.y) * pull + Math.cos(time * 0.8 + point.phase) * 0.018;
      const dx = point.x - pointer.x;
      const dy = point.y - pointer.y;
      const near = dx * dx + dy * dy;
      if (near < 7000) {
        const push = (1 - near / 7000) * 1.5;
        const distance = Math.sqrt(near) || 1;
        point.vx += (dx / distance) * push;
        point.vy += (dy / distance) * push;
      }
      point.vx *= 0.84;
      point.vy *= 0.84;
      point.x += point.vx;
      point.y += point.vy;
    });
  };

  // From 0 to 1 and back, slower at the edges.
  const beamAt = () => 0.5 - Math.cos(time * 1.25) / 2;

  const paint = () => {
    ctx.clearRect(0, 0, width, height);
    const beam = options.scan && box ? box.y + box.h * beamAt() : null;
    const tilt = Math.sin(time * 0.35) * 0.1 + pointer.tilt * 0.12;
    const buckets = COLORS.map(() => [[], [], []]);
    points.forEach((point) => {
      const lit = beam !== null && Math.abs(point.y - beam) < 16;
      const level = lit ? 2 : point.depth > 0.1 ? 1 : 0;
      buckets[point.kind][level].push(point, lit);
    });
    buckets.forEach((levels, kind) => {
      ctx.fillStyle = (options.palette === "forest" ? FOREST_COLORS : COLORS)[kind];
      levels.forEach((entries, level) => {
        const alpha = options.palette === "forest" ? [0.78, 0.92, 1] : [home ? 0.5 : 0.28, home ? 0.82 : 0.5, 1];
        ctx.globalAlpha = alpha[level];
        for (let i = 0; i < entries.length; i += 2) {
          const point = entries[i];
          const size = entries[i + 1] ? point.size + 0.9 : point.size;
          ctx.fillRect(point.x + point.depth * tilt * 60, point.y, size, size);
        }
      });
    });
    ctx.globalAlpha = 1;
    if (beam !== null && !still.matches) {
      const glow = ctx.createLinearGradient(box.x - 30, 0, box.x + box.w + 30, 0);
      glow.addColorStop(0, "#86dcae00");
      glow.addColorStop(0.5, "#b9f5d4");
      glow.addColorStop(1, "#86dcae00");
      ctx.fillStyle = glow;
      ctx.globalAlpha = 0.9;
      ctx.fillRect(box.x - 30, beam, box.w + 60, 1.5);
      ctx.globalAlpha = 0.1;
      ctx.fillRect(box.x - 30, beam - 16, box.w + 60, 32);
      ctx.globalAlpha = 1;
    }
  };

  // Reduced motion: one finished picture, drawn again only when it changes.
  const settle = () => {
    points.forEach((point, index) => {
      const [x, y, kind] = targetOf(point, index);
      Object.assign(point, { x, y, kind, vx: 0, vy: 0 });
    });
    paint();
  };

  const tick = (now) => {
    request = requestAnimationFrame(tick);
    spare = Math.min(spare + (now - last), STEP * 3);
    last = now;
    while (spare >= STEP) {
      step();
      spare -= STEP;
    }
    paint();
  };

  const run = () => {
    cancelAnimationFrame(request);
    if (!width || !height) return;
    if (still.matches) {
      settle();
    } else if (visible && !document.hidden) {
      last = performance.now();
      request = requestAnimationFrame(tick);
    }
  };

  const resize = () => {
    const first = !width;
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    const { clientWidth, clientHeight } = canvas;
    // Collapsing the panel must not redraw the shape on every frame.
    if (!clientWidth || clientHeight < 40) return;
    if (clientWidth === width && clientHeight === height) return;
    width = clientWidth;
    height = clientHeight;
    canvas.width = width * ratio;
    canvas.height = height * ratio;
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    if (first) {
      points.forEach((point) => {
        point.x = point.driftX * width;
        point.y = point.driftY * height;
      });
    }
    build();
    run();
  };

  const onPointer = (event) => {
    const rect = canvas.getBoundingClientRect();
    pointer.x = event.clientX - rect.left;
    pointer.y = event.clientY - rect.top;
    pointer.tilt = Math.max(-1, Math.min(1, (pointer.x / (width || 1)) * 2 - 1));
  };

  const sizes = new ResizeObserver(resize);
  sizes.observe(canvas);
  const sight = new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    run();
  });
  sight.observe(canvas);
  window.addEventListener("pointermove", onPointer, { passive: true });
  document.addEventListener("visibilitychange", run);
  still.addEventListener("change", run);

  return {
    set(changes) {
      const before = options;
      options = { ...options, ...changes };
      const redraw = ["shape", "text"].some((key) => before[key] !== options[key]);
      if (redraw) build();
      if (still.matches) run();
    },
    destroy() {
      cancelAnimationFrame(request);
      sizes.disconnect();
      sight.disconnect();
      window.removeEventListener("pointermove", onPointer);
      document.removeEventListener("visibilitychange", run);
      still.removeEventListener("change", run);
    },
  };
}
