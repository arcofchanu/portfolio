/**
 * The switch between the world and the portfolio page: the things in the
 * world break apart into blocks of pixels, and the blocks become the page.
 *
 * The view is cut into chunky blocks, and a depth image of the same view
 * groups neighbouring blocks at a similar distance into elements: a lantern,
 * the torii, a building front, a slab of street, a patch of sky. Going to the
 * page the elements go one after another, nearest first and the sky last:
 * each cracks along its block grid, its blocks burst apart together (you see
 * the shape break), fly, and land in a block rendition of the portfolio page,
 * their faces turning into the page as they land (bright pieces tend to
 * become the name and the portrait; the rest melt away over the page's live
 * background, which fades in behind the breaking world from the start). Then
 * the real text and pictures fade in where the blocks landed. Coming back
 * the page breaks into blocks that build the world, far things first and the
 * nearest last, and the live world carries on.
 *
 * Its own small WebGL canvas (prepared at load, so the first switch does not
 * stall compiling): one draw call of textured points a frame.
 */

export type ShiftDirection = "out" | "in";

export interface PixelShiftOptions {
  /** "out": world → page; "in": page → world. */
  direction: ShiftDirection;
  /** The world as it looks now: a copy of the low-resolution frame (its size is the pixel grid). */
  world: HTMLCanvasElement;
  /** Distance of each grid pixel of that frame (metres, row 0 at the top), to find the elements; null groups by patches. */
  depth: Float32Array | null;
  /** CSS pixels per grid pixel (sets the block size). */
  pixelSize: number;
  /** The portfolio page, shown and laid out (its block rendition is drawn from the DOM). */
  page: HTMLElement;
  /** "out": the page is showing for real; "in": the world is complete (hide the page now). */
  onDone(): void;
}

/** Seconds from the first element breaking to the last. */
const SPREAD = 0.6;
/** Seconds one block takes: crack, burst, fly, land. */
const FLY = 0.85;
/** Within an element the blocks peel off over this long. */
const PEEL = 0.09;
/** Going to the page: the block page holds this long, then the real page fades in over FADE_OUT. */
const HOLD = 0.06;
const FADE_OUT = 0.35;
/** Coming back: the block page fades in over the real one first. */
const FADE_IN = 0.15;
/** Blocks are about this many CSS pixels across. */
const BLOCK_CSS = 15;
/** Beyond this (metres) counts as sky. */
const SKY = 85;
/** An element is at most this many blocks (the street and the sky break in slabs). */
const MAX_ELEMENT = 90;

const VERT = /* glsl */ `
attribute vec4 aPos;   // start centre xy, end centre xy (grid px)
attribute vec4 aUv;    // start block origin xy, end block origin xy (grid px)
attribute vec4 aMove;  // the element's burst (xy) and this block's spread from its centre (zw), grid px
attribute vec2 aTime;  // delay, random
uniform float uT;
uniform float uFly;
uniform float uPoint;
uniform vec2 uGrid;
varying vec2 vUvA;
varying vec2 vUvB;
varying float vMix;
varying float vFly;
varying float vCrack;
void main() {
  float u = clamp((uT - aTime.x) / uFly, 0.0, 1.0);
  // Crack: the element's blocks shrink apart along the grid before they go...
  float crack = smoothstep(0.0, 0.14, u) * (1.0 - smoothstep(0.7, 0.98, u));
  // ...then fly: burst out with the element, spread, curve into place.
  float m = smoothstep(0.1, 1.0, u);
  float e = m < 0.5 ? 4.0 * m * m * m : 1.0 - pow(-2.0 * m + 2.0, 3.0) / 2.0;
  vec2 s = aPos.xy;
  vec2 f = aPos.zw;
  vec2 ctrl = s + aMove.xy + aMove.zw;
  vec2 p = mix(mix(s, ctrl, e), mix(ctrl, f, e), e);
  p += aMove.zw * 0.06 * crack * (1.0 - m);
  float fly = sin(m * 3.14159265);
  vMix = smoothstep(0.35, 0.85, u);
  vFly = fly;
  vCrack = crack;
  vUvA = aUv.xy;
  vUvB = aUv.zw;
  vec2 clip = p / uGrid * 2.0 - 1.0;
  gl_Position = vec4(clip.x, -clip.y, 0.0, 1.0);
  gl_PointSize = uPoint * (1.0 - 0.16 * crack + 0.3 * fly);
}`;

const FRAG = /* glsl */ `
precision mediump float;
uniform sampler2D uFrom;
uniform sampler2D uTo;
uniform vec2 uTexSize;
uniform float uBlock;
varying vec2 vUvA;
varying vec2 vUvB;
varying float vMix;
varying float vFly;
varying float vCrack;
void main() {
  vec2 o = gl_PointCoord * uBlock;
  // The world is opaque; the page is see-through where its live background shows.
  vec4 c = mix(texture2D(uFrom, (vUvA + o) / uTexSize), texture2D(uTo, (vUvB + o) / uTexSize), vMix);
  vec3 rgb = c.rgb * (1.0 + 0.3 * vFly);
  // A dark bevel shows each block as a block while it is loose.
  vec2 edge = min(gl_PointCoord, 1.0 - gl_PointCoord);
  float rim = step(min(edge.x, edge.y), 0.07) * max(vFly, vCrack);
  rgb = mix(rgb, rgb * 0.3, rim);
  if (c.a < 0.01) discard;
  gl_FragColor = vec4(rgb * c.a, c.a);
}`;

interface Gpu {
  canvas: HTMLCanvasElement;
  gl: WebGLRenderingContext;
  program: WebGLProgram;
  buffer: WebGLBuffer;
  texFrom: WebGLTexture;
  texTo: WebGLTexture;
  maxPoint: number;
  attr: { pos: number; uv: number; move: number; time: number };
  uni: Record<"t" | "fly" | "point" | "grid" | "tex" | "block" | "from" | "to", WebGLUniformLocation>;
}

let gpu: Gpu | null | undefined;

/** Create the canvas, context, program and textures once (call while idle; returns null without WebGL). */
export function preparePixelShift(): Gpu | null {
  if (gpu !== undefined) return gpu;
  gpu = null;
  const canvas = document.createElement("canvas");
  canvas.className = "mode-shift pixel-shift";
  canvas.setAttribute("aria-hidden", "true");
  const gl = canvas.getContext("webgl", { alpha: true, antialias: false, depth: false, stencil: false, premultipliedAlpha: true, powerPreference: "high-performance" });
  if (!gl) return null;
  const shader = (type: number, src: string): WebGLShader | null => {
    const sh = gl.createShader(type);
    if (!sh) return null;
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    return sh;
  };
  const vs = shader(gl.VERTEX_SHADER, VERT);
  const fs = shader(gl.FRAGMENT_SHADER, FRAG);
  const program = gl.createProgram();
  const buffer = gl.createBuffer();
  const texFrom = gl.createTexture();
  const texTo = gl.createTexture();
  if (!vs || !fs || !program || !buffer || !texFrom || !texTo) return null;
  gl.attachShader(program, vs);
  gl.attachShader(program, fs);
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    console.warn("pixelShift: shaders did not link; using the block fallback.", gl.getProgramInfoLog(program) ?? "");
    return null;
  }
  const uni = {} as Gpu["uni"];
  for (const [key, name] of [
    ["t", "uT"],
    ["fly", "uFly"],
    ["point", "uPoint"],
    ["grid", "uGrid"],
    ["tex", "uTexSize"],
    ["block", "uBlock"],
    ["from", "uFrom"],
    ["to", "uTo"],
  ] as const) {
    const l = gl.getUniformLocation(program, name);
    if (!l) {
      console.warn(`pixelShift: uniform ${name} missing; using the block fallback.`);
      return null;
    }
    uni[key] = l;
  }
  for (const tex of [texFrom, texTo]) {
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  }
  const range = gl.getParameter(gl.ALIASED_POINT_SIZE_RANGE) as Float32Array | null;
  gpu = {
    canvas,
    gl,
    program,
    buffer,
    texFrom,
    texTo,
    maxPoint: range ? range[1] : 64,
    attr: { pos: gl.getAttribLocation(program, "aPos"), uv: gl.getAttribLocation(program, "aUv"), move: gl.getAttribLocation(program, "aMove"), time: gl.getAttribLocation(program, "aTime") },
    uni,
  };
  return gpu;
}

// ---------------------------------------------------------------------------
//  The page as pixels
// ---------------------------------------------------------------------------

const visibleColour = (c: string): boolean => c !== "" && c !== "transparent" && !/rgba\([^)]*,\s*0\)$/.test(c);

/**
 * Draw the content the portfolio shows on screen into a `gw` × `gh` canvas
 * (the world's pixel grid): boxes, borders, text and pictures, on a
 * transparent background (the page's own live background shows through). A
 * rendition, not a screenshot: enough for the blocks to settle into its
 * shape before the real content fades in.
 */
function drawPage(root: HTMLElement, gw: number, gh: number, images: boolean): CanvasRenderingContext2D | null {
  const W = window.innerWidth;
  const H = window.innerHeight;
  const sx = gw / W;
  const sy = gh / H;
  const cv = document.createElement("canvas");
  cv.width = gw;
  cv.height = gh;
  const g = cv.getContext("2d", { willReadFrequently: true });
  if (!g) return null;
  const onScreen = (r: DOMRect): boolean => r.width > 0 && r.height > 0 && r.right > 0 && r.bottom > 0 && r.left < W && r.top < H;
  // Elements faded out at the edges by a radial mask (the portrait frame): an ellipse in grid pixels.
  const radial = (el: Element): { cx: number; cy: number; rx: number; ry: number } | null => {
    const cs = getComputedStyle(el) as CSSStyleDeclaration & { webkitMaskImage?: string };
    if (!/radial-gradient/.test(`${cs.maskImage ?? ""} ${cs.webkitMaskImage ?? ""}`)) return null;
    const r = el.getBoundingClientRect();
    return { cx: (r.left + r.width / 2) * sx, cy: (r.top + r.height * 0.46) * sy, rx: r.width * 0.5 * sx, ry: r.height * 0.52 * sy };
  };
  const maskOf = (el: Element): ReturnType<typeof radial> => {
    for (let e: Element | null = el; e && e !== root; e = e.parentElement) {
      const m = radial(e);
      if (m) return m;
    }
    return null;
  };

  // Boxes and borders.
  for (const el of Array.from(root.querySelectorAll<HTMLElement>("*"))) {
    if (el instanceof HTMLCanvasElement || el instanceof HTMLImageElement || el instanceof SVGElement) continue;
    const r = el.getBoundingClientRect();
    if (!onScreen(r)) continue;
    const cs = getComputedStyle(el);
    if (cs.display === "none" || cs.visibility === "hidden") continue;
    if (visibleColour(cs.backgroundColor) && r.width < W * 0.98) {
      const m = radial(el);
      if (m) {
        // Solid in the middle, fading out to the edge, like the CSS mask.
        g.save();
        g.translate(m.cx, m.cy);
        g.scale(m.rx, m.ry);
        const fade = g.createRadialGradient(0, 0, 0, 0, 0, 1);
        fade.addColorStop(0, cs.backgroundColor);
        fade.addColorStop(0.62, cs.backgroundColor);
        fade.addColorStop(1, "rgba(0,0,0,0)");
        g.fillStyle = fade;
        g.fillRect(-1, -1, 2, 2);
        g.restore();
      } else {
        g.fillStyle = cs.backgroundColor;
        g.fillRect(r.left * sx, r.top * sy, r.width * sx, r.height * sy);
      }
    }
    if (parseFloat(cs.borderTopWidth) > 0 && visibleColour(cs.borderTopColor)) {
      g.strokeStyle = cs.borderTopColor;
      g.globalAlpha = 0.7;
      g.lineWidth = 1;
      g.strokeRect(Math.round(r.left * sx) + 0.5, Math.round(r.top * sy) + 0.5, Math.max(1, Math.round(r.width * sx) - 1), Math.max(1, Math.round(r.height * sy) - 1));
      g.globalAlpha = 1;
    } else if (parseFloat(cs.borderBottomWidth) > 0 && visibleColour(cs.borderBottomColor)) {
      g.fillStyle = cs.borderBottomColor;
      g.fillRect(r.left * sx, r.bottom * sy - 1, r.width * sx, 1);
    }
  }

  // Pictures (the portrait gets the page's grey-and-red hologram look).
  if (images) {
    for (const img of Array.from(root.querySelectorAll<HTMLImageElement>("img"))) {
      if (img.classList.contains("pf-holo-ghost") || !img.complete || img.naturalWidth === 0) continue;
      const r = img.getBoundingClientRect();
      if (!onScreen(r)) continue;
      // object-fit: cover, positioned 50% 30% like the CSS.
      const scale = Math.max(r.width / img.naturalWidth, r.height / img.naturalHeight);
      const cw = r.width / scale;
      const ch = r.height / scale;
      const cx = (img.naturalWidth - cw) * 0.5;
      const cy = (img.naturalHeight - ch) * 0.3;
      const holo = img.classList.contains("pf-holo-img");
      const m = maskOf(img);
      g.save();
      if (m) {
        g.beginPath();
        g.ellipse(m.cx, m.cy, m.rx * 0.86, m.ry * 0.86, 0, 0, Math.PI * 2);
        g.clip();
      }
      if (holo && img.parentElement) {
        // The portrait is larger than its frame, which crops it.
        const f = img.parentElement.getBoundingClientRect();
        g.beginPath();
        g.rect(f.left * sx, f.top * sy, f.width * sx, f.height * sy);
        g.clip();
      }
      if (holo && "filter" in g) g.filter = "grayscale(1) contrast(1.25) brightness(1.1)";
      g.drawImage(img, cx, cy, cw, ch, r.left * sx, r.top * sy, r.width * sx, r.height * sy);
      g.filter = "none";
      if (holo) {
        // The page tints the portrait; only where the picture is.
        g.globalCompositeOperation = "multiply";
        g.fillStyle = "rgb(255,217,198)";
        g.fillRect(r.left * sx, r.top * sy, r.width * sx, r.height * sy);
      }
      g.restore();
    }
  }

  // Text: single lines as text, wrapped lines as bars.
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  const canSpace = "letterSpacing" in g;
  g.textBaseline = "middle";
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const raw = n.textContent ?? "";
    if (!raw.trim()) continue;
    const parent = n.parentElement;
    if (!parent) continue;
    range.selectNodeContents(n);
    const rects = Array.from(range.getClientRects()).filter(onScreen);
    if (!rects.length) continue;
    const cs = getComputedStyle(parent);
    if (cs.display === "none" || cs.visibility === "hidden") continue;
    g.fillStyle = cs.color;
    if (rects.length === 1) {
      const r = rects[0];
      const size = parseFloat(cs.fontSize) * sy;
      g.font = `${cs.fontStyle} ${cs.fontWeight} ${size.toFixed(2)}px ${cs.fontFamily}`;
      if (canSpace) (g as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = cs.letterSpacing === "normal" ? "0px" : `${(parseFloat(cs.letterSpacing) * sx).toFixed(2)}px`;
      const text = cs.textTransform === "uppercase" ? raw.trim().toUpperCase() : raw.trim();
      g.fillText(text, r.left * sx, (r.top + r.height / 2) * sy, Math.max(1, r.width * sx));
    } else {
      g.globalAlpha = 0.45;
      for (const r of rects) g.fillRect(r.left * sx, (r.top + r.height * 0.3) * sy, r.width * sx, Math.max(1, r.height * 0.4 * sy));
      g.globalAlpha = 1;
    }
  }
  return g;
}

/** The page's pixels at the grid size (pictures left out if they cannot be read back). */
function pagePixels(root: HTMLElement, gw: number, gh: number): Uint8ClampedArray {
  for (const images of [true, false]) {
    const g = drawPage(root, gw, gh, images);
    if (!g) break;
    try {
      return g.getImageData(0, 0, gw, gh).data;
    } catch {
      /* a picture from another site tainted the canvas: try without pictures */
    }
  }
  return new Uint8ClampedArray(gw * gh * 4);
}

// ---------------------------------------------------------------------------
//  Blocks and elements
// ---------------------------------------------------------------------------

interface Grid {
  /** Block size in grid pixels, and blocks across / down. */
  size: number;
  bw: number;
  bh: number;
}

/** Mean brightness of each block of an RGBA image. */
function blockBrightness(px: Uint8ClampedArray, gw: number, gh: number, g: Grid): Float32Array {
  const out = new Float32Array(g.bw * g.bh);
  for (let by = 0; by < g.bh; by++) {
    for (let bx = 0; bx < g.bw; bx++) {
      let sum = 0;
      let n = 0;
      for (let y = by * g.size; y < Math.min(gh, (by + 1) * g.size); y++) {
        for (let x = bx * g.size; x < Math.min(gw, (bx + 1) * g.size); x++) {
          const o = (y * gw + x) * 4;
          sum += (px[o] * 0.21 + px[o + 1] * 0.72 + px[o + 2] * 0.07) * (px[o + 3] / 255);
          n++;
        }
      }
      out[by * g.bw + bx] = n ? sum / n : 0;
    }
  }
  return out;
}

interface BlockDepth {
  /** Nearest distance in each block (what sits in front decides which element it belongs to). */
  near: Float32Array;
  /**
   * 1 where the block is ground: the street gets farther as you look up the
   * screen, while upright things (lanterns, gates, trees, walls) do not.
   */
  ground: Uint8Array;
}

function blockDepth(depth: Float32Array, gw: number, gh: number, g: Grid): BlockDepth {
  const n = g.bw * g.bh;
  const near = new Float32Array(n);
  const ground = new Uint8Array(n);
  for (let by = 0; by < g.bh; by++) {
    const y0 = by * g.size;
    const y1 = Math.min(gh, y0 + g.size) - 1;
    for (let bx = 0; bx < g.bw; bx++) {
      let m = Infinity;
      let top = 0;
      let bottom = 0;
      let cols = 0;
      for (let x = bx * g.size; x < Math.min(gw, (bx + 1) * g.size); x++) {
        for (let y = y0; y <= y1; y++) m = Math.min(m, depth[y * gw + x]);
        const t = depth[y0 * gw + x];
        const b = depth[y1 * gw + x];
        if (t < SKY && b < SKY) {
          top += t;
          bottom += b;
          cols++;
        }
      }
      const i = by * g.bw + bx;
      near[i] = m;
      ground[i] = cols > 0 && y1 > y0 && (top - bottom) / Math.max(0.1, bottom) > 0.025 ? 1 : 0;
    }
  }
  return { near, ground };
}

interface Piece {
  blocks: number[];
  cx: number;
  cy: number;
  depth: number;
  /** Part of the street (broken in slabs after the things standing on it). */
  ground: boolean;
  sky: boolean;
}

/**
 * Group neighbouring blocks at a similar distance into elements (flood fill),
 * capped in size so long surfaces (the street, the sky) break in slabs.
 * Without depth, square patches stand in for elements.
 */
function findElements(g: Grid, bd: BlockDepth | null): Piece[] {
  const n = g.bw * g.bh;
  const label = new Int32Array(n).fill(-1);
  const elements: Piece[] = [];
  const depth = bd ? bd.near : null;
  const near = (a: number, b: number): boolean => {
    if (!bd) return false;
    const da = bd.near[a];
    const db = bd.near[b];
    if (da >= SKY || db >= SKY) return da >= SKY && db >= SKY;
    // Ground joins ground and upright joins upright: a lantern does not merge into the street under it.
    if (bd.ground[a] !== bd.ground[b]) return false;
    return Math.abs(da - db) < 0.35 + 0.08 * Math.min(da, db);
  };
  const cap = depth ? MAX_ELEMENT : 16;
  for (let seed = 0; seed < n; seed++) {
    if (label[seed] >= 0) continue;
    const id = elements.length;
    const list = [seed];
    label[seed] = id;
    for (let q = 0; q < list.length && list.length < cap; q++) {
      const i = list[q];
      const x = i % g.bw;
      const y = (i / g.bw) | 0;
      const around = [x > 0 ? i - 1 : -1, x < g.bw - 1 ? i + 1 : -1, y > 0 ? i - g.bw : -1, y < g.bh - 1 ? i + g.bw : -1];
      for (const j of around) {
        if (j < 0 || label[j] >= 0 || list.length >= cap) continue;
        if (depth ? near(i, j) : Math.floor(x / 4) === Math.floor((j % g.bw) / 4) && Math.floor(y / 4) === Math.floor(((j / g.bw) | 0) / 4)) {
          label[j] = id;
          list.push(j);
        }
      }
    }
    let sx = 0;
    let sy = 0;
    let sd = 0;
    for (const i of list) {
      sx += (i % g.bw) + 0.5;
      sy += ((i / g.bw) | 0) + 0.5;
      sd += depth ? Math.min(depth[i], SKY) : Math.random() * SKY;
    }
    const depthMean = sd / list.length;
    elements.push({ blocks: list, cx: sx / list.length, cy: sy / list.length, depth: depthMean, ground: !!bd && bd.ground[seed] === 1, sky: !!depth && depthMean >= SKY - 0.01 });
  }
  return elements;
}

/** Block indices ordered by brightness (random among equals), so like pairs with like. */
function byBrightness(lum: Float32Array): number[] {
  const order = Array.from(lum, (l, i) => [l + Math.random() * 3, i] as const);
  order.sort((a, b) => a[0] - b[0]);
  return order.map((x) => x[1]);
}

/**
 * Run the switch. Returns false (and does nothing) without WebGL, so the
 * caller can fall back to something simpler.
 */
export function pixelShift(o: PixelShiftOptions): boolean {
  const gp = preparePixelShift();
  if (!gp) return false;
  const { gl, canvas, attr, uni } = gp;
  const gw = o.world.width;
  const gh = o.world.height;
  const wctx = o.world.getContext("2d", { willReadFrequently: true });
  if (!wctx || gw * gh === 0) return false;
  const worldPx = wctx.getImageData(0, 0, gw, gh).data;
  const pagePx = pagePixels(o.page, gw, gh);

  const size = Math.max(2, Math.min(6, Math.round(BLOCK_CSS / Math.max(1, o.pixelSize))));
  const g: Grid = { size, bw: Math.ceil(gw / size), bh: Math.ceil(gh / size) };
  const nb = g.bw * g.bh;
  const depth = o.depth && o.depth.length === gw * gh ? blockDepth(o.depth, gw, gh, g) : null;
  const elements = findElements(g, depth);

  // Things standing in the world break first (nearest first), then the street
  // in slabs, then the sky; a little shuffle so equals do not go in lockstep.
  const order = elements.map((e, i) => [(e.sky ? 2000 : e.ground ? 1000 : 0) + e.depth + Math.random() * 1.5, i] as const).sort((a, b) => a[0] - b[0]);
  const delay = new Float32Array(nb);
  const burst = new Float32Array(nb * 2);
  const spread = new Float32Array(nb * 2);
  order.forEach(([, ei], rank) => {
    const e = elements[ei];
    const start = (rank / Math.max(1, order.length - 1)) * SPREAD;
    // The element bursts away from the middle of the screen, a little to one side.
    let a = Math.atan2(e.cy - g.bh / 2, e.cx - g.bw / 2) + (Math.random() - 0.5) * 1.0;
    if (Math.hypot(e.cx - g.bw / 2, e.cy - g.bh / 2) < 1) a = Math.random() * Math.PI * 2;
    const reach = gh * (0.12 + 0.18 * Math.random());
    for (const b of e.blocks) {
      const bx = (b % g.bw) + 0.5;
      const by = ((b / g.bw) | 0) + 0.5;
      const along = ((bx - e.cx) * Math.cos(a) + (by - e.cy) * Math.sin(a)) / Math.max(1, Math.sqrt(e.blocks.length));
      delay[b] = start + PEEL * (0.5 - 0.5 * Math.max(-1, Math.min(1, along))) + Math.random() * 0.03;
      burst[b * 2] = Math.cos(a) * reach;
      burst[b * 2 + 1] = Math.sin(a) * reach;
      const k = (0.6 + 0.6 * Math.random()) * size;
      spread[b * 2] = (bx - e.cx) * k;
      spread[b * 2 + 1] = (by - e.cy) * k;
    }
  });

  // Pair the k-th brightest world block with the k-th brightest page block.
  const wOrder = byBrightness(blockBrightness(worldPx, gw, gh, g));
  const pOrder = byBrightness(blockBrightness(pagePx, gw, gh, g));
  const out = o.direction === "out";
  const data = new Float32Array(nb * 14);
  for (let k = 0; k < nb; k++) {
    const w = wOrder[k];
    const p = pOrder[k];
    const wx = (w % g.bw) * size;
    const wy = ((w / g.bw) | 0) * size;
    const px = (p % g.bw) * size;
    const py = ((p / g.bw) | 0) * size;
    const d = k * 14;
    // Start and end swap on the way back; the elements that broke first are rebuilt last.
    const [sx, sy, ex, ey] = out ? [wx, wy, px, py] : [px, py, wx, wy];
    data[d] = sx + size / 2;
    data[d + 1] = sy + size / 2;
    data[d + 2] = ex + size / 2;
    data[d + 3] = ey + size / 2;
    data[d + 4] = sx;
    data[d + 5] = sy;
    data[d + 6] = ex;
    data[d + 7] = ey;
    data[d + 8] = burst[w * 2];
    data[d + 9] = burst[w * 2 + 1];
    data[d + 10] = spread[w * 2];
    data[d + 11] = spread[w * 2 + 1];
    data[d + 12] = out ? delay[w] : SPREAD + PEEL - delay[w];
    data[d + 13] = Math.random();
  }

  const dpr = Math.min(2, window.devicePixelRatio || 1);
  canvas.width = Math.max(1, Math.round(window.innerWidth * dpr));
  canvas.height = Math.max(1, Math.round(window.innerHeight * dpr));
  gl.viewport(0, 0, canvas.width, canvas.height);
  gl.useProgram(gp.program);
  gl.bindBuffer(gl.ARRAY_BUFFER, gp.buffer);
  gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
  const stride = 14 * 4;
  const bind = (loc: number, count: number, offset: number): void => {
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, count, gl.FLOAT, false, stride, offset);
  };
  bind(attr.pos, 4, 0);
  bind(attr.uv, 4, 16);
  bind(attr.move, 4, 32);
  bind(attr.time, 2, 48);

  // Textures: the image the blocks start as, and the one they end as.
  const upload = (unit: number, tex: WebGLTexture, px: Uint8ClampedArray): void => {
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gw, gh, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(px.buffer, px.byteOffset, px.byteLength));
  };
  upload(0, gp.texFrom, out ? worldPx : pagePx);
  upload(1, gp.texTo, out ? pagePx : worldPx);
  gl.uniform1i(uni.from, 0);
  gl.uniform1i(uni.to, 1);
  gl.uniform1f(uni.fly, FLY);
  gl.uniform2f(uni.grid, gw, gh);
  gl.uniform2f(uni.tex, gw, gh);
  gl.uniform1f(uni.block, size);
  // One block in device pixels, rounded up so blocks at rest leave no seams.
  gl.uniform1f(uni.point, Math.min(gp.maxPoint / 1.3, Math.ceil(Math.max(canvas.width / gw, canvas.height / gh) * size)));
  gl.clearColor(0, 0, 0, 0);

  const draw = (t: number): void => {
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.uniform1f(uni.t, t);
    gl.drawArrays(gl.POINTS, 0, nb);
  };

  const settle = SPREAD + PEEL + 0.03 + FLY;
  // The blocks carry the page's text and pictures; the real ones stay hidden
  // (the live background does not) until the blocks have landed.
  o.page.classList.add("pf-shifting");
  canvas.classList.remove("fading", "appearing", "shown");
  if (!out) canvas.classList.add("appearing");
  // First frame drawn before the canvas goes in, so it never flashes.
  draw(0);
  document.body.append(canvas);
  if (!out) requestAnimationFrame(() => canvas.classList.add("shown"));

  let start = -1;
  const lead = out ? 0 : FADE_IN;
  const step = (now: number): void => {
    if (start < 0) start = now;
    const t = (now - start) / 1000 - lead;
    draw(Math.max(0, t));
    if (t < settle + (out ? HOLD : 0)) {
      requestAnimationFrame(step);
      return;
    }
    if (out) {
      // The real content fades in as the blocks fade out.
      o.page.classList.remove("pf-shifting");
      canvas.classList.add("fading");
      window.setTimeout(() => {
        canvas.remove();
        o.onDone();
      }, FADE_OUT * 1000 + 30);
    } else {
      o.onDone();
      // Let the change underneath paint first, then lift the overlay.
      requestAnimationFrame(() => {
        canvas.remove();
        o.page.classList.remove("pf-shifting");
      });
    }
  };
  requestAnimationFrame(step);
  return true;
}
