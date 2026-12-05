/**
 * The aura frame over the drop from the sky: red light gathers at the screen
 * edges and speed lines streak in as the fall gathers pace, under an altitude
 * readout and corner brackets marking the drop zone. On touchdown the screen
 * flashes, a ring rolls out from the centre, the brackets snap shut and the
 * readout says where you landed; then the frame fades and removes itself.
 *
 * Kept cheap on purpose: every layer is painted once (the speed lines are a
 * pre-drawn image) and the fall only changes opacity and transform on
 * composited layers, so nothing is repainted while the world renders.
 */

export interface DropState {
  phase: "idle" | "fall" | "land";
  altitude: number;
  /** 0 at the top of the leap, 1 at touchdown. */
  speed: number;
}

export interface Aura {
  /** Show the frame for a drop onto `zoneName`. */
  start(zoneName: string): void;
  /** Feed it the drop each frame while it is showing. */
  update(s: DropState): void;
  /** Touchdown: flash, ring, brackets, then fade away. */
  land(zoneName: string): void;
  readonly active: boolean;
}

function el(tag: string, className: string, text?: string): HTMLElement {
  const e = document.createElement(tag);
  e.className = className;
  if (text !== undefined) e.textContent = text;
  return e;
}

/** After touchdown the frame lingers this long, then fades. */
const LINGER_MS = 1100;
const FADE_MS = 900;
/** The readout changes at most this often (text changes cost a layout). */
const READOUT_MS = 90;

let linesCanvas: HTMLCanvasElement | null = null;

/**
 * Speed lines drawn once into a canvas: thin streaks pointing at the centre,
 * clear in the middle and strongest at the edges (bone, every third one red).
 */
function speedLines(): HTMLCanvasElement {
  if (linesCanvas) return linesCanvas;
  const S = 1024;
  const cv = document.createElement("canvas");
  cv.width = cv.height = S;
  linesCanvas = cv;
  const g = cv.getContext("2d");
  if (!g) return cv;
  const c = S / 2;
  let seed = 7;
  const rnd = (): number => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  g.lineCap = "round";
  for (let k = 0; k < 150; k++) {
    const a = (k / 150) * Math.PI * 2 + rnd() * 0.03;
    const inner = c * (0.42 + rnd() * 0.3);
    const outer = c * 1.42;
    const red = k % 3 === 0;
    const grad = g.createLinearGradient(c + Math.cos(a) * inner, c + Math.sin(a) * inner, c + Math.cos(a) * outer, c + Math.sin(a) * outer);
    const col = red ? "225,6,0" : "232,230,227";
    grad.addColorStop(0, `rgba(${col},0)`);
    grad.addColorStop(0.45, `rgba(${col},${red ? 0.55 : 0.4})`);
    grad.addColorStop(1, `rgba(${col},${red ? 0.8 : 0.6})`);
    g.strokeStyle = grad;
    g.lineWidth = 1 + rnd() * 2.2;
    g.beginPath();
    g.moveTo(c + Math.cos(a) * inner, c + Math.sin(a) * inner);
    g.lineTo(c + Math.cos(a) * outer, c + Math.sin(a) * outer);
    g.stroke();
  }
  return cv;
}

export function createAura(): Aura {
  // Draw the speed lines while the welcome screen is up, not when the drop starts.
  window.setTimeout(speedLines, 1000);
  let root: HTMLElement | null = null;
  let glow: HTMLElement | null = null;
  let lines: HTMLElement | null = null;
  let frame: HTMLElement | null = null;
  let alt: HTMLElement | null = null;
  let label: HTMLElement | null = null;
  let kanji: HTMLElement | null = null;
  let shownAlt = "";
  let shownAt = 0;
  /** Last speed applied to the layers, in 1/40 steps. */
  let shownStep = -1;
  let timers: number[] = [];

  const clear = (): void => {
    for (const id of timers) window.clearTimeout(id);
    timers = [];
    root?.remove();
    root = glow = lines = frame = alt = label = kanji = null;
  };

  /** Speed → layer opacity and frame scale (compositor-only properties). */
  const applySpeed = (speed: number): void => {
    const step = Math.round(Math.min(1, Math.max(0, speed)) * 40);
    if (step === shownStep || !glow || !lines || !frame) return;
    shownStep = step;
    const v = step / 40;
    glow.style.opacity = (0.35 + 0.65 * v).toFixed(3);
    lines.style.opacity = (v * v * 0.9).toFixed(3);
    // Tunnel vision: the frame closes in a little as you speed up.
    frame.style.transform = `scale(${(1 - 0.03 * v).toFixed(4)})`;
  };

  return {
    get active() {
      return root !== null;
    },

    start(zoneName) {
      clear();
      root = el("div", "aura");
      root.id = "aura";
      root.setAttribute("aria-hidden", "true");
      glow = el("div", "aura-glow");
      lines = el("div", "aura-lines");
      lines.append(speedLines());
      frame = el("div", "aura-frame");
      for (const c of ["tl", "tr", "bl", "br"]) frame.append(el("i", c));
      const read = el("div", "aura-read");
      kanji = el("span", "aura-kanji", "降下");
      alt = el("span", "aura-alt", "");
      label = el("span", "aura-zone", `Drop zone · ${zoneName}`);
      read.append(kanji, alt, label);
      root.append(glow, lines, frame, el("div", "aura-ring"), read, el("div", "aura-flash"));
      shownStep = -1;
      shownAlt = "";
      shownAt = 0;
      applySpeed(0);
      document.body.append(root);
      // Next frame, so the fade-in transition runs.
      requestAnimationFrame(() => root?.classList.add("on"));
    },

    update(s) {
      if (!root || !alt || s.phase !== "fall") return;
      applySpeed(s.speed);
      const now = performance.now();
      if (now - shownAt < READOUT_MS) return;
      const text = `ALT ${Math.max(0, s.altitude).toFixed(1).padStart(4, "0")} M`;
      if (text !== shownAlt) {
        shownAlt = text;
        shownAt = now;
        alt.textContent = text;
      }
    },

    land(zoneName) {
      if (!root) return;
      const r = root;
      applySpeed(0);
      // Hand the frame to the CSS snap animation.
      if (frame) frame.style.transform = "";
      r.classList.add("landed");
      if (kanji) kanji.textContent = "着地";
      if (alt) alt.textContent = "ALT 00.0 M";
      if (label) label.textContent = `Landed · ${zoneName}`;
      timers.push(
        window.setTimeout(() => r.classList.add("out"), LINGER_MS),
        window.setTimeout(() => {
          if (root === r) clear();
        }, LINGER_MS + FADE_MS),
      );
    },
  };
}
