/**
 * RONIN//WORLD–styled live background for portfolio mode.
 *
 * Layers (back → front):
 *   1. Dot grid — subtle fixed dots
 *   2. Kanji rain columns
 *   3. Floating ambient kanji — large, drifting, very faint
 *   4. Horizontal scan pulse — sweeps down periodically
 *   5. Glitch flickers — brief random rectangles
 *   6. Crosshair axes — tracks cursor
 */

const KANJI = "浪人電脳夜雨刀闘赤道刃巻鍛封辻門場技鎖索引報勝記具類一二三四五六七八九十試斬破壁未鐘旗";

const COL_GAP = 28;
const CELL = 22;
const FONT = `500 ${CELL - 4}px "Noto Sans JP", sans-serif`;

function rand(lo: number, hi: number): number {
  return lo + Math.random() * (hi - lo);
}
function pick(s: string): string {
  return s[Math.floor(Math.random() * s.length)];
}

/* -- kanji rain column ---------------------------------------------------- */

interface Column {
  x: number;
  speed: number;
  head: number;
  len: number;
  glyphs: string[];
  delay: number;
}

function makeCol(x: number, rows: number): Column {
  const len = Math.floor(rand(4, rows * 0.6));
  const glyphs: string[] = [];
  for (let i = 0; i < len; i++) glyphs.push(pick(KANJI));
  return { x, speed: rand(0.3, 1.2), head: -rand(0, rows), len, glyphs, delay: rand(0, 120) };
}

/* -- floating ambient kanji ----------------------------------------------- */

interface Floater {
  glyph: string;
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  alpha: number;
  rot: number;
  rotSpeed: number;
}

function makeFloater(w: number, h: number): Floater {
  return {
    glyph: pick(KANJI),
    x: rand(0, w),
    y: rand(0, h),
    vx: rand(-0.15, 0.15),
    vy: rand(-0.1, -0.4),
    size: rand(36, 72),
    alpha: rand(0.02, 0.06),
    rot: rand(0, Math.PI * 2),
    rotSpeed: rand(-0.002, 0.002),
  };
}

/* -- glitch flicker ------------------------------------------------------- */

interface Glitch {
  x: number;
  y: number;
  w: number;
  h: number;
  life: number;
  maxLife: number;
  color: string;
}

/* == main ================================================================= */

export function createPfBackground(container: HTMLElement): {
  start: () => void;
  stop: () => void;
  resize: () => void;
} {
  const canvas = document.createElement("canvas");
  canvas.className = "pf-canvas";
  container.prepend(canvas);
  const ctx = canvas.getContext("2d")!;

  let w = 0;
  let h = 0;
  let dpr = 1;
  let rows = 0;
  let cols: Column[] = [];
  let floaters: Floater[] = [];
  let glitches: Glitch[] = [];
  let raf = 0;
  let running = false;
  let mx = -9999;
  let my = -9999;
  let tick = 0;

  // Scan pulse state
  let scanY = -10;
  let scanActive = false;
  let scanCooldown = 0;

  const FLOATER_COUNT = 8;
  const DOT_GAP = 60;

  const resize = (): void => {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    w = container.clientWidth;
    h = container.clientHeight;
    canvas.width = w * dpr;
    canvas.height = h * dpr;
    canvas.style.width = w + "px";
    canvas.style.height = h + "px";
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    rows = Math.ceil(h / CELL) + 2;

    const count = Math.ceil(w / COL_GAP);
    while (cols.length < count) cols.push(makeCol(cols.length * COL_GAP + COL_GAP * 0.5, rows));
    cols.length = count;
    for (let i = 0; i < cols.length; i++) cols[i].x = i * COL_GAP + COL_GAP * 0.5;

    while (floaters.length < FLOATER_COUNT) floaters.push(makeFloater(w, h));
  };

  const resetCol = (c: Column): void => {
    c.head = -rand(2, 10);
    c.speed = rand(0.3, 1.2);
    c.len = Math.floor(rand(4, rows * 0.6));
    c.glyphs.length = 0;
    for (let i = 0; i < c.len; i++) c.glyphs.push(pick(KANJI));
    c.delay = rand(10, 90);
  };

  /* ---- 1. dot grid ------------------------------------------------------ */

  const drawDots = (): void => {
    ctx.fillStyle = "rgba(225, 6, 0, 0.04)";
    for (let x = DOT_GAP; x < w; x += DOT_GAP) {
      for (let y = DOT_GAP; y < h; y += DOT_GAP) {
        ctx.fillRect(x, y, 1.5, 1.5);
      }
    }
  };

  /* ---- 2. kanji rain ---------------------------------------------------- */

  const drawRain = (): void => {
    ctx.font = FONT;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";

    for (const c of cols) {
      if (c.delay > 0) { c.delay--; continue; }
      c.head += c.speed;

      for (let i = 0; i < c.len; i++) {
        const row = Math.floor(c.head) - i;
        const y = row * CELL;
        if (y < -CELL || y > h + CELL) continue;

        const tailFade = 1 - i / c.len;
        let alpha: number;
        if (i === 0) alpha = 0.35;
        else if (i === 1) alpha = 0.22;
        else alpha = tailFade * 0.14;

        if (alpha < 0.02) continue;
        if (Math.random() < 0.003) c.glyphs[i] = pick(KANJI);

        if (i === 0) {
          ctx.shadowColor = "rgba(225, 6, 0, 0.6)";
          ctx.shadowBlur = 8;
          ctx.fillStyle = `rgba(255, 200, 190, ${alpha})`;
        } else {
          ctx.shadowColor = "transparent";
          ctx.shadowBlur = 0;
          ctx.fillStyle = `rgba(225, 6, 0, ${alpha})`;
        }
        ctx.fillText(c.glyphs[i] ?? pick(KANJI), c.x, y + CELL * 0.5);
      }
      ctx.shadowBlur = 0;

      if ((Math.floor(c.head) - c.len) * CELL > h + CELL) resetCol(c);
    }
  };

  /* ---- 3. floating ambient kanji ---------------------------------------- */

  const drawFloaters = (): void => {
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";

    for (const f of floaters) {
      f.x += f.vx;
      f.y += f.vy;
      f.rot += f.rotSpeed;

      // Wrap around
      if (f.y < -f.size) { f.y = h + f.size; f.x = rand(0, w); }
      if (f.x < -f.size) f.x = w + f.size;
      if (f.x > w + f.size) f.x = -f.size;

      ctx.save();
      ctx.translate(f.x, f.y);
      ctx.rotate(f.rot);
      ctx.font = `500 ${f.size}px "Noto Sans JP", sans-serif`;
      ctx.fillStyle = `rgba(225, 6, 0, ${f.alpha})`;
      ctx.fillText(f.glyph, 0, 0);
      ctx.restore();
    }
  };

  /* ---- 4. scan pulse ---------------------------------------------------- */

  const drawScanPulse = (): void => {
    if (!scanActive) {
      scanCooldown--;
      if (scanCooldown <= 0) {
        scanActive = true;
        scanY = -4;
      }
      return;
    }

    scanY += 3;
    if (scanY > h + 4) {
      scanActive = false;
      scanCooldown = Math.floor(rand(300, 500));
      return;
    }

    // Main scan line
    ctx.save();
    ctx.strokeStyle = "rgba(225, 6, 0, 0.12)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, scanY);
    ctx.lineTo(w, scanY);
    ctx.stroke();

    // Glow trail above the line
    const grad = ctx.createLinearGradient(0, scanY - 30, 0, scanY);
    grad.addColorStop(0, "rgba(225, 6, 0, 0)");
    grad.addColorStop(1, "rgba(225, 6, 0, 0.04)");
    ctx.fillStyle = grad;
    ctx.fillRect(0, scanY - 30, w, 30);

    ctx.restore();
  };

  /* ---- 5. glitch flickers ----------------------------------------------- */

  const drawGlitches = (): void => {
    // Spawn new glitches occasionally
    if (Math.random() < 0.008) {
      const gw = rand(30, 150);
      const gh = rand(2, 6);
      glitches.push({
        x: rand(0, w - gw),
        y: rand(0, h - gh),
        w: gw,
        h: gh,
        life: 0,
        maxLife: Math.floor(rand(3, 8)),
        color: Math.random() < 0.7
          ? `rgba(225, 6, 0, ${rand(0.06, 0.14)})`
          : `rgba(255, 200, 190, ${rand(0.04, 0.08)})`,
      });
    }

    for (let i = glitches.length - 1; i >= 0; i--) {
      const g = glitches[i];
      g.life++;
      if (g.life > g.maxLife) { glitches.splice(i, 1); continue; }

      ctx.fillStyle = g.color;
      ctx.fillRect(g.x, g.y, g.w, g.h);
    }
  };

  /* ---- 6. crosshair ----------------------------------------------------- */

  const drawCrosshair = (): void => {
    if (mx < -1000) return;

    ctx.save();

    // Full-width horizontal line
    ctx.strokeStyle = "rgba(225, 6, 0, 0.14)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, my);
    ctx.lineTo(w, my);
    ctx.stroke();

    // Full-height vertical line
    ctx.beginPath();
    ctx.moveTo(mx, 0);
    ctx.lineTo(mx, h);
    ctx.stroke();

    // Brighter zone near the intersection
    const ZONE = 120;
    ctx.strokeStyle = "rgba(225, 6, 0, 0.35)";
    ctx.beginPath();
    ctx.moveTo(Math.max(0, mx - ZONE), my);
    ctx.lineTo(Math.min(w, mx + ZONE), my);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(mx, Math.max(0, my - ZONE));
    ctx.lineTo(mx, Math.min(h, my + ZONE));
    ctx.stroke();

    // Intersection glow
    const g = ctx.createRadialGradient(mx, my, 0, mx, my, 60);
    g.addColorStop(0, "rgba(225, 6, 0, 0.08)");
    g.addColorStop(1, "rgba(225, 6, 0, 0)");
    ctx.fillStyle = g;
    ctx.fillRect(mx - 60, my - 60, 120, 120);

    ctx.restore();
  };

  /* ---- loop ------------------------------------------------------------- */

  const frame = (): void => {
    if (!running) return;
    tick++;

    ctx.fillStyle = "rgba(9, 9, 16, 0.1)";
    ctx.fillRect(0, 0, w, h);

    // Redraw dot grid every ~60 frames so fade doesn't erase it
    if (tick % 60 === 0) drawDots();

    drawFloaters();
    drawRain();
    drawScanPulse();
    drawGlitches();
    drawCrosshair();

    raf = requestAnimationFrame(frame);
  };

  /* ---- events ----------------------------------------------------------- */

  const onMove = (e: MouseEvent): void => { mx = e.clientX; my = e.clientY; };
  const onLeave = (): void => { mx = -9999; my = -9999; };

  return {
    start() {
      if (running) return;
      running = true;
      tick = 0;
      scanY = -10;
      scanActive = false;
      scanCooldown = Math.floor(rand(120, 240));
      glitches.length = 0;
      resize();
      ctx.fillStyle = "#090910";
      ctx.fillRect(0, 0, w, h);
      drawDots();
      document.addEventListener("mousemove", onMove);
      document.addEventListener("mouseleave", onLeave);
      raf = requestAnimationFrame(frame);
    },
    stop() {
      running = false;
      cancelAnimationFrame(raf);
      document.removeEventListener("mousemove", onMove);
      document.removeEventListener("mouseleave", onLeave);
      mx = -9999;
      my = -9999;
    },
    resize,
  };
}
