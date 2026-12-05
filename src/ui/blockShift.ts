/**
 * The switch between the world and the portfolio page. Going to the page, the
 * world shatters into its pixel blocks: they burst out from the centre of the
 * screen, spinning and tumbling towards you, and as they fly each block's face
 * turns into the page's own dark tile (a red rim catching the light) before it
 * fades, leaving the portfolio. Coming back it runs the other way: dark tiles
 * fly in from the edges, turn back into pieces of the world as they converge,
 * and snap into place, the centre last; then the world carries on live.
 *
 * One 2D canvas, drawn from a snapshot of the world's low-resolution frame
 * (so it stays pixel-crisp and matches the live view exactly): a few canvas
 * draws per block per frame and nothing else repaints.
 */

export type ShiftDirection = "out" | "in";

export interface ShiftOptions {
  /** "out": the world scatters to show what is under it; "in": it gathers over it. */
  direction: ShiftDirection;
  /** The world as it looks now: a copy of the low-resolution frame (stretched to the screen like the live canvas). */
  snapshot: HTMLCanvasElement;
  /** Called when the last block has landed or gone; the overlay is removed on the next frame. */
  onDone(): void;
}

/** Seconds one block takes to fly out (or in). */
const FLY = 0.8;
/** The burst reaches the screen edge this much later than the centre. */
const SPREAD = 0.22;
/** Random extra delay per block, so the burst is ragged. */
const JITTER = 0.1;
/** The portfolio page's background (#090910), which the blocks turn into. */
const PAGE = "9,9,16";
const RED = "225,6,0";

interface Block {
  x: number;
  y: number;
  w: number;
  h: number;
  sx: number;
  sy: number;
  sw: number;
  sh: number;
  /** Where it flies: unit direction and distance (CSS px). */
  nx: number;
  ny: number;
  travel: number;
  /** Turn in the screen plane (radians) and tumble (half-turns about its own axis) over the flight. */
  spin: number;
  tumble: number;
  /** How much nearer it comes (scale - 1) by the end. */
  grow: number;
  delay: number;
  /** Tumbles about its vertical axis (else horizontal): neighbours alternate. */
  vertical: boolean;
}

const smooth = (a: number, b: number, v: number): number => {
  const x = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return x * x * (3 - 2 * x);
};
const rand = (lo: number, hi: number): number => lo + Math.random() * (hi - lo);

export function blockShift(o: ShiftOptions): void {
  const W = window.innerWidth;
  const H = window.innerHeight;
  const cv = document.createElement("canvas");
  cv.className = "mode-shift block-shift";
  cv.setAttribute("aria-hidden", "true");
  cv.width = W;
  cv.height = H;
  const g = cv.getContext("2d");
  if (!g) {
    o.onDone();
    return;
  }
  g.imageSmoothingEnabled = false;

  // Chunky blocks: about eleven across the short side of the screen.
  const size = Math.max(36, Math.min(72, Math.round(Math.min(W, H) / 11)));
  const cols = Math.ceil(W / size);
  const rows = Math.ceil(H / size);
  const snap = o.snapshot;
  const kx = snap.width / W;
  const ky = snap.height / H;
  const cx = W / 2;
  const cy = H / 2;
  const far = Math.hypot(cx, cy);
  const blocks: Block[] = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const x = c * size;
      const y = r * size;
      const w = Math.min(size, W - x);
      const h = Math.min(size, H - y);
      const dx = x + w / 2 - cx;
      const dy = y + h / 2 - cy;
      const d = Math.hypot(dx, dy);
      // Away from the centre, scattered a little either side.
      const a = (d > 1 ? Math.atan2(dy, dx) : rand(0, Math.PI * 2)) + rand(-0.35, 0.35);
      const reach = d / far;
      blocks.push({
        x,
        y,
        w,
        h,
        sx: x * kx,
        sy: y * ky,
        sw: w * kx,
        sh: h * ky,
        nx: Math.cos(a),
        ny: Math.sin(a),
        travel: far * (0.3 + 0.7 * reach) * rand(0.55, 0.95),
        spin: rand(-1.6, 1.6),
        tumble: rand(0.5, 1.4),
        grow: rand(0.35, 1.2),
        delay: reach * SPREAD + rand(0, JITTER),
        vertical: (r + c) % 2 === 0,
      });
    }
  }
  // The ones coming nearest are drawn last, on top.
  blocks.sort((p, q) => p.grow - q.grow);
  const lead = SPREAD + JITTER;
  const total = lead + FLY;

  /** How far block `b` is through its flight at `t` seconds: 0 = in place in the world, 1 = gone. */
  const stateAt = (b: Block, t: number): number => {
    if (o.direction === "out") return Math.min(1, Math.max(0, (t - b.delay) / FLY));
    // Gathering: the edges set off first and the centre lands last.
    return 1 - Math.min(1, Math.max(0, (t - (lead - b.delay)) / FLY));
  };

  const draw = (t: number): void => {
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.globalAlpha = 1;
    g.clearRect(0, 0, W, H);
    for (const b of blocks) {
      const s = stateAt(b, t);
      if (s >= 1) continue;
      if (s <= 0) {
        g.setTransform(1, 0, 0, 1, 0, 0);
        g.globalAlpha = 1;
        g.drawImage(snap, b.sx, b.sy, b.sw, b.sh, b.x, b.y, b.w, b.h);
        continue;
      }
      // Fast off the mark, easing out (in reverse: fast into place, a snap).
      const e = 1 - Math.pow(1 - s, 3);
      const px = b.x + b.w / 2 + b.nx * b.travel * e;
      const py = b.y + b.h / 2 + b.ny * b.travel * e;
      const scale = 1 + b.grow * e;
      const flip = Math.cos(Math.PI * b.tumble * e);
      g.globalAlpha = 1 - smooth(0.55, 1, s);
      g.setTransform(1, 0, 0, 1, px, py);
      g.rotate(b.spin * e);
      g.scale(scale * (b.vertical ? flip : 1), scale * (b.vertical ? 1 : flip));
      const hw = b.w / 2;
      const hh = b.h / 2;
      g.drawImage(snap, b.sx, b.sy, b.sw, b.sh, -hw, -hh, b.w, b.h);
      // In flight the world face turns into a page tile (darker still on its back side)...
      const morph = Math.min(1, smooth(0.08, 0.6, s) + (flip < 0 ? 0.25 : 0));
      g.fillStyle = `rgba(${PAGE},${morph.toFixed(3)})`;
      g.fillRect(-hw, -hh, b.w, b.h);
      // ...with a red rim catching the light.
      g.strokeStyle = `rgba(${RED},${(0.7 * Math.sin(Math.PI * Math.min(1, s * 1.4))).toFixed(3)})`;
      // In block space, so the rim narrows with the block as it tumbles edge-on.
      g.lineWidth = 2 / scale;
      g.strokeRect(-hw + 1, -hh + 1, b.w - 2, b.h - 2);
    }
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.globalAlpha = 1;
  };

  // First frame drawn before the canvas goes in, so it never flashes.
  draw(0);
  document.body.append(cv);
  let start = -1;
  const step = (now: number): void => {
    if (start < 0) start = now;
    const t = (now - start) / 1000;
    draw(t);
    if (t < total) {
      requestAnimationFrame(step);
      return;
    }
    o.onDone();
    // Let whatever onDone changed underneath paint first, then lift the overlay.
    requestAnimationFrame(() => cv.remove());
  };
  requestAnimationFrame(step);
}
