/**
 * Procedural geometry, materials and canvas textures.
 *
 * Everything in the district is built here from boxes, cylinders and a few
 * low-poly shapes. Static geometry is merged per material into a handful of
 * draw calls. Anything that animates on its own (neon signs, fires, screens)
 * keeps its own mesh and material.
 *
 * The walk grid is blocked here as props are placed, so collision always
 * matches what is visible.
 */

import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import type { Progress } from "../types";
import { defaultToolCanvas, loadToolImage } from "../toolImage";
import { defaultPortraitCanvas, hologram, loadPortrait } from "../portrait";
import {
  CAVE,
  CAVE_HEART,
  caveOutline,
  groundY,
  BRIDGE,
  BUILDINGS,
  CANAL,
  LANDMARKS,
  LANTERNS,
  POND,
  POND_SHALLOWS_ROCK,
  ROADS,
  SIGNPOST,
  SIGNPOST_ZONES,
  SLOTS,
  WORLD,
  ZONES,
  ZONE_BY_ID,
  ZONE_ENTRY,
  pondOutline,
  type Building,
  type GroundKind,
  type Pt,
  type Rect,
  type WalkGrid,
  type ZoneId,
} from "./map";

// ---------------------------------------------------------------------------
//  Palette
// ---------------------------------------------------------------------------

export const PALETTE = {
  onyx: 0x0e0e10,
  charcoal: 0x1a1a1d,
  stone: 0x232327,
  stone2: 0x2b2b30,
  red: 0xe10600,
  crimson: 0x8b0000,
  bone: 0xe8e6e3,
  steel: 0x8a8f98,
  /** The single allowed exception to the palette. */
  skin: 0xd9a784,
} as const;

const HEX = {
  onyx: "#0e0e10",
  charcoal: "#1a1a1d",
  stone: "#232327",
  stone2: "#2b2b30",
  red: "#e10600",
  crimson: "#8b0000",
  bone: "#e8e6e3",
  steel: "#8a8f98",
} as const;

// ---------------------------------------------------------------------------
//  Public types
// ---------------------------------------------------------------------------

export type InteractKind =
  | { kind: "operator" }
  | { kind: "scoreboard" }
  /** index selects one win (a specific blade); omitted lists all. */
  | { kind: "blades"; index?: number }
  /** index selects one write-up (a specific scroll). */
  | { kind: "scrolls"; index?: number }
  /** index selects one tool (a specific bench). */
  | { kind: "forge"; index?: number }
  /** index selects one chest in the cave; omitted lists all. */
  | { kind: "chests"; index?: number }
  | { kind: "informant" }
  /** One step of the operator's path (a hanging scroll on the dojo's back wall). */
  | { kind: "path"; index: number }
  /** The dojo's tameshigiri stand: cut the tatami. */
  | { kind: "cut" }
  /** Arena gong: struck in the world, no dialog. */
  | { kind: "gong" }
  /** Arena brazier: stoked in the world, no dialog. */
  | { kind: "brazier"; index: number }
  /** The direction board at the crossroads: a map, and the way to every section. */
  | { kind: "directions" }
  /** One GSA category, flown as a banner along the arena's west side. */
  | { kind: "category"; index: number };

/** Shorten a title for the interaction prompt. */
function short(s: string, max = 30): string {
  const t = s.trim();
  if (!t) return "—";
  return t.length > max ? t.slice(0, max - 1).trimEnd() + "…" : t;
}

export interface Interactable {
  id: string;
  /** Verb shown in the prompt, e.g. "Open scoreboard". */
  label: string;
  action: InteractKind;
  /** World-space hit volume for taps. */
  box: THREE.Box3;
  /** Where to walk to before opening (tap-to-move). */
  approach: Pt;
  /** Optional smaller volume used for taps only (taps elsewhere pass through). */
  tapBox?: THREE.Box3;
  /** Point the view settles on while inspecting; defaults to the box centre. */
  focus?: THREE.Vector3;
}

export interface NeonSign {
  material: THREE.MeshBasicMaterial;
  base: THREE.Color;
  seed: number;
  /** 0..1, how strongly it flickers. */
  amount: number;
}

export interface Pulse {
  materials: THREE.MeshBasicMaterial[];
  baseColors: THREE.Color[];
  light: THREE.PointLight | null;
  baseIntensity: number;
  speed: number;
  phase: number;
  /** Optional object to breathe in scale. */
  scaleTarget: THREE.Object3D | null;
  /** Extra flare (0..1) added by a gong strike or stoking; fx decays it. */
  boost?: number;
}

/** Handles for the Arena Gate's interactive pieces, driven by fx. */
export interface ArenaFx {
  toriiLight: THREE.PointLight;
  toriiBase: number;
  scoreLight: THREE.PointLight;
  scoreBase: number;
  /** Hangs from its frame; fx swings it about z. */
  gong: THREE.Group;
  /** Shockwave rings sent out from the gong face. */
  rings: { mesh: THREE.Mesh; mat: THREE.MeshBasicMaterial }[];
  braziers: { pulse: Pulse; at: THREE.Vector3 }[];
}

export interface WorldBuild {
  /** Static props above ground. Mirrored for reflections. */
  props: THREE.Group;
  /** Ground planes and anything below y = 0. Not mirrored. */
  ground: THREE.Group;
  /** Mirrored clone of props (scale.y = -1). */
  mirror: THREE.Group;
  /** Point lights (never mirrored). */
  lights: THREE.Group;
  pointLights: THREE.PointLight[];
  interactables: Interactable[];
  neons: NeonSign[];
  pulses: Pulse[];
  /** Materials that dim when lastActive is stale. */
  lanternMaterials: THREE.MeshBasicMaterial[];
  lanternLights: { light: THREE.PointLight; base: number }[];
  /** Additive red glow behind signs, the scoreboard and fires; faded by day so it does not show as pink boxes against the haze. */
  glows: { material: THREE.MeshBasicMaterial; base: number }[];
  water: { mesh: THREE.Mesh; texture: THREE.Texture };
  /** Ripple layer on the koi pond (drifted by fx). */
  pondRipple: THREE.Texture;
  sakura: THREE.Vector3;
  /** How many physical slots are filled (capped by the slot count). */
  slotCounts: { blades: number; shelves: number; benches: number; chests: number };
  /** Screen on each filled workbench, showing the tool's picture (or the default). */
  toolScreens: { index: number; state: "default" | "loading" | "image" }[];
  /** The operator's portrait on the dojo's holographic ID card (the default ronin until a picture loads). */
  holoPortrait: { state: "default" | "loading" | "image" };
  /** The direction board's arrows: which section each points to, where its English label sits, and its pointing direction (unit, ground plane). */
  signBoards: { zone: ZoneId; label: THREE.Vector3; dir: Pt }[];
  /** Animated props (katanas, scrolls). Not part of the static mirror; fx mirrors them per frame. */
  dynamic: THREE.Group;
  rigs: Rig[];
  cutStand: CutStand | null;
  arena: ArenaFx | null;
  dispose(): void;
}

/** An animated prop tied to an interactable (same id): 0 = closed, 1 = open. */
export interface Rig {
  id: string;
  root: THREE.Group;
  /** Set for props below street level, which the wet ground must not reflect. */
  noMirror?: boolean;
  /** Apply an eased open amount (0..1) and a hover glow amount (0..1). */
  apply(open: number, hover: number): void;
  /** Optional idle motion, run every frame before apply (skipped under reduced motion). */
  tick?(dt: number, t: number): void;
}

/** The dojo's cutting stand: the top of the tatami roll comes off when cut. */
export interface CutStand {
  /** Upper half of the roll, animated by fx. */
  top: THREE.Group;
  rest: THREE.Vector3;
  /** Red slash streak across the cut. */
  slash: THREE.Mesh;
  slashMat: THREE.MeshBasicMaterial;
}

// ---------------------------------------------------------------------------
//  Small utilities
// ---------------------------------------------------------------------------

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const ctx = c.getContext("2d");
  if (!ctx) throw new Error("2D canvas unavailable");
  ctx.imageSmoothingEnabled = false;
  return [c, ctx];
}

function pixelTexture(canvas: HTMLCanvasElement, repeat?: [number, number]): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(canvas);
  t.magFilter = THREE.NearestFilter;
  t.minFilter = THREE.NearestFilter;
  t.generateMipmaps = false;
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = THREE.RepeatWrapping;
  if (repeat) t.repeat.set(repeat[0], repeat[1]);
  t.needsUpdate = true;
  return t;
}

const _pos = new THREE.Vector3();
const _quat = new THREE.Quaternion();
const _scale = new THREE.Vector3();
const _euler = new THREE.Euler();

function tr(x: number, y: number, z: number, ry = 0, sx = 1, sy = 1, sz = 1, rx = 0, rz = 0): THREE.Matrix4 {
  _pos.set(x, y, z);
  _euler.set(rx, ry, rz, "YXZ");
  _quat.setFromEuler(_euler);
  _scale.set(sx, sy, sz);
  return new THREE.Matrix4().compose(_pos, _quat, _scale);
}

// ---------------------------------------------------------------------------
//  Textures
// ---------------------------------------------------------------------------

function pavingTexture(): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(64, 64);
  const rnd = mulberry32(11);
  const tones = ["#232327", "#26262a", "#2b2b30", "#202024", "#28282c"];
  for (let ty = 0; ty < 4; ty++) {
    for (let tx = 0; tx < 4; tx++) {
      ctx.fillStyle = tones[Math.floor(rnd() * tones.length)];
      ctx.fillRect(tx * 16, ty * 16, 16, 16);
    }
  }
  ctx.fillStyle = "#141416";
  for (let i = 0; i < 64; i += 16) {
    ctx.fillRect(0, i, 64, 1);
    ctx.fillRect(i, 0, 1, 64);
  }
  ctx.fillStyle = "#35353b";
  for (let i = 0; i < 26; i++) ctx.fillRect(Math.floor(rnd() * 64), Math.floor(rnd() * 64), 1, 1);
  return pixelTexture(c);
}

function tatamiTexture(): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(64, 64);
  ctx.fillStyle = "#2a2a2e";
  ctx.fillRect(0, 0, 64, 64);
  ctx.fillStyle = "#26262a";
  for (let y = 0; y < 64; y += 2) ctx.fillRect(0, y, 64, 1);
  ctx.fillStyle = "#121214";
  ctx.fillRect(0, 0, 64, 3);
  ctx.fillRect(0, 31, 64, 3);
  ctx.fillRect(0, 0, 3, 64);
  ctx.fillRect(31, 0, 3, 32);
  ctx.fillStyle = "#3a0000";
  ctx.fillRect(0, 1, 64, 1);
  ctx.fillRect(0, 32, 64, 1);
  return pixelTexture(c);
}

function gravelTexture(): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(64, 64);
  const rnd = mulberry32(7);
  const tones = ["#1e1e21", "#232327", "#28282c", "#1a1a1d", "#2b2b30"];
  for (let y = 0; y < 64; y++) {
    for (let x = 0; x < 64; x++) {
      ctx.fillStyle = tones[Math.floor(rnd() * tones.length)];
      ctx.fillRect(x, y, 1, 1);
    }
  }
  ctx.fillStyle = "#141416";
  for (let y = 3; y < 64; y += 8) ctx.fillRect(0, y, 64, 1);
  return pixelTexture(c);
}

function gridTexture(): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(64, 64);
  ctx.fillStyle = "#16161a";
  ctx.fillRect(0, 0, 64, 64);
  ctx.fillStyle = "#2b2b30";
  for (let i = 0; i < 64; i += 8) {
    ctx.fillRect(0, i, 64, 2);
    ctx.fillRect(i, 0, 2, 64);
  }
  ctx.fillStyle = "#0e0e10";
  for (let y = 2; y < 64; y += 8) for (let x = 2; x < 64; x += 8) ctx.fillRect(x + 2, y + 2, 2, 2);
  ctx.fillStyle = "#8a8f98";
  for (let i = 0; i < 64; i += 32) ctx.fillRect(i, i, 1, 1);
  return pixelTexture(c);
}

function scorchedTexture(): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(64, 64);
  const rnd = mulberry32(21);
  ctx.fillStyle = "#121214";
  ctx.fillRect(0, 0, 64, 64);
  for (let i = 0; i < 40; i++) {
    ctx.fillStyle = rnd() < 0.5 ? "#1a1a1d" : "#171719";
    ctx.fillRect(Math.floor(rnd() * 64), Math.floor(rnd() * 64), 2 + Math.floor(rnd() * 6), 2 + Math.floor(rnd() * 4));
  }
  ctx.fillStyle = "#3a0000";
  for (let i = 0; i < 12; i++) {
    let x = Math.floor(rnd() * 64);
    let y = Math.floor(rnd() * 64);
    for (let s = 0; s < 8; s++) {
      ctx.fillRect(x, y, 1, 1);
      x += rnd() < 0.5 ? 1 : 0;
      y += rnd() < 0.6 ? 1 : -1;
    }
  }
  ctx.fillStyle = "#8b0000";
  for (let i = 0; i < 6; i++) ctx.fillRect(Math.floor(rnd() * 64), Math.floor(rnd() * 64), 1, 1);
  return pixelTexture(c);
}

function crackedTexture(): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(64, 64);
  const rnd = mulberry32(33);
  ctx.fillStyle = "#1a1a1d";
  ctx.fillRect(0, 0, 64, 64);
  ctx.fillStyle = "#1f1f23";
  for (let i = 0; i < 30; i++) ctx.fillRect(Math.floor(rnd() * 64), Math.floor(rnd() * 64), 3, 3);
  ctx.fillStyle = "#0e0e10";
  for (let i = 0; i < 9; i++) {
    let x = Math.floor(rnd() * 64);
    let y = Math.floor(rnd() * 64);
    const len = 10 + Math.floor(rnd() * 20);
    for (let s = 0; s < len; s++) {
      ctx.fillRect(x, y, 1, 1);
      const r = rnd();
      if (r < 0.35) x += 1;
      else if (r < 0.5) x -= 1;
      else y += 1;
    }
  }
  return pixelTexture(c);
}

function rippleTexture(): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(64, 64);
  const rnd = mulberry32(5);
  ctx.clearRect(0, 0, 64, 64);
  ctx.fillStyle = "rgba(138,143,152,0.9)";
  for (let i = 0; i < 18; i++) {
    const y = Math.floor(rnd() * 64);
    const x = Math.floor(rnd() * 64);
    ctx.fillRect(x, y, 4 + Math.floor(rnd() * 10), 1);
  }
  return pixelTexture(c);
}

/** Pond bed: dark pebbles with a few pale stones. One tile spans 2 m. */
function pebbleTexture(): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(32, 32);
  const rnd = mulberry32(17);
  ctx.fillStyle = "#121215";
  ctx.fillRect(0, 0, 32, 32);
  const tones = ["#1a1a1d", "#202024", "#17171a", "#26262a"];
  for (let i = 0; i < 70; i++) {
    ctx.fillStyle = tones[Math.floor(rnd() * tones.length)];
    ctx.fillRect(Math.floor(rnd() * 32), Math.floor(rnd() * 32), 1 + Math.floor(rnd() * 3), 1 + Math.floor(rnd() * 2));
  }
  ctx.fillStyle = "#4a4d53";
  for (let i = 0; i < 7; i++) ctx.fillRect(Math.floor(rnd() * 32), Math.floor(rnd() * 32), 1, 1);
  return pixelTexture(c);
}

/** Stepped radial glow (pixel rings) for the lamps under the pond water. */
function ringGlowTexture(): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(32, 32);
  ctx.clearRect(0, 0, 32, 32);
  const rings: [number, string][] = [
    [15, "rgba(225,6,0,0.18)"],
    [11, "rgba(225,6,0,0.32)"],
    [7, "rgba(225,6,0,0.55)"],
    [3, "rgba(225,6,0,0.9)"],
  ];
  for (const [r, col] of rings) {
    ctx.fillStyle = col;
    for (let y = 0; y < 32; y++) {
      for (let x = 0; x < 32; x++) {
        const dx = x + 0.5 - 16;
        const dy = y + 0.5 - 16;
        if (dx * dx + dy * dy <= r * r) ctx.fillRect(x, y, 1, 1);
      }
    }
  }
  const t = pixelTexture(c);
  t.wrapS = THREE.ClampToEdgeWrapping;
  t.wrapT = THREE.ClampToEdgeWrapping;
  return t;
}

function facadeTexture(seed: number): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(64, 128);
  const rnd = mulberry32(seed);
  ctx.fillStyle = HEX.charcoal;
  ctx.fillRect(0, 0, 64, 128);
  ctx.fillStyle = "#141416";
  for (let y = 0; y < 128; y += 16) ctx.fillRect(0, y, 64, 1);
  for (let r = 0; r < 8; r++) {
    for (let col = 0; col < 4; col++) {
      const x = 5 + col * 16;
      const y = 4 + r * 16;
      const roll = rnd();
      ctx.fillStyle = roll < 0.28 ? "#6b6e75" : roll < 0.33 ? HEX.crimson : HEX.onyx;
      ctx.fillRect(x, y, 7, 9);
      if (roll < 0.28) {
        ctx.fillStyle = "#3a3c42";
        ctx.fillRect(x, y + 4, 7, 1);
      }
    }
  }
  return pixelTexture(c);
}

function signTexture(text: string): THREE.CanvasTexture {
  const chars = Array.from(text);
  const [c, ctx] = makeCanvas(32, chars.length * 34 + 10);
  ctx.clearRect(0, 0, c.width, c.height);
  ctx.font = "500 26px 'Noto Sans JP', sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = HEX.red;
  chars.forEach((ch, i) => ctx.fillText(ch, 16, 22 + i * 34));
  const t = pixelTexture(c);
  t.wrapS = THREE.ClampToEdgeWrapping;
  t.wrapT = THREE.ClampToEdgeWrapping;
  return t;
}

function bannerTexture(kanji: string): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(24, 72);
  ctx.fillStyle = HEX.crimson;
  ctx.fillRect(0, 0, 24, 72);
  ctx.fillStyle = "#6a0000";
  ctx.fillRect(0, 66, 24, 6);
  ctx.fillRect(0, 0, 1, 72);
  ctx.fillRect(23, 0, 1, 72);
  ctx.font = "500 15px 'Noto Sans JP', sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = HEX.bone;
  Array.from(kanji).forEach((ch, i) => ctx.fillText(ch, 12, 18 + i * 20));
  const t = pixelTexture(c);
  t.wrapS = THREE.ClampToEdgeWrapping;
  t.wrapT = THREE.ClampToEdgeWrapping;
  return t;
}

/** Unrolled hand-scroll paper: ruled columns, a red seal, a small record mark. */
function paperTexture(): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(128, 48);
  ctx.fillStyle = HEX.bone;
  ctx.fillRect(0, 0, 128, 48);
  ctx.fillStyle = "#d6d3ce";
  for (let x = 12; x < 116; x += 9) ctx.fillRect(x, 6, 1, 36);
  ctx.fillStyle = "#1a1a1d";
  ctx.fillRect(0, 0, 128, 2);
  ctx.fillRect(0, 46, 128, 2);
  ctx.fillStyle = HEX.crimson;
  ctx.fillRect(0, 2, 3, 44);
  ctx.fillRect(125, 2, 3, 44);
  ctx.fillStyle = HEX.red;
  ctx.fillRect(106, 34, 8, 8);
  ctx.font = "500 12px 'Noto Sans JP', sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText("記", 20, 16);
  const t = pixelTexture(c);
  t.wrapS = THREE.ClampToEdgeWrapping;
  t.wrapT = THREE.ClampToEdgeWrapping;
  return t;
}

function scrollTexture(): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(24, 64);
  ctx.fillStyle = HEX.bone;
  ctx.fillRect(0, 0, 24, 64);
  ctx.fillStyle = HEX.onyx;
  ctx.fillRect(0, 0, 24, 4);
  ctx.fillRect(0, 60, 24, 4);
  ctx.font = "500 14px 'Noto Sans JP', sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = HEX.red;
  ctx.fillText("浪", 12, 22);
  ctx.fillText("人", 12, 42);
  const t = pixelTexture(c);
  t.wrapS = THREE.ClampToEdgeWrapping;
  t.wrapT = THREE.ClampToEdgeWrapping;
  return t;
}

const ID_CARD_W = 96;
const ID_CARD_H = 128;

/**
 * Holographic operator ID card: red frame, the operator's portrait as a red
 * hologram (already treated by portrait.ts), ID lines and a 浪 seal. Kanji
 * only (no Latin type in the 3D scene).
 */
function drawIdCard(ctx: CanvasRenderingContext2D, portrait: HTMLCanvasElement): void {
  const W = ID_CARD_W;
  const H = ID_CARD_H;
  ctx.clearRect(0, 0, W, H);
  ctx.fillStyle = "rgba(14,14,16,0.82)";
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = HEX.red;
  ctx.fillRect(0, 0, W, 3);
  ctx.fillRect(0, H - 3, W, 3);
  ctx.fillRect(0, 0, 3, H);
  ctx.fillRect(W - 3, 0, 3, H);
  ctx.fillStyle = "#2a0000";
  for (let y = 6; y < H - 4; y += 6) ctx.fillRect(4, y, W - 8, 1); // scanlines
  // Portrait plate with red corner ticks.
  ctx.fillStyle = "#160000";
  ctx.fillRect(12, 10, 72, 72);
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(portrait, 16, 14, 64, 64);
  ctx.imageSmoothingEnabled = false;
  ctx.fillStyle = HEX.red;
  for (const [x, y, dx, dy] of [
    [12, 10, 1, 1],
    [84, 10, -1, 1],
    [12, 82, 1, -1],
    [84, 82, -1, -1],
  ]) {
    ctx.fillRect(dx > 0 ? x : x - 8, dy > 0 ? y : y - 2, 8, 2);
    ctx.fillRect(dx > 0 ? x : x - 2, dy > 0 ? y : y - 8, 2, 8);
  }
  ctx.fillStyle = HEX.bone;
  ctx.fillRect(12, 89, 46, 3);
  ctx.fillStyle = HEX.steel;
  ctx.fillRect(12, 98, 54, 2);
  ctx.fillRect(12, 105, 34, 2);
  ctx.fillRect(12, 112, 42, 2);
  ctx.fillStyle = HEX.red;
  ctx.fillRect(68, 98, 16, 16);
  ctx.font = "500 13px 'Noto Sans JP', sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = HEX.bone;
  ctx.fillText("浪", 76, 107);
}

const NUMERALS = ["一", "二", "三", "四", "五", "六", "七", "八", "九", "十"];

/** A hanging scroll for one step of the path: brocade bands, the step numeral, a column of writing, a red seal. */
function pathScrollTexture(step: number): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(32, 96);
  ctx.fillStyle = HEX.bone;
  ctx.fillRect(0, 0, 32, 96);
  ctx.fillStyle = HEX.crimson;
  ctx.fillRect(0, 0, 32, 7);
  ctx.fillRect(0, 89, 32, 7);
  ctx.fillStyle = "#6a0000";
  ctx.fillRect(0, 7, 32, 1);
  ctx.fillRect(0, 88, 32, 1);
  ctx.fillStyle = "#cfccc7";
  ctx.fillRect(3, 8, 1, 80);
  ctx.fillRect(28, 8, 1, 80);
  ctx.font = "500 18px 'Noto Sans JP', sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = HEX.red;
  ctx.fillText(NUMERALS[step] ?? "十", 16, 21);
  ctx.fillStyle = "#3a3a40";
  const rnd = mulberry32(50 + step);
  for (let y = 36; y < 76; y += 3) {
    if (rnd() < 0.82) ctx.fillRect(15, y, 2, 2);
  }
  ctx.fillStyle = HEX.red;
  ctx.fillRect(20, 76, 6, 6);
  const t = pixelTexture(c);
  t.wrapS = THREE.ClampToEdgeWrapping;
  t.wrapT = THREE.ClampToEdgeWrapping;
  return t;
}

function wrapAngle(a: number): number {
  let d = a % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}

/**
 * The scoreboard face itself carries no text: the numbers are drawn as crisp
 * HTML anchored to the board (see main.ts), so they never pixelate.
 */
function boardTexture(): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(64, 32);
  ctx.fillStyle = "#0a0a0c";
  ctx.fillRect(0, 0, 64, 32);
  ctx.fillStyle = "#141417";
  for (let x = 0; x < 64; x += 8) ctx.fillRect(x, 0, 1, 32);
  for (let y = 0; y < 32; y += 8) ctx.fillRect(0, y, 64, 1);
  ctx.fillStyle = HEX.red;
  ctx.fillRect(0, 0, 64, 1);
  ctx.fillStyle = "#2a0000";
  ctx.fillRect(31, 4, 1, 24);
  return pixelTexture(c);
}

// ---------------------------------------------------------------------------
//  Materials
// ---------------------------------------------------------------------------

function lambert(color: number, extra: Partial<THREE.MeshLambertMaterialParameters> = {}): THREE.MeshLambertMaterial {
  return new THREE.MeshLambertMaterial({ color, flatShading: true, ...extra });
}

function basic(color: number, extra: Partial<THREE.MeshBasicMaterialParameters> = {}): THREE.MeshBasicMaterial {
  return new THREE.MeshBasicMaterial({ color, ...extra });
}

function glowMaterial(opacity = 0.2): THREE.MeshBasicMaterial {
  return new THREE.MeshBasicMaterial({
    color: PALETTE.red,
    transparent: true,
    opacity,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
}

function createMaterials() {
  return {
    onyx: lambert(PALETTE.onyx),
    lacquer: lambert(0x111113),
    charcoal: lambert(PALETTE.charcoal),
    stone: lambert(PALETTE.stone),
    stone2: lambert(PALETTE.stone2),
    steel: lambert(PALETTE.steel),
    bone: lambert(PALETTE.bone),
    crimson: lambert(PALETTE.crimson, { emissive: 0x2a0000 }),
    redPaint: lambert(PALETTE.red, { emissive: 0x4a0200 }),
    skin: lambert(PALETTE.skin),
    cloth: lambert(0x161618),
    neon: basic(PALETTE.red),
    ledOff: basic(PALETTE.stone2),
    /** Pale coping stone, so the pond rim reads against the paving. */
    rimStone: lambert(0x3a3a40),
    lantern: basic(PALETTE.bone),
    lanternRed: basic(PALETTE.red),
    /** Festival lanterns on the wires: lit paper, warmer than the neon. */
    lanternWarm: basic(0xff8a3c),
    /** Cave rock, inside (drawn on both faces; no haze underground) and the hill over it. */
    caveRock: lambert(0x5c474e, { side: THREE.DoubleSide, fog: false }),
    caveHill: lambert(0x26262b, { side: THREE.DoubleSide }),
    crystal: lambert(0xc01208, { emissive: 0x8a0500 }),
    chestWood: lambert(0x5a2418, { emissive: 0x180603 }),
    gold: lambert(0xd8a040, { emissive: 0x4a2c08 }),
    glow: glowMaterial(0.18),
    glowSoft: glowMaterial(0.1),
  };
}

type Materials = ReturnType<typeof createMaterials>;

// ---------------------------------------------------------------------------
//  Static batcher: merges geometry per material
// ---------------------------------------------------------------------------

const UNIT_BOX = new THREE.BoxGeometry(1, 1, 1);
const UNIT_CYL = new THREE.CylinderGeometry(1, 1, 1, 8);
const UNIT_CYL6 = new THREE.CylinderGeometry(1, 1, 1, 6);
const UNIT_CONE4 = new THREE.ConeGeometry(1, 1, 4);
const UNIT_CONE8 = new THREE.ConeGeometry(1, 1, 8);
const UNIT_ICO = new THREE.IcosahedronGeometry(1, 0);
const UNIT_PLANE = new THREE.PlaneGeometry(1, 1);

class Batcher {
  private buckets = new Map<THREE.Material, THREE.BufferGeometry[]>();

  add(geo: THREE.BufferGeometry, mat: THREE.Material, m: THREE.Matrix4): void {
    const g = geo.index ? geo.toNonIndexed() : geo.clone();
    for (const name of Object.keys(g.attributes)) {
      if (name !== "position" && name !== "normal" && name !== "uv") g.deleteAttribute(name);
    }
    g.applyMatrix4(m);
    let list = this.buckets.get(mat);
    if (!list) {
      list = [];
      this.buckets.set(mat, list);
    }
    list.push(g);
  }

  box(mat: THREE.Material, sx: number, sy: number, sz: number, x: number, yBottom: number, z: number, ry = 0): void {
    this.add(UNIT_BOX, mat, tr(x, yBottom + sy / 2, z, ry, sx, sy, sz));
  }

  cyl(mat: THREE.Material, r: number, h: number, x: number, yBottom: number, z: number, sides: 6 | 8 = 8): void {
    this.add(sides === 8 ? UNIT_CYL : UNIT_CYL6, mat, tr(x, yBottom + h / 2, z, 0, r, h, r));
  }

  cone(mat: THREE.Material, r: number, h: number, x: number, yBottom: number, z: number, sides: 4 | 8 = 4, ry = 0): void {
    this.add(sides === 4 ? UNIT_CONE4 : UNIT_CONE8, mat, tr(x, yBottom + h / 2, z, ry, r, h, r));
  }

  ico(mat: THREE.Material, r: number, x: number, y: number, z: number, ry = 0, sy = 1): void {
    this.add(UNIT_ICO, mat, tr(x, y, z, ry, r, r * sy, r));
  }

  /** Vertical quad facing +z (rotate with ry). */
  quad(mat: THREE.Material, w: number, h: number, x: number, yCenter: number, z: number, ry = 0): void {
    this.add(UNIT_PLANE, mat, tr(x, yCenter, z, ry, w, h, 1));
  }

  flush(parent: THREE.Object3D): THREE.Mesh[] {
    const out: THREE.Mesh[] = [];
    for (const [mat, list] of this.buckets) {
      const merged = mergeGeometries(list, false);
      for (const g of list) g.dispose();
      if (!merged) continue;
      merged.computeBoundingSphere();
      const mesh = new THREE.Mesh(merged, mat);
      mesh.matrixAutoUpdate = false;
      parent.add(mesh);
      out.push(mesh);
    }
    this.buckets.clear();
    return out;
  }
}

// ---------------------------------------------------------------------------
//  Characters (not batched: they animate)
// ---------------------------------------------------------------------------

export interface Humanoid {
  root: THREE.Group;
  legL: THREE.Group;
  legR: THREE.Group;
  armL: THREE.Group;
  armR: THREE.Group;
  body: THREE.Group;
}

function boxMesh(mat: THREE.Material, sx: number, sy: number, sz: number, x: number, y: number, z: number): THREE.Mesh {
  const m = new THREE.Mesh(UNIT_BOX, mat);
  m.scale.set(sx, sy, sz);
  m.position.set(x, y, z);
  return m;
}

export function buildHumanoid(M: Materials, opts: { hat?: boolean; hood?: boolean; katana?: boolean; cloth?: THREE.Material } = {}): Humanoid {
  const cloth = opts.cloth ?? M.cloth;
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);

  const legL = new THREE.Group();
  legL.position.set(-0.13, 0.86, 0);
  legL.add(boxMesh(M.onyx, 0.2, 0.86, 0.24, 0, -0.43, 0));
  const legR = new THREE.Group();
  legR.position.set(0.13, 0.86, 0);
  legR.add(boxMesh(M.onyx, 0.2, 0.86, 0.24, 0, -0.43, 0));
  body.add(legL, legR);

  body.add(boxMesh(cloth, 0.56, 0.66, 0.32, 0, 1.19, 0));
  body.add(boxMesh(M.crimson, 0.58, 0.1, 0.34, 0, 1.06, 0));

  const armL = new THREE.Group();
  armL.position.set(-0.37, 1.48, 0);
  armL.add(boxMesh(cloth, 0.16, 0.6, 0.18, 0, -0.3, 0));
  armL.add(boxMesh(M.skin, 0.14, 0.12, 0.14, 0, -0.64, 0));
  const armR = new THREE.Group();
  armR.position.set(0.37, 1.48, 0);
  armR.add(boxMesh(cloth, 0.16, 0.6, 0.18, 0, -0.3, 0));
  armR.add(boxMesh(M.skin, 0.14, 0.12, 0.14, 0, -0.64, 0));
  body.add(armL, armR);

  body.add(boxMesh(M.skin, 0.36, 0.36, 0.36, 0, 1.72, 0));
  if (opts.hood) {
    body.add(boxMesh(cloth, 0.46, 0.44, 0.42, 0, 1.76, -0.04));
    body.add(boxMesh(M.onyx, 0.3, 0.22, 0.06, 0, 1.7, 0.2));
  } else {
    body.add(boxMesh(M.onyx, 0.38, 0.12, 0.38, 0, 1.94, 0));
    body.add(boxMesh(M.onyx, 0.14, 0.14, 0.14, 0, 2.04, -0.08));
  }
  if (opts.hat) {
    const hat = new THREE.Mesh(UNIT_CONE8, M.charcoal);
    hat.scale.set(0.62, 0.28, 0.62);
    hat.position.set(0, 2.1, 0);
    body.add(hat);
    body.add(boxMesh(M.neon, 0.1, 0.04, 0.1, 0, 2.26, 0));
  }
  if (opts.katana) {
    const k = new THREE.Group();
    k.position.set(0.1, 1.3, -0.22);
    k.rotation.z = -0.5;
    k.add(boxMesh(M.steel, 0.05, 1.05, 0.03, 0, 0.3, 0));
    k.add(boxMesh(M.onyx, 0.08, 0.34, 0.05, 0, -0.4, 0));
    k.add(boxMesh(M.neon, 0.14, 0.03, 0.12, 0, -0.22, 0));
    body.add(k);
    body.add(boxMesh(M.crimson, 0.12, 0.42, 0.04, -0.2, 1.3, -0.2));
  }
  return { root, legL, legR, armL, armR, body };
}

export interface Drone {
  root: THREE.Group;
  eye: THREE.Mesh;
  light: THREE.PointLight;
}

export function buildDrone(M: Materials): Drone {
  const root = new THREE.Group();
  root.add(boxMesh(M.charcoal, 0.42, 0.16, 0.42, 0, 0, 0));
  const top = new THREE.Mesh(UNIT_CYL, M.onyx);
  top.scale.set(0.2, 0.08, 0.2);
  top.position.y = 0.12;
  root.add(top);
  for (const [sx, sz] of [
    [1, 1],
    [-1, 1],
    [1, -1],
    [-1, -1],
  ]) {
    root.add(boxMesh(M.onyx, 0.18, 0.03, 0.18, sx * 0.26, 0.08, sz * 0.26));
  }
  const eyeMat = basic(PALETTE.red);
  const eye = new THREE.Mesh(UNIT_BOX, eyeMat);
  eye.scale.set(0.14, 0.08, 0.06);
  eye.position.set(0, -0.02, 0.22);
  root.add(eye);
  const light = new THREE.PointLight(PALETTE.red, 4, 6, 2);
  light.position.set(0, -0.2, 0.2);
  root.add(light);
  return { root, eye, light };
}

export interface Cat {
  root: THREE.Group;
  tail: THREE.Mesh;
  legs: THREE.Mesh[];
}

export function buildCat(M: Materials): Cat {
  const root = new THREE.Group();
  root.add(boxMesh(M.onyx, 0.22, 0.2, 0.5, 0, 0.3, 0));
  root.add(boxMesh(M.onyx, 0.2, 0.18, 0.18, 0, 0.42, 0.3));
  root.add(boxMesh(M.onyx, 0.05, 0.08, 0.04, -0.06, 0.54, 0.3));
  root.add(boxMesh(M.onyx, 0.05, 0.08, 0.04, 0.06, 0.54, 0.3));
  root.add(boxMesh(M.steel, 0.03, 0.03, 0.02, -0.05, 0.44, 0.4));
  root.add(boxMesh(M.steel, 0.03, 0.03, 0.02, 0.05, 0.44, 0.4));
  const tail = boxMesh(M.onyx, 0.04, 0.34, 0.04, 0, 0.5, -0.27);
  tail.rotation.x = 0.5;
  root.add(tail);
  const legs: THREE.Mesh[] = [];
  for (const [x, z] of [
    [-0.07, 0.17],
    [0.07, 0.17],
    [-0.07, -0.17],
    [0.07, -0.17],
  ]) {
    const l = boxMesh(M.onyx, 0.06, 0.22, 0.06, x, 0.11, z);
    legs.push(l);
    root.add(l);
  }
  return { root, tail, legs };
}

// ---------------------------------------------------------------------------
//  World construction
// ---------------------------------------------------------------------------

interface Ctx {
  M: Materials;
  B: Batcher;
  props: THREE.Group;
  ground: THREE.Group;
  lights: THREE.Group;
  grid: WalkGrid;
  progress: Progress;
  out: WorldBuild;
  disposables: { dispose(): void }[];
  bannerTex: THREE.Texture;
  bannerTex2: THREE.Texture;
  /** Unrolled scroll sheet material. */
  paperMat: THREE.Material;
}

function addLight(c: Ctx, color: number, intensity: number, distance: number, x: number, y: number, z: number): THREE.PointLight {
  const l = new THREE.PointLight(color, intensity, distance, 2);
  l.position.set(x, y, z);
  c.lights.add(l);
  c.out.pointLights.push(l);
  return l;
}

function addInteractable(
  c: Ctx,
  id: string,
  label: string,
  action: InteractKind,
  center: Pt,
  size: [number, number, number],
  approach: Pt,
  tapBox?: THREE.Box3,
): Interactable {
  const box = new THREE.Box3(
    new THREE.Vector3(center.x - size[0] / 2, 0, center.z - size[2] / 2),
    new THREE.Vector3(center.x + size[0] / 2, size[1], center.z + size[2] / 2),
  );
  const it: Interactable = { id, label, action, box, approach, tapBox };
  c.out.interactables.push(it);
  return it;
}

function groundPlane(c: Ctx, rect: Rect, tex: THREE.Texture, y = 0, opacity = 0.74, tileSize = 2): THREE.Mesh {
  const w = rect.x1 - rect.x0;
  const d = rect.z1 - rect.z0;
  const t = tex.clone();
  t.repeat.set(w / tileSize, d / tileSize);
  t.needsUpdate = true;
  const mat = new THREE.MeshLambertMaterial({ map: t, transparent: opacity < 1, opacity, color: 0xffffff });
  const mesh = new THREE.Mesh(UNIT_PLANE, mat);
  mesh.rotation.x = -Math.PI / 2;
  mesh.scale.set(w, d, 1);
  mesh.position.set((rect.x0 + rect.x1) / 2, y, (rect.z0 + rect.z1) / 2);
  mesh.renderOrder = 1;
  c.ground.add(mesh);
  c.disposables.push(mat, t);
  return mesh;
}

function neonSign(c: Ctx, text: string, x: number, y: number, z: number, ry: number, scale = 1, amount = 1): void {
  const tex = signTexture(text);
  const chars = Array.from(text).length;
  const w = 0.9 * scale;
  const h = ((chars * 34 + 10) / 32) * w;
  const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, color: 0xffffff, side: THREE.DoubleSide });
  const g = new THREE.Group();
  g.position.set(x, y, z);
  g.rotation.y = ry;
  const plate = new THREE.Mesh(UNIT_BOX, c.M.onyx);
  plate.scale.set(w + 0.3, h + 0.2, 0.12);
  plate.position.z = -0.08;
  g.add(plate);
  const glow = new THREE.Mesh(UNIT_PLANE, c.M.glow);
  glow.scale.set(w + 0.8, h + 0.6, 1);
  glow.position.z = 0.01;
  glow.renderOrder = 2;
  g.add(glow);
  const face = new THREE.Mesh(UNIT_PLANE, mat);
  face.scale.set(w, h, 1);
  face.position.z = 0.03;
  face.renderOrder = 3;
  g.add(face);
  c.props.add(g);
  c.out.neons.push({ material: mat, base: new THREE.Color(0xffffff), seed: Math.random() * 100, amount });
  c.disposables.push(mat, tex);
}

function banner(c: Ctx, x: number, yTop: number, z: number, ry: number, h = 2.2, alt = false): void {
  const w = h / 3;
  const tex = alt ? c.bannerTex2 : c.bannerTex;
  const mat = new THREE.MeshBasicMaterial({ map: tex, side: THREE.DoubleSide });
  const m = new THREE.Mesh(UNIT_PLANE, mat);
  m.scale.set(w, h, 1);
  m.position.set(x, yTop - h / 2, z);
  m.rotation.y = ry;
  c.props.add(m);
  c.disposables.push(mat);
}

function paperLantern(c: Ctx, x: number, z: number, withLight = false): void {
  const { B, M } = c;
  B.box(M.onyx, 0.14, 2.9, 0.14, x, 0, z);
  B.box(M.onyx, 0.7, 0.08, 0.08, x + 0.3, 2.84, z);
  B.cyl(M.lantern, 0.26, 0.5, x + 0.6, 2.2, z, 8);
  B.cyl(M.lanternRed, 0.27, 0.06, x + 0.6, 2.2, z, 8);
  B.cyl(M.lanternRed, 0.27, 0.06, x + 0.6, 2.64, z, 8);
  B.cyl(M.onyx, 0.12, 0.08, x + 0.6, 2.7, z, 6);
  B.cyl(M.onyx, 0.1, 0.1, x + 0.6, 2.1, z, 6);
  if (withLight) {
    const l = addLight(c, PALETTE.bone, 6, 7, x + 0.6, 2.3, z);
    c.out.lanternLights.push({ light: l, base: 6 });
  }
  c.grid.blockBox(x, z, 0.5, 0.5);
}

function stoneLantern(c: Ctx, x: number, z: number): void {
  const { B, M } = c;
  B.box(M.stone, 0.7, 0.3, 0.7, x, 0, z);
  B.box(M.stone2, 0.32, 0.9, 0.32, x, 0.3, z);
  B.box(M.stone, 0.6, 0.12, 0.6, x, 1.2, z);
  // Firebox: four corner posts so the light inside shows on every side.
  for (const [dx, dz] of [
    [-0.2, -0.2],
    [0.2, -0.2],
    [-0.2, 0.2],
    [0.2, 0.2],
  ]) {
    B.box(M.stone2, 0.1, 0.45, 0.1, x + dx, 1.32, z + dz);
  }
  B.box(M.lanternRed, 0.34, 0.32, 0.34, x, 1.38, z);
  B.cone(M.stone, 0.55, 0.32, x, 1.77, z, 4, Math.PI / 4);
  B.box(M.stone2, 0.14, 0.14, 0.14, x, 2.08, z);
  c.grid.blockBox(x, z, 0.8, 0.8);
}

function buildGrounds(c: Ctx): void {
  const tex: Record<GroundKind, THREE.CanvasTexture> = {
    paving: pavingTexture(),
    tatami: tatamiTexture(),
    gravel: gravelTexture(),
    grid: gridTexture(),
    scorched: scorchedTexture(),
    cracked: crackedTexture(),
  };
  for (const t of Object.values(tex)) c.disposables.push(t);

  // Base plane under everything so gaps between zones read as dark wet earth.
  // Laid in strips around the two places where the cave opens it: the steps and the chamber.
  const west = WORLD.minX - 40;
  const north = WORLD.minZ - 40;
  const east = WORLD.maxX + 40;
  const south = WORLD.maxZ + 40;
  const strips: Rect[] = [
    { x0: west, z0: north, x1: east, z1: 14 },
    { x0: west, z0: 32, x1: east, z1: south },
    { x0: west, z0: 14, x1: CAVE.x0, z1: 32 },
    { x0: CAVE.x0, z0: 14, x1: 31.5, z1: CAVE.z0 },
    { x0: CAVE.x0, z0: CAVE.z1, x1: 31.5, z1: 32 },
    { x0: 45, z0: 14, x1: east, z1: 32 },
  ];
  for (const s of strips) groundPlane(c, s, tex.cracked, -0.03, 0.9, 3).renderOrder = 0;

  for (const z of ZONES) {
    if (z.id === "arena" || z.id === "cave") continue; // built with the canal below, and in buildCave
    groundPlane(c, z.rect, tex[z.ground]);
  }
  groundPlane(c, ZONE_BY_ID.arena.rect, tex.paving);
  for (const r of ROADS) groundPlane(c, r, tex.paving);

  // Dojo threshold stone
  groundPlane(c, { x0: -2, z0: 12, x1: 2, z1: 14 }, tex.gravel, 0.005, 0.9, 1);

  // Canal: bed, walls, water.
  const bedMat = lambert(PALETTE.onyx);
  const bed = new THREE.Mesh(UNIT_BOX, bedMat);
  bed.scale.set(CANAL.x1 - CANAL.x0, 0.2, CANAL.z1 - CANAL.z0);
  bed.position.set(0, -0.9, (CANAL.z0 + CANAL.z1) / 2);
  c.ground.add(bed);
  const wallMat = lambert(PALETTE.stone);
  for (const zz of [CANAL.z0, CANAL.z1]) {
    const w = new THREE.Mesh(UNIT_BOX, wallMat);
    w.scale.set(CANAL.x1 - CANAL.x0 + 0.4, 0.9, 0.4);
    w.position.set(0, -0.45, zz);
    c.ground.add(w);
  }
  const water = new THREE.Mesh(
    UNIT_PLANE,
    new THREE.MeshBasicMaterial({ color: 0x0a0a0c, transparent: true, opacity: 0.55, depthWrite: false }),
  );
  water.rotation.x = -Math.PI / 2;
  water.scale.set(CANAL.x1 - CANAL.x0, CANAL.z1 - CANAL.z0, 1);
  water.position.set(0, -0.3, (CANAL.z0 + CANAL.z1) / 2);
  water.renderOrder = 2;
  c.ground.add(water);
  const rippleTex = rippleTexture();
  rippleTex.repeat.set(8, 1);
  const ripple = new THREE.Mesh(
    UNIT_PLANE,
    new THREE.MeshBasicMaterial({ map: rippleTex, transparent: true, opacity: 0.16, depthWrite: false, blending: THREE.AdditiveBlending }),
  );
  ripple.rotation.x = -Math.PI / 2;
  ripple.scale.copy(water.scale);
  ripple.position.copy(water.position);
  ripple.position.y += 0.01;
  ripple.renderOrder = 3;
  c.ground.add(ripple);
  c.out.water = { mesh: ripple, texture: rippleTex };
  c.disposables.push(bedMat, wallMat, water.material as THREE.Material, ripple.material as THREE.Material, rippleTex);

  // Bridge deck + beams
  const B = c.B;
  const M = c.M;
  B.box(M.charcoal, BRIDGE.x1 - BRIDGE.x0 + 0.4, 0.1, BRIDGE.z1 - BRIDGE.z0, 0, 0.0, (BRIDGE.z0 + BRIDGE.z1) / 2);
  for (const x of [-3.1, 3.1]) {
    for (let zz = BRIDGE.z0 + 0.2; zz <= BRIDGE.z1 - 0.1; zz += 1.2) B.box(M.onyx, 0.14, 1.0, 0.14, x, 0.1, zz);
    B.box(M.steel, 0.08, 0.06, BRIDGE.z1 - BRIDGE.z0, x, 1.02, (BRIDGE.z0 + BRIDGE.z1) / 2);
    B.box(M.onyx, 0.08, 0.06, BRIDGE.z1 - BRIDGE.z0, x, 0.55, (BRIDGE.z0 + BRIDGE.z1) / 2);
  }
  const beamMat = lambert(PALETTE.onyx);
  for (const x of [-2.4, 0, 2.4]) {
    const beam = new THREE.Mesh(UNIT_BOX, beamMat);
    beam.scale.set(0.3, 0.3, BRIDGE.z1 - BRIDGE.z0);
    beam.position.set(x, -0.2, (BRIDGE.z0 + BRIDGE.z1) / 2);
    c.ground.add(beam);
  }
  c.disposables.push(beamMat);
}

function buildBuilding(c: Ctx, b: Building, index: number): void {
  const { M } = c;
  const w = b.rect.x1 - b.rect.x0;
  const d = b.rect.z1 - b.rect.z0;
  const cx = (b.rect.x0 + b.rect.x1) / 2;
  const cz = (b.rect.z0 + b.rect.z1) / 2;
  const faceW = b.face === "n" || b.face === "s" ? w : d;
  const tex = facadeTexture(100 + index);
  tex.repeat.set(faceW / 4, b.height / 8);
  const facade = new THREE.MeshLambertMaterial({ map: tex });
  const mats: THREE.Material[] = [M.charcoal, M.charcoal, M.onyx, M.onyx, M.charcoal, M.charcoal];
  const faceIndex = { e: 0, w: 1, s: 4, n: 5 }[b.face];
  mats[faceIndex] = facade;
  const geo = new THREE.BoxGeometry(w, b.height, d);
  const mesh = new THREE.Mesh(geo, mats);
  mesh.position.set(cx, b.height / 2, cz);
  c.props.add(mesh);
  c.disposables.push(geo, facade, tex);

  // parapet + roof clutter
  c.B.box(M.onyx, w + 0.3, 0.35, d + 0.3, cx, b.height, cz);
  c.B.box(M.charcoal, 1.2, 1.1, 1.2, cx - w / 4, b.height + 0.3, cz + d / 4);
  c.B.cyl(M.onyx, 0.25, 1.6, cx + w / 4, b.height + 0.3, cz - d / 4, 6);

  c.grid.block(b.rect);

  if (b.sign) {
    const off = 0.2;
    let sx = cx;
    let sz = cz;
    let ry = 0;
    if (b.face === "e") {
      sx = b.rect.x1 + off;
      sz = cz + d * 0.22;
      ry = Math.PI / 2;
    } else if (b.face === "w") {
      sx = b.rect.x0 - off;
      sz = cz - d * 0.22;
      ry = -Math.PI / 2;
    } else if (b.face === "n") {
      sz = b.rect.z0 - off;
      sx = cx + w * 0.25;
      ry = Math.PI;
    } else {
      sz = b.rect.z1 + off;
      sx = cx - w * 0.25;
      ry = 0;
    }
    const chars = Array.from(b.sign).length;
    const scale = 1.3;
    const h = ((chars * 34 + 10) / 32) * 0.9 * scale;
    neonSign(c, b.sign, sx, Math.min(b.height - 1.5, 2.8 + h / 2 + 1.2), sz, ry, scale, index % 3 === 0 ? 1 : 0.5);
  }
}

function buildCrossroads(c: Ctx): void {
  const { B, M } = c;
  const s = LANDMARKS.sakura;

  // Sakura: trunk, branches, red canopy
  B.cyl(M.onyx, 0.42, 3.2, s.x, 0, s.z, 8);
  B.add(UNIT_BOX, M.onyx, tr(s.x + 0.6, 3.3, s.z, 0, 0.25, 1.8, 0.25, 0, -0.7));
  B.add(UNIT_BOX, M.onyx, tr(s.x - 0.6, 3.4, s.z + 0.3, 0.4, 0.22, 1.6, 0.22, 0.3, 0.8));
  B.add(UNIT_BOX, M.onyx, tr(s.x, 3.6, s.z - 0.7, 0, 0.2, 1.4, 0.2, 0.9, 0));
  const canopy: [number, number, number, number][] = [
    [0, 4.9, 0, 2.3],
    [1.6, 4.4, 0.5, 1.6],
    [-1.5, 4.6, 0.6, 1.5],
    [0.3, 4.5, -1.6, 1.5],
    [-0.4, 5.9, 0.4, 1.4],
    [1.0, 5.4, -0.9, 1.1],
  ];
  canopy.forEach(([dx, dy, dz, r], i) => B.ico(i % 3 === 1 ? M.redPaint : M.crimson, r, s.x + dx, dy, s.z + dz, i * 0.7, 0.75));
  B.box(M.stone2, 2.6, 0.35, 2.6, s.x, 0, s.z);
  c.grid.blockBox(s.x, s.z, 2.6, 2.6);
  const sakuraLight = addLight(c, PALETTE.red, 18, 12, s.x, 3.4, s.z);
  sakuraLight.name = "sakura";
  c.out.sakura.set(s.x, 4.6, s.z);

  // Vending machine + informant
  const v = LANDMARKS.vending;
  B.box(M.charcoal, 1.2, 2.0, 0.9, v.x, 0, v.z);
  B.box(M.onyx, 1.3, 0.1, 1.0, v.x, 2.0, v.z);
  const vendMat = basic(PALETTE.red);
  const vend = new THREE.Mesh(UNIT_PLANE, vendMat);
  vend.scale.set(0.9, 1.3, 1);
  vend.position.set(v.x, 1.2, v.z + 0.46);
  c.props.add(vend);
  const vendGlow = new THREE.Mesh(UNIT_PLANE, M.glowSoft);
  vendGlow.scale.set(1.6, 1.9, 1);
  vendGlow.position.set(v.x, 1.2, v.z + 0.5);
  vendGlow.renderOrder = 2;
  c.props.add(vendGlow);
  c.out.neons.push({ material: vendMat, base: new THREE.Color(PALETTE.red), seed: 7, amount: 0.6 });
  c.disposables.push(vendMat);
  B.box(M.onyx, 0.7, 0.3, 0.1, v.x, 0.3, v.z + 0.46);
  c.grid.blockBox(v.x, v.z, 1.3, 1.0);
  addLight(c, PALETTE.red, 8, 7, v.x, 1.4, v.z + 1.2);

  const inf = LANDMARKS.informant;
  const npc = buildHumanoid(M, { hood: true });
  npc.root.position.set(inf.x, 0, inf.z);
  npc.root.rotation.y = -0.26; // faces the approach point south of him
  npc.armL.rotation.x = 0.2;
  npc.armR.rotation.x = -0.15;
  c.props.add(npc.root);
  c.grid.blockBox(inf.x, inf.z, 0.8, 0.8);
  addInteractable(c, "informant", "Talk to informant", { kind: "informant" }, inf, [1.2, 2.2, 1.2], { x: inf.x - 0.6, z: inf.z + 2.3 }).focus = new THREE.Vector3(inf.x, 1.55, inf.z);

  // Manhole covers / drains and a bench or two
  B.cyl(M.stone2, 0.5, 0.05, 4, 0, 5, 8);
  B.cyl(M.stone2, 0.5, 0.05, -7, 0, 7, 8);
  B.box(M.charcoal, 1.8, 0.1, 0.5, -9.5, 0.45, 0);
  B.box(M.onyx, 0.15, 0.45, 0.4, -10.2, 0, 0);
  B.box(M.onyx, 0.15, 0.45, 0.4, -8.8, 0, 0);
  c.grid.blockBox(-9.5, 0, 1.8, 0.6);

  // Cables between buildings
  const cable = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): void => {
    const segs = 3;
    for (let i = 0; i < segs; i++) {
      const t0 = i / segs;
      const t1 = (i + 1) / segs;
      const sag = (t: number): number => -0.7 * Math.sin(Math.PI * t);
      const ax = x0 + (x1 - x0) * t0;
      const az = z0 + (z1 - z0) * t0;
      const ay = y0 + (y1 - y0) * t0 + sag(t0);
      const bx = x0 + (x1 - x0) * t1;
      const bz = z0 + (z1 - z0) * t1;
      const by = y0 + (y1 - y0) * t1 + sag(t1);
      const len = Math.hypot(bx - ax, by - ay, bz - az);
      const mx = (ax + bx) / 2;
      const my = (ay + by) / 2;
      const mz = (az + bz) / 2;
      const yaw = Math.atan2(bx - ax, bz - az);
      const pitch = -Math.asin((by - ay) / len);
      B.add(UNIT_BOX, M.onyx, tr(mx, my, mz, yaw, 0.06, 0.06, len, pitch, 0));
    }
  };
  cable(-13, 5.2, -8, 13, 5.6, -8);
  cable(-13, 4.8, 6, 13, 5.1, 7);
  cable(-13, 5.4, -5, -13, 4.9, 6);

  // Festival lanterns strung along the cables (merged with everything else, glow included).
  const garland = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, n: number): void => {
    cable(x0, y0, z0, x1, y1, z1);
    for (let i = 1; i <= n; i++) {
      const t = i / (n + 1);
      // Hang from the cable's three straight pieces, not the ideal curve.
      const k = Math.min(2, Math.floor(t * 3));
      const sag = (u: number): number => -0.7 * Math.sin(Math.PI * u);
      const drop = sag(k / 3) + (sag((k + 1) / 3) - sag(k / 3)) * (t * 3 - k);
      const x = x0 + (x1 - x0) * t;
      const y = y0 + (y1 - y0) * t + drop;
      const z = z0 + (z1 - z0) * t;
      const red = i % 3 === 0;
      const r = red ? 0.24 : 0.19;
      B.box(M.onyx, 0.03, 0.16, 0.03, x, y - 0.16, z);
      B.cyl(M.onyx, r * 0.6, 0.05, x, y - 0.2, z, 6);
      B.cyl(red ? M.lanternRed : M.lanternWarm, r, 0.38, x, y - 0.58, z, 8);
      B.cyl(M.onyx, r * 0.6, 0.05, x, y - 0.63, z, 6);
      B.ico(M.glowSoft, 0.5, x, y - 0.4, z);
    }
  };
  garland(-13, 5.5, -7.2, 13, 5.2, 6.2, 11);
  garland(-13, 5.0, 5.6, 13, 5.7, -7.2, 11);
}

/**
 * Koi pond at the centre of the crossroads: a ring of coping stones around a
 * pebble bed, dark water with drifting ripples, two red lamps under the
 * surface, lily pads and a few rocks. The koi themselves swim in fx.ts.
 */
function buildPond(c: Ctx): void {
  const { B, M } = c;
  const outer = pondOutline(0);
  const inner = pondOutline(POND.rim);
  const n = outer.length;
  const h = POND.rimHeight;

  // Coping: one stone per outline segment, laid along the midline of the rim.
  for (let i = 0; i < n; i++) {
    const k = (i + 1) % n;
    const m0 = { x: (outer[i].x + inner[i].x) / 2, z: (outer[i].z + inner[i].z) / 2 };
    const m1 = { x: (outer[k].x + inner[k].x) / 2, z: (outer[k].z + inner[k].z) / 2 };
    const len = Math.hypot(m1.x - m0.x, m1.z - m0.z) + 0.14;
    const yaw = Math.atan2(m1.x - m0.x, m1.z - m0.z);
    const mx = (m0.x + m1.x) / 2;
    const mz = (m0.z + m1.z) / 2;
    B.add(UNIT_BOX, M.stone, tr(mx, (h - 0.07) / 2, mz, yaw, POND.rim, h - 0.07, len));
    B.add(UNIT_BOX, i % 3 === 0 ? M.stone2 : M.rimStone, tr(mx, h - 0.035, mz, yaw, POND.rim + 0.08, 0.07, len - 0.04));
  }
  c.grid.blockPolygon(outer);

  // Bed, water and ripples share the inner outline: a triangle fan from the
  // centre (the outline is star-shaped about it), facing up, UVs in metres.
  const flat = new THREE.BufferGeometry();
  const pos: number[] = [];
  const uv: number[] = [];
  for (let i = 0; i < n; i++) {
    const a = inner[i];
    const b = inner[(i + 1) % n];
    for (const p of [{ x: POND.x, z: POND.z }, b, a]) {
      pos.push(p.x, 0, p.z);
      uv.push(p.x, -p.z);
    }
  }
  flat.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  flat.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  flat.computeVertexNormals();
  c.disposables.push(flat);

  const bedTex = pebbleTexture();
  bedTex.repeat.set(0.5, 0.5);
  const bedMat = new THREE.MeshLambertMaterial({ map: bedTex });
  const bed = new THREE.Mesh(flat, bedMat);
  bed.position.y = POND.bedY;
  c.ground.add(bed);

  const glowTex = ringGlowTexture();
  const glowMat = new THREE.MeshBasicMaterial({ map: glowTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
  for (const [x, z, s] of [
    [-1.5, 0.7, 2.6],
    [1.6, -0.6, 2.2],
  ] as const) {
    const g = new THREE.Mesh(UNIT_PLANE, glowMat);
    g.rotation.x = -Math.PI / 2;
    g.scale.set(s, s, 1);
    g.position.set(POND.x + x, POND.bedY + 0.02, POND.z + z);
    g.renderOrder = 2;
    c.ground.add(g);
    B.box(M.neon, 0.14, 0.06, 0.14, POND.x + x, POND.bedY, POND.z + z);
  }

  const waterMat = new THREE.MeshBasicMaterial({ color: 0x08080b, transparent: true, opacity: 0.3, depthWrite: false });
  const water = new THREE.Mesh(flat, waterMat);
  water.position.y = POND.waterY;
  water.renderOrder = 3;
  c.ground.add(water);

  const rippleTex = rippleTexture();
  rippleTex.repeat.set(0.3, 0.45);
  const rippleMat = new THREE.MeshBasicMaterial({ map: rippleTex, transparent: true, opacity: 0.2, depthWrite: false, blending: THREE.AdditiveBlending });
  const ripple = new THREE.Mesh(flat, rippleMat);
  ripple.position.y = POND.waterY + 0.005;
  ripple.renderOrder = 4;
  c.ground.add(ripple);
  c.out.pondRipple = rippleTex;
  c.disposables.push(bedTex, bedMat, glowTex, glowMat, waterMat, rippleTex, rippleMat);

  // Lily pads (slate, notched by a missing wedge) and two lotus buds.
  const padY = POND.waterY + 0.01;
  const pads: [number, number, number][] = [
    [-2.3, -0.9, 0.34],
    [-1.9, -1.45, 0.24],
    [2.25, 1.0, 0.36],
    [1.7, 1.55, 0.22],
    [0.5, -1.85, 0.28],
    [-0.9, 1.75, 0.3],
  ];
  pads.forEach(([x, z, r], i) => {
    B.add(UNIT_CYL, M.stone2, tr(POND.x + x, padY, POND.z + z, i * 1.3, r, 0.02, r));
    B.add(UNIT_BOX, M.onyx, tr(POND.x + x + Math.sin(i * 1.3) * r * 0.6, padY + 0.004, POND.z + z + Math.cos(i * 1.3) * r * 0.6, i * 1.3, 0.05, 0.02, r * 0.8));
  });
  for (const [x, z] of [
    [-2.3, -0.9],
    [2.25, 1.0],
  ]) {
    B.cone(M.bone, 0.09, 0.16, POND.x + x + 0.05, padY + 0.01, POND.z + z - 0.04, 4, 0.4);
    B.box(M.lanternRed, 0.05, 0.05, 0.05, POND.x + x + 0.05, padY + 0.12, POND.z + z - 0.04);
  }

  // Rocks on the coping and one standing in the shallows (the koi swim round it).
  B.ico(M.stone2, 0.55, POND.x - 3.55, 0.32, POND.z + 0.9, 0.5, 0.75);
  B.ico(M.stone, 0.42, POND.x + 1.2, 0.3, POND.z - 3.0, 1.4, 0.8);
  c.grid.blockBox(POND.x - 3.55, POND.z + 0.9, 1.1, 1.1);
  c.grid.blockBox(POND.x + 1.2, POND.z - 3.0, 0.9, 0.9);
  const sr = POND_SHALLOWS_ROCK;
  B.ico(M.rimStone, sr.r, sr.x, POND.waterY, sr.z, 2.2, 0.9);
}

function buildDojo(c: Ctx): void {
  const { B, M } = c;
  const H = 2.2;
  // Walls sit in the centre of the ring cells so collision matches.
  B.box(M.lacquer, 5, H, 0.3, -4.5, 0, 14.5);
  B.box(M.lacquer, 5, H, 0.3, 4.5, 0, 14.5);
  B.box(M.lacquer, 14, H, 0.3, 0, 0, 23.5);
  B.box(M.lacquer, 0.3, H, 10, -6.5, 0, 19);
  B.box(M.lacquer, 0.3, H, 10, 6.5, 0, 19);
  // Top rail, crimson
  B.box(M.crimson, 14.2, 0.12, 0.22, 0, H, 14.5);
  B.box(M.crimson, 14.2, 0.12, 0.22, 0, H, 23.5);
  B.box(M.crimson, 0.22, 0.12, 10.2, -6.5, 0 + H, 19);
  B.box(M.crimson, 0.22, 0.12, 10.2, 6.5, 0 + H, 19);
  // Pillars
  for (const [x, z] of [
    [-6.5, 14.5],
    [6.5, 14.5],
    [-6.5, 23.5],
    [6.5, 23.5],
    [-2.3, 14.5],
    [2.3, 14.5],
  ]) {
    B.box(M.onyx, 0.4, 3.2, 0.4, x, 0, z);
    B.box(M.neon, 0.12, 0.05, 0.12, x, 3.2, z);
  }
  // Door lintel + noren
  B.box(M.onyx, 5, 0.3, 0.5, 0, 2.9, 14.5);
  banner(c, -1.2, 2.9, 14.6, 0, 1.0);
  banner(c, 1.2, 2.9, 14.6, 0, 1.0, true);
  // Wall banners
  banner(c, -4.5, 2.1, 14.75, 0, 1.8);
  banner(c, 4.5, 2.1, 14.75, 0, 1.8, true);
  banner(c, -6.3, 2.1, 17, Math.PI / 2, 1.8, true);
  banner(c, -6.3, 2.1, 21, Math.PI / 2, 1.8);

  c.grid.block({ x0: -7, z0: 14, x1: -2, z1: 15 });
  c.grid.block({ x0: 2, z0: 14, x1: 7, z1: 15 });
  c.grid.block({ x0: -7, z0: 23, x1: 7, z1: 24 });
  c.grid.block({ x0: -7, z0: 14, x1: -6, z1: 24 });
  c.grid.block({ x0: 6, z0: 14, x1: 7, z1: 24 });

  // Altar on the east wall: low table, katana stand, candle, hanging scroll.
  const a = LANDMARKS.dojoAltar;
  B.box(M.lacquer, 0.7, 0.55, 1.4, a.x, 0, a.z);
  B.box(M.onyx, 0.12, 0.3, 0.12, a.x, 0.55, a.z - 0.45);
  B.box(M.onyx, 0.12, 0.3, 0.12, a.x, 0.55, a.z + 0.45);
  B.add(UNIT_BOX, M.steel, tr(a.x, 0.9, a.z, 0, 0.04, 0.05, 1.1, 0, 0));
  B.box(M.onyx, 0.05, 0.06, 0.3, a.x, 0.86, a.z + 0.55);
  B.cyl(M.bone, 0.05, 0.2, a.x - 0.2, 0.55, a.z - 0.5, 6);
  B.box(M.neon, 0.06, 0.06, 0.06, a.x - 0.2, 0.75, a.z - 0.5);
  const scrollTex = scrollTexture();
  const scrollMat = new THREE.MeshBasicMaterial({ map: scrollTex });
  const scroll = new THREE.Mesh(UNIT_PLANE, scrollMat);
  scroll.scale.set(0.55, 1.5, 1);
  scroll.position.set(6.32, 1.4, a.z);
  scroll.rotation.y = -Math.PI / 2;
  c.props.add(scroll);
  c.disposables.push(scrollTex, scrollMat);
  c.grid.blockBox(a.x, a.z, 0.9, 1.6);
  buildHoloCard(c, a);
  addInteractable(c, "operator", "Read operator card", { kind: "operator" }, a, [1.4, 2.4, 2.2], { x: a.x - 1.4, z: a.z }).focus = HOLO_CARD.clone();
  addLight(c, PALETTE.bone, 7, 9, 0, 2.6, 19);

  // A rolled futon and a low table, in the north-west corner.
  B.box(M.charcoal, 1.4, 0.25, 0.8, -4.6, 0, 16.6);
  B.box(M.stone2, 0.5, 0.5, 0.5, -4.9, 0.25, 16.7);
  c.grid.blockBox(-4.6, 16.6, 1.6, 1.0);

  buildCutStand(c);
  buildPathWall(c);
}

/** Centre of the holographic ID card floating over the dojo altar. */
const HOLO_CARD = new THREE.Vector3(5.5, 1.95, 19);

/**
 * The operator's ID card as a hologram over the altar: it turns slowly and
 * bobs; reading the operator card turns it to face you and draws it closer.
 */
function buildHoloCard(c: Ctx, a: Pt): void {
  const { B, M } = c;
  // Emitter on the altar: a small plinth with a red lens.
  B.box(M.onyx, 0.26, 0.06, 0.26, a.x - 0.05, 0.55, a.z + 0.25);
  B.box(M.neon, 0.12, 0.03, 0.12, a.x - 0.05, 0.61, a.z + 0.25);

  // The card shows the default ronin until the operator's picture (if any) loads.
  const [cardCanvas, cardCtx] = makeCanvas(ID_CARD_W, ID_CARD_H);
  drawIdCard(cardCtx, hologram(defaultPortraitCanvas()));
  const tex = pixelTexture(cardCanvas);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  const portrait = c.out.holoPortrait;
  const image = c.progress.operator.image ?? "";
  if (image) {
    portrait.state = "loading";
    loadPortrait(
      image,
      (picture) => {
        try {
          drawIdCard(cardCtx, hologram(picture));
          tex.needsUpdate = true;
          portrait.state = "image";
        } catch {
          portrait.state = "default";
        }
      },
      () => {
        portrait.state = "default";
      },
    );
  }
  const cardMat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, side: THREE.DoubleSide, depthWrite: false, opacity: 0.9 });
  const glowMat = glowMaterial(0.12);
  c.disposables.push(tex, cardMat, glowMat);

  const root = new THREE.Group();
  root.position.copy(HOLO_CARD);
  const card = new THREE.Mesh(UNIT_PLANE, cardMat);
  card.scale.set(0.5, 0.666, 1);
  card.renderOrder = 4;
  const glow = new THREE.Mesh(UNIT_PLANE, glowMat);
  glow.scale.set(0.78, 0.95, 1);
  glow.position.z = -0.01;
  glow.renderOrder = 3;
  root.add(glow, card);
  c.out.dynamic.add(root);

  // A faint beam from the lens up to the card.
  const beamMat = glowMaterial(0.07);
  c.disposables.push(beamMat);
  const beam = new THREE.Mesh(UNIT_PLANE, beamMat);
  beam.scale.set(0.18, HOLO_CARD.y - 0.95, 1);
  beam.position.set(a.x - 0.05, (HOLO_CARD.y + 0.6) / 2 - 0.15, a.z + 0.12);
  beam.rotation.y = -Math.PI / 2;
  beam.renderOrder = 2;
  c.props.add(beam);

  let spin = 0;
  let bob = 0;
  const FACE = -Math.PI / 2; // facing the reader, who stands west of the altar
  c.out.rigs.push({
    id: "holo-card",
    root,
    tick(dt, t) {
      spin = wrapAngle(spin + dt * 0.7);
      bob = Math.sin(t * 1.6) * 0.035;
      cardMat.opacity = 0.84 + 0.08 * Math.sin(t * 11) * Math.sin(t * 3.7);
    },
    apply(open, hover) {
      root.rotation.y = spin + wrapAngle(FACE - spin) * open;
      root.position.set(HOLO_CARD.x - 0.25 * open, HOLO_CARD.y + bob * (1 - open), HOLO_CARD.z);
      root.scale.setScalar(1 + 0.18 * open);
      glowMat.opacity = 0.1 + 0.08 * hover + 0.1 * open;
    },
  });
}

/** Tameshigiri stand on the dojo's west side: a rolled tatami on a spike. */
const CUT_STAND = { x: -4.6, z: 18.6 };

function buildCutStand(c: Ctx): void {
  const { B, M } = c;
  const s = CUT_STAND;
  // Base, spike, and the lower half of the roll (stays put).
  B.box(M.lacquer, 0.62, 0.08, 0.62, s.x, 0, s.z);
  B.box(M.crimson, 0.64, 0.02, 0.64, s.x, 0.08, s.z);
  B.box(M.onyx, 0.06, 0.4, 0.06, s.x, 0.1, s.z);
  B.cyl(M.bone, 0.1, 0.5, s.x, 0.45, s.z, 8);
  B.cyl(M.charcoal, 0.105, 0.04, s.x, 0.62, s.z, 8);
  B.cyl(M.stone2, 0.08, 0.005, s.x, 0.95, s.z, 8); // the exposed core where it is cut
  c.grid.blockBox(s.x, s.z, 0.8, 0.8);

  // Upper half: what comes off.
  const top = new THREE.Group();
  const rest = new THREE.Vector3(s.x, 0.95, s.z);
  top.position.copy(rest);
  const tb = new Batcher();
  tb.add(UNIT_CYL, M.bone, tr(0, 0.25, 0, 0, 0.1, 0.5, 0.1));
  tb.add(UNIT_CYL, M.charcoal, tr(0, 0.18, 0, 0, 0.105, 0.04, 0.105));
  tb.add(UNIT_CYL, M.charcoal, tr(0, 0.42, 0, 0, 0.105, 0.04, 0.105));
  tb.add(UNIT_CYL, M.stone2, tr(0, 0.501, 0, 0, 0.07, 0.004, 0.07));
  for (const m of tb.flush(top)) c.disposables.push(m.geometry);
  c.out.dynamic.add(top);

  // Slash streak: a thin red blade of light across the cut, facing the striker (east).
  const slashMat = new THREE.MeshBasicMaterial({ color: PALETTE.red, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
  c.disposables.push(slashMat);
  const slash = new THREE.Mesh(UNIT_PLANE, slashMat);
  slash.scale.set(1.1, 0.05, 1);
  slash.position.set(s.x + 0.14, 0.97, s.z);
  slash.rotation.set(0, Math.PI / 2, 0.42);
  slash.renderOrder = 5;
  c.out.dynamic.add(slash);
  c.out.cutStand = { top, rest, slash, slashMat };

  const it = addInteractable(c, "cut-stand", "Cut the tatami", { kind: "cut" }, s, [1.0, 1.8, 1.0], { x: s.x + 1.6, z: s.z });
  it.focus = new THREE.Vector3(s.x, 1.05, s.z);
}

/** Hanging scrolls for the operator's path, along the dojo's back (south) wall. */
const PATH_SLOTS = 5;

function buildPathWall(c: Ctx): void {
  const { B, M } = c;
  const steps = c.progress.operator.path.slice(0, PATH_SLOTS);
  const n = steps.length;
  const zWall = 23.32;
  const TOP = 2.15;
  const FULL = 1.2;
  const ROLLED = 0.55;
  // A rail above them, lit from under.
  if (n) {
    B.box(M.onyx, Math.max(2, n * 1.6), 0.06, 0.08, 0, TOP + 0.12, zWall - 0.02);
    B.box(M.neon, Math.max(2, n * 1.6) - 0.2, 0.02, 0.02, 0, TOP + 0.09, zWall - 0.07);
  }
  steps.forEach((step, k) => {
    const x = (k - (n - 1) / 2) * 1.6;
    B.box(M.onyx, 0.05, 0.08, 0.05, x, TOP + 0.04, zWall - 0.03); // hook

    const tex = pathScrollTexture(k);
    const paperMat = new THREE.MeshBasicMaterial({ map: tex, color: 0xd9d6d1 });
    const glowMat = glowMaterial(0);
    const knobMat = basic(PALETTE.red);
    c.disposables.push(tex, paperMat, glowMat, knobMat);

    const root = new THREE.Group();
    root.position.set(x, TOP, zWall - 0.06);
    root.rotation.y = Math.PI; // faces into the room (north)
    const glow = new THREE.Mesh(UNIT_PLANE, glowMat);
    glow.position.z = -0.02;
    glow.renderOrder = 2;
    const paper = new THREE.Mesh(UNIT_PLANE, paperMat);
    const makeRoller = (): THREE.Group => {
      const g = new THREE.Group();
      const rb = new Batcher();
      rb.add(UNIT_CYL, M.onyx, tr(0, 0, 0, 0, 0.022, 0.6, 0.022, 0, Math.PI / 2));
      rb.add(UNIT_CYL, knobMat, tr(0.31, 0, 0, 0, 0.03, 0.03, 0.03, 0, Math.PI / 2));
      rb.add(UNIT_CYL, knobMat, tr(-0.31, 0, 0, 0, 0.03, 0.03, 0.03, 0, Math.PI / 2));
      for (const m of rb.flush(g)) c.disposables.push(m.geometry);
      return g;
    };
    const topRoller = makeRoller();
    const bottomRoller = makeRoller();
    root.add(glow, paper, topRoller, bottomRoller);
    c.out.dynamic.add(root);

    c.out.rigs.push({
      id: `path-${k}`,
      root,
      apply(open, hover) {
        // Unroll downward, revealing more of the scroll from the top.
        const len = ROLLED + (FULL - ROLLED) * open;
        paper.scale.set(0.48, len, 1);
        paper.position.y = -0.03 - len / 2;
        tex.repeat.y = len / FULL;
        tex.offset.y = 1 - len / FULL;
        bottomRoller.position.y = -0.05 - len;
        glow.scale.set(0.9, len + 0.5, 1);
        glow.position.y = -0.03 - len / 2;
        glowMat.opacity = 0.05 + 0.12 * hover + 0.16 * open;
        knobMat.color.setHex(PALETTE.red).multiplyScalar(0.6 + 0.6 * hover + 0.3 * open);
        root.rotation.x = 0.06 * open; // bottom swings a little out from the wall
      },
    });

    const it = addInteractable(c, `path-${k}`, `Read path · ${short(step)}`, { kind: "path", index: k }, { x, z: zWall - 0.2 }, [1.0, 2.4, 0.6], { x, z: 21.7 });
    it.focus = new THREE.Vector3(x, 1.6, zWall);
  });
}

function buildArena(c: Ctx): void {
  const { B, M } = c;
  // Torii
  const t = LANDMARKS.torii;
  for (const x of [-t.halfWidth, t.halfWidth]) {
    B.cyl(M.redPaint, 0.26, 5.0, x, 0, t.z, 8);
    B.box(M.onyx, 0.7, 0.2, 0.7, x, 0, t.z);
    c.grid.blockBox(x, t.z, 0.7, 0.7);
  }
  B.box(M.redPaint, t.halfWidth * 2 + 2.4, 0.42, 0.5, 0, 5.0, t.z);
  B.box(M.onyx, t.halfWidth * 2 + 2.8, 0.18, 0.56, 0, 5.42, t.z);
  B.box(M.redPaint, t.halfWidth * 2 + 1.0, 0.3, 0.3, 0, 4.0, t.z);
  B.box(M.onyx, 0.6, 0.8, 0.2, 0, 4.2, t.z);
  B.box(M.neon, 0.04, 0.6, 0.04, 0, 4.3, t.z + 0.11);
  const toriiLight = addLight(c, PALETTE.red, 12, 9, 0, 4.4, t.z + 0.5);

  // Scoreboard
  const s = LANDMARKS.scoreboard;
  for (const x of [-2.7, 2.7]) B.box(M.onyx, 0.3, 3.6, 0.3, x, 0, s.z);
  B.box(M.charcoal, 6.2, 3.2, 0.36, s.x, 3.4, s.z);
  B.box(M.neon, 6.2, 0.08, 0.4, s.x, 6.6, s.z);
  const boardTex = boardTexture();
  const boardMat = new THREE.MeshBasicMaterial({ map: boardTex });
  const board = new THREE.Mesh(UNIT_PLANE, boardMat);
  board.scale.set(5.8, 2.9, 1);
  board.position.set(s.x, 5.0, s.z + 0.19);
  c.props.add(board);
  const boardGlow = new THREE.Mesh(UNIT_PLANE, M.glowSoft);
  boardGlow.scale.set(7.0, 4.0, 1);
  boardGlow.position.set(s.x, 5.0, s.z + 0.22);
  boardGlow.renderOrder = 2;
  c.props.add(boardGlow);
  c.disposables.push(boardTex, boardMat);
  c.grid.block({ x0: -3, z0: s.z - 0.6, x1: 3, z1: s.z + 0.6 });
  addInteractable(c, "scoreboard", "Open scoreboard", { kind: "scoreboard" }, { x: s.x, z: s.z }, [6.4, 7, 1.6], { x: s.x, z: s.z + 3.2 }).focus = new THREE.Vector3(s.x, 4.9, s.z);
  const scoreLight = addLight(c, PALETTE.red, 16, 12, s.x, 4.6, s.z + 1.5);
  const braziers: ArenaFx["braziers"] = [];

  // Braziers: bowl on legs, pulsing fire
  LANDMARKS.braziers.forEach((p, i) => {
    B.cyl(M.steel, 0.55, 0.42, p.x, 0.95, p.z, 8);
    B.cyl(M.onyx, 0.42, 0.1, p.x, 1.3, p.z, 8);
    for (let k = 0; k < 3; k++) {
      const a = (k / 3) * Math.PI * 2;
      B.add(UNIT_BOX, M.onyx, tr(p.x + Math.sin(a) * 0.32, 0.5, p.z + Math.cos(a) * 0.32, a, 0.08, 1.05, 0.08, 0.25, 0));
    }
    const fireMat = basic(PALETTE.red);
    const fire = new THREE.Mesh(UNIT_ICO, fireMat);
    fire.scale.set(0.36, 0.5, 0.36);
    fire.position.set(p.x, 1.55, p.z);
    c.props.add(fire);
    const light = addLight(c, PALETTE.red, 14, 10, p.x, 1.9, p.z);
    const pulse: Pulse = { materials: [fireMat], baseColors: [new THREE.Color(PALETTE.red)], light, baseIntensity: 14, speed: 7 + i, phase: i * 1.7, scaleTarget: fire, boost: 0 };
    c.out.pulses.push(pulse);
    braziers.push({ pulse, at: new THREE.Vector3(p.x, 1.6, p.z) });
    c.disposables.push(fireMat);
    c.grid.blockBox(p.x, p.z, 1.0, 1.0);
    // Stoke it from the arena side.
    const inward = p.x < 0 ? 1 : -1;
    addInteractable(c, `brazier-${i}`, "Stoke the brazier", { kind: "brazier", index: i }, p, [1.2, 2.0, 1.2], { x: p.x + inward * 1.5, z: p.z });
  });

  // Side banners. The west poles fly one banner per GSA category (red with
  // tallies when broken, dark and at half-mast while the wall still stands);
  // the east poles stay decorative.
  const cats = c.progress.gsa.categories;
  [-22.5, -27.5, -32.5].forEach((z, k) => {
    for (const x of [-12.5, 12.5]) {
      B.box(M.onyx, 0.14, 4.2, 0.14, x, 0, z);
      c.grid.blockBox(x, z, 0.5, 0.5);
      if (x < 0 && k < cats.length) categoryBanner(c, k, cats[k].name, cats[k].breaks, x, z);
      else banner(c, x + (x < 0 ? 0.35 : -0.35), 4.0, z, Math.PI / 2, 2.4, x > 0);
    }
  });

  const gong = buildGong(c);
  c.out.arena = { toriiLight, toriiBase: 12, scoreLight, scoreBase: 16, braziers, ...gong };
  B.box(M.charcoal, 30, 3.0, 0.6, 0, 0, -35.3);
  B.box(M.neon, 30, 0.06, 0.1, 0, 2.6, -34.95);
  B.box(M.onyx, 30, 0.3, 0.8, 0, 3.0, -35.3);
  neonSign(c, "闘技", 11.5, 2.2, -34.9, 0, 1.1, 0.4);
  neonSign(c, "門", -11.5, 1.9, -34.9, 0, 1.1, 0.8);

  // Large floating hologram portrait at the torii gate
  buildArenaHolo(c);
}

/** Big holographic portrait floating between the torii pillars. */
function buildArenaHolo(c: Ctx): void {
  const [hCanvas, hCtx] = makeCanvas(128, 128);
  const drawPortrait = (src: HTMLCanvasElement): void => {
    hCtx.clearRect(0, 0, 128, 128);
    hCtx.drawImage(src, 0, 0, 128, 128);
  };
  drawPortrait(hologram(defaultPortraitCanvas()));
  const tex = pixelTexture(hCanvas);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  const image = c.progress.operator.image ?? "";
  if (image) {
    loadPortrait(
      image,
      (pic) => { try { drawPortrait(hologram(pic)); tex.needsUpdate = true; } catch { /* keep default */ } },
      () => {},
    );
  }
  const holoMat = new THREE.MeshBasicMaterial({
    map: tex, transparent: true, side: THREE.DoubleSide,
    depthWrite: false, opacity: 0.7, blending: THREE.AdditiveBlending,
  });
  const holoGlow = glowMaterial(0.1);
  c.disposables.push(tex, holoMat, holoGlow);

  // On the ground in front of the scoreboard, facing south
  const s = LANDMARKS.scoreboard;
  const cx = s.x;
  const cy = 1.4;
  const cz = s.z + 2.5;

  const root = new THREE.Group();
  root.position.set(cx, cy, cz);

  const face = new THREE.Mesh(UNIT_PLANE, holoMat);
  face.scale.set(2.0, 2.6, 1);
  face.renderOrder = 4;
  const glow = new THREE.Mesh(UNIT_PLANE, holoGlow);
  glow.scale.set(2.8, 3.4, 1);
  glow.position.z = 0.02;
  glow.renderOrder = 3;
  root.add(glow, face);
  c.out.dynamic.add(root);

  // Emitter base + beam
  c.B.box(c.M.onyx, 0.6, 0.06, 0.6, cx, 0, cz);
  c.B.box(c.M.neon, 0.22, 0.03, 0.22, cx, 0.06, cz);
  const beamMat = glowMaterial(0.06);
  c.disposables.push(beamMat);
  const beam = new THREE.Mesh(UNIT_PLANE, beamMat);
  beam.scale.set(0.25, cy - 0.1, 1);
  beam.position.set(cx, (cy - 0.1) / 2 + 0.06, cz);
  beam.renderOrder = 2;
  c.props.add(beam);

  addLight(c, PALETTE.red, 8, 6, cx, 1.0, cz + 0.5);

  let bob = 0;
  c.out.rigs.push({
    id: "arena-holo",
    root,
    tick(_dt, time) {
      bob = Math.sin(time * 1.2) * 0.05;
      holoMat.opacity = 0.65 + 0.1 * Math.sin(time * 9) * Math.sin(time * 3.3);
    },
    apply() {
      root.position.y = cy + bob;
      holoGlow.opacity = 0.08 + 0.03 * Math.sin(bob * 20);
    },
  });
}

/**
 * A category banner: broken categories fly crimson with 破 ("broken") and one
 * tally per break (up to ten); a category with no breaks hangs dark and torn
 * with 壁 ("the wall"); an unknown count shows 未 ("not yet").
 */
function categoryBannerTexture(breaks: number | null): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(24, 72);
  const broken = breaks !== null && breaks > 0;
  ctx.fillStyle = broken ? HEX.crimson : HEX.charcoal;
  ctx.fillRect(0, 0, 24, 72);
  ctx.fillStyle = broken ? HEX.red : "#2b2b30";
  ctx.fillRect(0, 0, 1, 72);
  ctx.fillRect(23, 0, 1, 72);
  ctx.fillRect(0, 0, 24, 2);
  ctx.font = "500 15px 'Noto Sans JP', sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = broken ? HEX.bone : HEX.steel;
  ctx.fillText(broken ? "破" : breaks === 0 ? "壁" : "未", 12, 15);
  if (broken) {
    // Tallies: one bar per break, two columns of five.
    ctx.fillStyle = HEX.bone;
    for (let k = 0; k < Math.min(10, breaks); k++) ctx.fillRect(k < 5 ? 5 : 13, 30 + (k % 5) * 6, 6, 2);
  } else {
    // Torn hem.
    ctx.clearRect(0, 66, 24, 6);
    ctx.fillStyle = HEX.charcoal;
    for (let x = 0; x < 24; x += 3) ctx.fillRect(x, 66, 2, (x * 7) % 5);
  }
  const t = pixelTexture(c);
  t.wrapS = THREE.ClampToEdgeWrapping;
  t.wrapT = THREE.ClampToEdgeWrapping;
  return t;
}

/** One GSA category as a banner on a west arena pole; it sways in the wind and glows when read. */
function categoryBanner(c: Ctx, k: number, name: string, breaks: number | null, poleX: number, z: number): void {
  const broken = breaks !== null && breaks > 0;
  const H = 2.4;
  const W = 0.8;
  const top = broken ? 4.0 : 3.25; // the unbroken wall flies at half-mast
  const tex = categoryBannerTexture(breaks);
  const mat = new THREE.MeshBasicMaterial({ map: tex, side: THREE.DoubleSide, transparent: true, color: broken ? 0xffffff : 0xb8b8b8 });
  const glowMat = glowMaterial(0);
  c.disposables.push(tex, mat, glowMat);

  const root = new THREE.Group(); // pivot at the top edge, beside the pole
  root.position.set(poleX + 0.35, top, z);
  root.rotation.y = Math.PI / 2;
  const cloth = new THREE.Mesh(UNIT_PLANE, mat);
  cloth.scale.set(W, H, 1);
  cloth.position.y = -H / 2;
  const glow = new THREE.Mesh(UNIT_PLANE, glowMat);
  glow.scale.set(W + 0.7, H + 0.6, 1);
  glow.position.set(0, -H / 2, -0.02);
  glow.renderOrder = 2;
  root.add(glow, cloth);
  c.out.dynamic.add(root);
  c.B.box(c.M.onyx, 0.9, 0.06, 0.06, poleX + 0.35, top + 0.02, z, Math.PI / 2); // crossbar

  let sway = 0;
  let flutter = 0;
  c.out.rigs.push({
    id: `banner-${k}`,
    root,
    tick(_dt, t) {
      sway = Math.sin(t * 0.9 + k * 1.7) * 0.06 + Math.sin(t * 2.3 + k) * 0.025;
      flutter = Math.sin(t * 3.1 + k * 0.8) * 0.05;
    },
    apply(open, hover) {
      root.rotation.set(sway * (1 + open), Math.PI / 2 + flutter * (1 + open), 0);
      root.position.y = top + 0.15 * open;
      glowMat.opacity = 0.04 + 0.1 * hover + 0.16 * open;
    },
  });

  const it = addInteractable(c, `category-${k}`, `Read banner · ${short(name)}`, { kind: "category", index: k }, { x: poleX + 0.35, z }, [1.0, 4.4, 1.6], { x: poleX + 2.0, z });
  it.focus = new THREE.Vector3(poleX + 0.35, top - H / 2 + 0.2, z);
}

/** Where the arena gong hangs: on the west side, facing the walkway. */
const GONG = { x: -9.2, z: -28.5, pivotY: 2.25 };

/**
 * A war gong in a red frame. Striking it swings the disc, sends shockwave
 * rings from its face and flares the braziers and the scoreboard (fx.ts).
 */
function buildGong(c: Ctx): Pick<ArenaFx, "gong" | "rings"> {
  const { B, M } = c;
  const g = GONG;
  for (const dz of [-0.85, 0.85]) {
    B.box(M.redPaint, 0.14, 2.55, 0.14, g.x, 0, g.z + dz);
    B.box(M.onyx, 0.3, 0.12, 0.3, g.x, 0, g.z + dz);
  }
  B.box(M.redPaint, 0.18, 0.16, 2.1, g.x, 2.45, g.z);
  B.box(M.onyx, 0.26, 0.08, 2.4, g.x, 2.61, g.z);
  // Mallet leaning on the south post.
  B.add(UNIT_BOX, M.onyx, tr(g.x + 0.25, 0.55, g.z + 1.05, 0, 0.05, 1.1, 0.05, 0, -0.25));
  B.add(UNIT_BOX, M.bone, tr(g.x + 0.39, 1.08, g.z + 1.05, 0, 0.14, 0.16, 0.14, 0, -0.25));
  c.grid.blockBox(g.x, g.z, 0.7, 2.0);

  const gong = new THREE.Group();
  gong.position.set(g.x, g.pivotY, g.z);
  const gb = new Batcher();
  for (const dz of [-0.3, 0.3]) gb.add(UNIT_BOX, M.onyx, tr(0, -0.12, dz, 0, 0.02, 0.26, 0.02)); // cords
  gb.add(UNIT_CYL, M.onyx, tr(0, -0.82, 0, 0, 0.6, 0.05, 0.6, 0, Math.PI / 2)); // rim
  gb.add(UNIT_CYL, M.steel, tr(0.01, -0.82, 0, 0, 0.55, 0.06, 0.55, 0, Math.PI / 2)); // disc
  gb.add(UNIT_CYL, M.crimson, tr(0.05, -0.82, 0, 0, 0.17, 0.06, 0.17, 0, Math.PI / 2)); // boss
  gb.add(UNIT_CYL, M.redPaint, tr(0.07, -0.82, 0, 0, 0.07, 0.04, 0.07, 0, Math.PI / 2));
  for (const m of gb.flush(gong)) c.disposables.push(m.geometry);
  c.out.dynamic.add(gong);

  const ringGeo = new THREE.RingGeometry(0.92, 1.0, 40);
  c.disposables.push(ringGeo);
  const rings: ArenaFx["rings"] = [];
  for (let i = 0; i < 3; i++) {
    const mat = new THREE.MeshBasicMaterial({ color: PALETTE.red, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
    const mesh = new THREE.Mesh(ringGeo, mat);
    mesh.position.set(g.x + 0.12, g.pivotY - 0.82, g.z);
    mesh.rotation.y = Math.PI / 2;
    mesh.visible = false;
    mesh.renderOrder = 5;
    c.out.dynamic.add(mesh);
    c.disposables.push(mat);
    rings.push({ mesh, mat });
  }

  const it = addInteractable(c, "gong", "Strike the gong", { kind: "gong" }, g, [1.2, 2.7, 2.0], { x: g.x + 1.8, z: g.z });
  it.focus = new THREE.Vector3(g.x, g.pivotY - 0.8, g.z);
  return { gong, rings };
}

function buildShrine(c: Ctx): void {
  const { B, M, progress } = c;
  const r = ZONE_BY_ID.shrine.rect;
  // Low stone wall around the garden, open at the road.
  B.box(M.stone, r.x1 - r.x0 + 0.5, 0.5, 0.4, (r.x0 + r.x1) / 2, 0, r.z0 - 0.2);
  B.box(M.stone, r.x1 - r.x0 + 0.5, 0.5, 0.4, (r.x0 + r.x1) / 2, 0, r.z1 + 0.2);
  B.box(M.stone, 0.4, 0.5, r.z1 - r.z0 + 0.5, r.x0 - 0.2, 0, (r.z0 + r.z1) / 2);
  B.box(M.stone, 0.4, 0.5, 5.6, r.x1 + 0.2, 0, r.z0 + 2.8 + 0.2);
  B.box(M.stone, 0.4, 0.5, 3.6, r.x1 + 0.2, 0, r.z1 - 1.8 - 0.2);
  // Back wall with a long low roof over the racks
  B.box(M.charcoal, 0.5, 2.6, r.z1 - r.z0, -44.2, 0, (r.z0 + r.z1) / 2);
  B.box(M.onyx, 2.4, 0.2, r.z1 - r.z0, -43.0, 2.5, (r.z0 + r.z1) / 2);
  B.box(M.crimson, 0.2, 0.3, r.z1 - r.z0, -41.8, 2.3, (r.z0 + r.z1) / 2);

  // Katana stands (kake): lacquered pedestal, forked uprights, a sheathed
  // katana resting across them. Selecting one draws the blade from its saya.
  const wins = progress.wins.length;
  c.out.slotCounts.blades = Math.min(wins, SLOTS.racks.length);
  const REST_Y = 1.47;
  SLOTS.racks.forEach((p, k) => {
    const filled = k < wins;
    B.box(M.stone2, 1.6, 0.14, 0.9, p.x, 0, p.z);
    B.box(M.lacquer, 0.5, 0.9, 0.44, p.x, 0.14, p.z);
    B.box(M.crimson, 0.52, 0.03, 0.46, p.x, 0.6, p.z);
    B.box(M.lacquer, 0.62, 0.05, 1.04, p.x, 1.04, p.z);
    for (const dz of [-0.42, 0.42]) {
      B.box(M.onyx, 0.07, 0.3, 0.07, p.x, 1.09, p.z + dz);
      // forked top, opening along x
      B.add(UNIT_BOX, M.onyx, tr(p.x - 0.045, 1.44, p.z + dz, 0, 0.025, 0.13, 0.06, 0, 0.42));
      B.add(UNIT_BOX, M.onyx, tr(p.x + 0.045, 1.44, p.z + dz, 0, 0.025, 0.13, 0.06, 0, -0.42));
    }
    if (filled) {
      // Saya stays on the stand; the blade group is animated.
      B.box(M.lacquer, 0.07, 0.12, 0.96, p.x, REST_Y - 0.06, p.z - 0.18);
      B.box(M.steel, 0.075, 0.125, 0.03, p.x, REST_Y - 0.0625, p.z - 0.65);
      B.box(M.crimson, 0.08, 0.13, 0.04, p.x, REST_Y - 0.065, p.z + 0.12);
      B.box(M.crimson, 0.03, 0.26, 0.03, p.x + 0.04, REST_Y - 0.32, p.z + 0.12); // sageo cord hanging

      const edgeMat = basic(PALETTE.red);
      const knobMat = basic(PALETTE.red);
      c.disposables.push(edgeMat, knobMat);
      const blade = new THREE.Group();
      blade.position.set(p.x, REST_Y, p.z);
      const bb = new Batcher();
      bb.add(UNIT_BOX, M.steel, tr(0, 0, -0.06, 0, 0.04, 0.09, 0.72, 0, 0)); // blade body
      bb.add(UNIT_CONE4, M.steel, tr(0, 0.01, -0.52, 0, 0.04, 0.2, 0.07, Math.PI / 2, 0)); // tapered tip
      bb.add(UNIT_BOX, M.onyx, tr(0, 0.035, -0.06, 0, 0.045, 0.025, 0.72, 0, 0)); // spine
      bb.add(UNIT_BOX, edgeMat, tr(0, -0.05, -0.1, 0, 0.05, 0.015, 0.8, 0, 0)); // glowing edge
      bb.add(UNIT_CYL, M.redPaint, tr(0, 0, 0.32, 0, 0.09, 0.025, 0.09, Math.PI / 2, 0)); // round guard
      bb.add(UNIT_BOX, M.onyx, tr(0, -0.04, 0.49, 0, 0.06, 0.08, 0.3, 0, 0)); // wrapped hilt
      for (let b = 0; b < 3; b++) bb.add(UNIT_BOX, M.crimson, tr(0, -0.043, 0.4 + b * 0.09, 0, 0.066, 0.086, 0.03, 0, 0));
      bb.add(UNIT_BOX, knobMat, tr(0, -0.0425, 0.66, 0, 0.065, 0.085, 0.03, 0, 0)); // pommel
      for (const m of bb.flush(blade)) c.disposables.push(m.geometry);
      c.out.dynamic.add(blade);
      const rest = blade.position.clone();
      c.out.rigs.push({
        id: `rack-${k}`,
        root: blade,
        apply(open, hover) {
          // Two beats: slide clear of the saya along the blade, then bring it
          // back over the stand, raised and tilted, edge rolled toward the viewer.
          const s = Math.min(1, open / 0.55);
          const r = Math.max(0, (open - 0.55) / 0.45);
          blade.position.set(rest.x + 0.18 * open + 0.22 * r, rest.y + 0.08 * s + 0.42 * r, rest.z + 0.98 * s - 0.74 * r);
          blade.rotation.set(0.85 * r, 0, 0.55 * open);
          const glow = 0.75 + 0.25 * open + 0.6 * hover;
          edgeMat.color.setHex(PALETTE.red).multiplyScalar(glow);
          knobMat.color.setHex(PALETTE.red).multiplyScalar(0.6 + 0.8 * hover);
        },
      });

      const glow = new THREE.Mesh(UNIT_PLANE, M.glowSoft);
      glow.scale.set(1.6, 0.6, 1);
      glow.position.set(p.x + 0.3, REST_Y, p.z);
      glow.rotation.y = Math.PI / 2;
      glow.renderOrder = 2;
      c.props.add(glow);
    }
    c.grid.blockBox(p.x, p.z, 0.9, 1.6);
    const win = filled ? progress.wins[k] : undefined;
    addInteractable(
      c,
      `rack-${k}`,
      win ? `Inspect blade · ${short(win.title)}` : "Empty rack",
      win ? { kind: "blades", index: k } : { kind: "blades" },
      p,
      [1.4, 1.8, 1.6],
      { x: p.x + 2.0, z: p.z },
    ).focus = new THREE.Vector3(p.x + 0.2, REST_Y + 0.35, p.z + 0.1);
  });

  // Altar in the garden
  const a = LANDMARKS.shrineAltar;
  B.box(M.stone, 1.8, 0.35, 1.1, a.x, 0, a.z);
  B.box(M.stone2, 1.4, 0.6, 0.8, a.x, 0.35, a.z);
  B.cyl(M.onyx, 0.22, 0.2, a.x - 0.35, 0.95, a.z, 8);
  B.box(M.steel, 0.02, 0.5, 0.02, a.x - 0.33, 1.1, a.z + 0.05);
  B.box(M.steel, 0.02, 0.45, 0.02, a.x - 0.38, 1.1, a.z - 0.04);
  B.box(M.neon, 0.04, 0.04, 0.04, a.x - 0.33, 1.6, a.z + 0.05);
  B.cyl(M.bone, 0.06, 0.25, a.x + 0.35, 0.95, a.z, 6);
  B.box(M.lanternRed, 0.07, 0.07, 0.07, a.x + 0.35, 1.2, a.z);
  // A small torii over the altar
  for (const x of [a.x - 1.2, a.x + 1.2]) B.cyl(M.redPaint, 0.1, 2.4, x, 0, a.z - 1.2, 6);
  B.box(M.redPaint, 3.2, 0.18, 0.2, a.x, 2.4, a.z - 1.2);
  B.box(M.redPaint, 2.7, 0.12, 0.14, a.x, 1.95, a.z - 1.2);
  c.grid.blockBox(a.x, a.z, 2.0, 1.4);
  c.grid.blockBox(a.x - 1.2, a.z - 1.2, 0.4, 0.4);
  c.grid.blockBox(a.x + 1.2, a.z - 1.2, 0.4, 0.4);
  addInteractable(c, "altar", "Inspect blades", { kind: "blades" }, a, [2.2, 2.4, 1.6], { x: a.x, z: a.z + 1.8 });
  addLight(c, PALETTE.bone, 9, 11, a.x, 2.2, a.z + 0.6);

  // Raked gravel rocks
  B.ico(M.stone2, 0.7, -36, 0.3, 2, 0.4, 0.7);
  B.ico(M.stone, 0.45, -35.2, 0.2, 2.6, 1.1, 0.8);
  B.ico(M.stone2, 0.55, -27, 0.25, -10, 2.0, 0.7);
  c.grid.blockBox(-36, 2, 1.6, 1.6);
  c.grid.blockBox(-27, -10, 1.2, 1.2);
}

function buildArchive(c: Ctx): void {
  const { B, M, progress } = c;
  const r = ZONE_BY_ID.archive.rect;
  B.box(M.charcoal, 0.5, 3.2, r.z1 - r.z0, 44.3, 0, (r.z0 + r.z1) / 2);
  B.box(M.neon, 0.06, 0.04, r.z1 - r.z0, 44.02, 3.0, (r.z0 + r.z1) / 2);
  // Chain-link style side fences (thin posts + rails)
  for (const z of [r.z0, r.z1]) {
    B.box(M.steel, r.x1 - r.x0, 0.04, 0.04, (r.x0 + r.x1) / 2, 1.1, z);
    B.box(M.steel, r.x1 - r.x0, 0.04, 0.04, (r.x0 + r.x1) / 2, 0.5, z);
    for (let x = r.x0 + 1; x < r.x1; x += 3) B.box(M.onyx, 0.1, 1.3, 0.1, x, 0, z);
  }
  c.grid.block({ x0: r.x0, z0: r.z0, x1: r.x1, z1: r.z0 + 1 });
  c.grid.block({ x0: r.x0, z0: r.z1 - 1, x1: r.x1, z1: r.z1 });

  const lit = progress.writeups.length;
  c.out.slotCounts.shelves = Math.min(lit, SLOTS.shelves.length);
  SLOTS.shelves.forEach((p, k) => {
    const on = k < lit;
    B.box(M.charcoal, 0.8, 2.4, 1.1, p.x, 0, p.z);
    B.box(M.onyx, 0.86, 0.1, 1.16, p.x, 2.4, p.z);
    B.box(M.onyx, 0.86, 0.1, 1.16, p.x, 0, p.z);
    // scroll shelves: five thin ledges with scroll ends
    for (let s = 0; s < 5; s++) {
      const y = 0.35 + s * 0.42;
      B.box(M.stone2, 0.04, 0.03, 1.0, p.x - 0.42, y, p.z);
      for (let q = 0; q < 3; q++) {
        B.cyl(on ? M.bone : M.stone, 0.06, 0.1, p.x - 0.44, y + 0.05, p.z - 0.3 + q * 0.3, 6);
      }
    }
    // LED column
    for (let s = 0; s < 6; s++) {
      B.box(on ? M.neon : M.ledOff, 0.04, 0.08, 0.08, p.x - 0.43, 0.3 + s * 0.34, p.z + 0.48);
    }
    if (on) {
      const glow = new THREE.Mesh(UNIT_PLANE, M.glowSoft);
      glow.scale.set(1.3, 2.2, 1);
      glow.position.set(p.x - 0.5, 1.2, p.z);
      glow.rotation.y = -Math.PI / 2;
      glow.renderOrder = 2;
      c.props.add(glow);

      // Featured scroll on a bracket in front of the shelf. Selecting it lifts
      // the scroll, stands it up and unrolls it toward the reader.
      const REST = new THREE.Vector3(p.x - 0.56, 1.46, p.z);
      for (const dz of [-0.2, 0.2]) B.box(M.onyx, 0.18, 0.05, 0.05, p.x - 0.5, 1.37, p.z + dz);
      B.box(M.onyx, 0.16, 0.03, 0.5, p.x - 0.52, 1.395, p.z);

      const knobMat = basic(PALETTE.red);
      c.disposables.push(knobMat);
      const root = new THREE.Group();
      root.position.copy(REST);
      root.rotation.x = Math.PI / 2; // lying along z while closed
      const sheet = new THREE.Mesh(UNIT_PLANE, c.paperMat);
      sheet.rotation.y = -Math.PI / 2; // faces the reader (-x); local width runs along z
      sheet.scale.set(0.01, 0.42, 1);
      root.add(sheet);
      const makeRoll = (): THREE.Group => {
        const g = new THREE.Group();
        const rb = new Batcher();
        rb.add(UNIT_CYL, M.bone, tr(0, 0, 0, 0, 0.045, 0.46, 0.045));
        rb.add(UNIT_CYL, M.onyx, tr(0, 0, 0, 0, 0.016, 0.56, 0.016));
        rb.add(UNIT_CYL, knobMat, tr(0, 0.29, 0, 0, 0.03, 0.025, 0.03));
        rb.add(UNIT_CYL, knobMat, tr(0, -0.29, 0, 0, 0.03, 0.025, 0.03));
        for (const m of rb.flush(g)) c.disposables.push(m.geometry);
        root.add(g);
        return g;
      };
      const rollA = makeRoll();
      const rollB = makeRoll();
      c.out.dynamic.add(root);
      c.out.rigs.push({
        id: `shelf-${k}`,
        root,
        apply(open, hover) {
          const w = 0.7 * open;
          root.position.set(REST.x - 0.3 * open, REST.y + 0.14 * open, REST.z);
          root.rotation.x = (Math.PI / 2) * (1 - open);
          sheet.scale.x = Math.max(0.01, w);
          rollA.position.z = -(w / 2 + 0.03);
          rollB.position.z = w / 2 + 0.03;
          knobMat.color.setHex(PALETTE.red).multiplyScalar(0.6 + 0.8 * hover + 0.3 * open);
        },
      });
    }
    // cables up the back
    B.box(M.onyx, 0.05, 0.9, 0.05, p.x + 0.2, 2.5, p.z + 0.3);
    c.grid.blockBox(p.x, p.z, 1.0, 1.4);
    const writeup = on ? progress.writeups[k] : undefined;
    addInteractable(
      c,
      `shelf-${k}`,
      writeup ? `Read scroll · ${short(writeup.title)}` : "Empty shelf",
      writeup ? { kind: "scrolls", index: k } : { kind: "scrolls" },
      p,
      [1.4, 2.6, 1.6],
      { x: p.x - 2.2, z: p.z },
    ).focus = new THREE.Vector3(p.x - 0.86, 1.6, p.z);
  });
  // Overhead cable tray
  B.box(M.onyx, 0.4, 0.08, r.z1 - r.z0, 42.7, 3.3, (r.z0 + r.z1) / 2);

  // Holo terminal
  const t = LANDMARKS.terminal;
  B.box(M.onyx, 0.9, 1.0, 0.6, t.x, 0, t.z);
  B.box(M.charcoal, 0.7, 0.08, 0.5, t.x, 1.0, t.z);
  B.box(M.neon, 0.5, 0.02, 0.3, t.x, 1.06, t.z);
  const screenMat = new THREE.MeshBasicMaterial({ color: PALETTE.red, transparent: true, opacity: 0.55, side: THREE.DoubleSide, depthWrite: false });
  const screen = new THREE.Mesh(UNIT_PLANE, screenMat);
  screen.scale.set(1.3, 0.8, 1);
  screen.position.set(t.x, 1.75, t.z - 0.1);
  screen.rotation.x = -0.25;
  screen.renderOrder = 3;
  c.props.add(screen);
  const lineMat = basic(PALETTE.bone);
  for (let i = 0; i < 4; i++) {
    const ln = new THREE.Mesh(UNIT_PLANE, lineMat);
    ln.scale.set(0.9 - i * 0.15, 0.04, 1);
    ln.position.set(t.x - (i * 0.15) / 2, 1.95 - i * 0.14, t.z - 0.08);
    ln.rotation.x = -0.25;
    ln.renderOrder = 4;
    c.props.add(ln);
  }
  c.disposables.push(screenMat, lineMat);
  c.out.neons.push({ material: screenMat, base: new THREE.Color(PALETTE.red), seed: 42, amount: 0.5 });
  c.grid.blockBox(t.x, t.z, 1.0, 0.8);
  addInteractable(c, "terminal", "Open scrolls", { kind: "scrolls" }, t, [1.6, 2.4, 1.4], { x: t.x, z: t.z + 1.6 });
  addLight(c, PALETTE.red, 12, 10, t.x, 2.0, t.z + 0.6);
}

/** Bench screen: centre height and offset toward the back of the bench. */
const SCREEN_Y = 1.56;
const SCREEN_DZ = -0.32;
const SCREEN_TILT = -0.1;

/**
 * A small screen standing at the back of a workbench, facing the forge floor,
 * showing the tool's picture. It starts on the default picture and swaps in
 * the real one once it loads; pictures a host will not share with WebGL stay
 * on the default (the dialog still shows them).
 */
function toolScreen(c: Ctx, index: number, image: string, p: Pt): void {
  const { B, M } = c;
  const z = p.z + SCREEN_DZ;
  B.box(M.onyx, 0.42, 0.03, 0.2, p.x, 0.92, z);
  B.box(M.onyx, 0.08, 0.3, 0.08, p.x, 0.95, z);
  B.add(UNIT_BOX, M.charcoal, tr(p.x, SCREEN_Y, z, 0, 1.0, 0.8, 0.05, SCREEN_TILT));
  B.add(UNIT_BOX, M.neon, tr(p.x, SCREEN_Y - 0.41, z + 0.03, 0, 0.5, 0.02, 0.02, SCREEN_TILT));

  const tex = new THREE.CanvasTexture(defaultToolCanvas());
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.colorSpace = THREE.SRGBColorSpace;
  // Unlit like the other screens, a touch below full white so it sits in the night.
  const mat = new THREE.MeshBasicMaterial({ map: tex, color: 0xd6d6d6 });
  const face = new THREE.Mesh(UNIT_PLANE, mat);
  face.scale.set(0.9, 0.675, 1);
  face.rotation.x = SCREEN_TILT;
  // Just proud of the frame's front face, along its tilted normal.
  face.position.set(p.x, SCREEN_Y - Math.sin(SCREEN_TILT) * 0.03, z + Math.cos(SCREEN_TILT) * 0.03);
  c.props.add(face);
  c.disposables.push(tex, mat);

  const state: WorldBuild["toolScreens"][number] = { index, state: "default" };
  c.out.toolScreens.push(state);
  if (!image) return;
  state.state = "loading";
  loadToolImage(
    image,
    (canvas) => {
      tex.image = canvas;
      tex.needsUpdate = true;
      state.state = "image";
    },
    () => {
      state.state = "default";
    },
  );
}

function buildForge(c: Ctx): void {
  const { B, M, progress } = c;
  const r = ZONE_BY_ID.forge.rect;
  // Perimeter: scorched wall at back, posts at front
  B.box(M.charcoal, r.x1 - r.x0 + 1, 2.8, 0.5, (r.x0 + r.x1) / 2, 0, r.z1 + 0.25);
  B.box(M.charcoal, 0.5, 2.8, r.z1 - r.z0 + 1, r.x0 - 0.25, 0, (r.z0 + r.z1) / 2);
  B.box(M.onyx, r.x1 - r.x0 + 1, 0.3, 0.7, (r.x0 + r.x1) / 2, 2.8, r.z1 + 0.25);

  // Furnace
  const f = LANDMARKS.furnace;
  B.box(M.stone, 4.2, 3.0, 2.6, f.x, 0, f.z);
  B.box(M.onyx, 4.4, 0.3, 2.8, f.x, 3.0, f.z);
  B.cyl(M.onyx, 0.45, 2.4, f.x + 1.2, 3.2, f.z + 0.4, 8);
  B.box(M.onyx, 1.6, 1.3, 0.3, f.x, 0.4, f.z - 1.3);
  const fireMat = basic(PALETTE.red);
  const fire = new THREE.Mesh(UNIT_PLANE, fireMat);
  fire.scale.set(1.3, 1.0, 1);
  fire.position.set(f.x, 1.0, f.z - 1.46);
  fire.rotation.y = Math.PI;
  c.props.add(fire);
  const fireGlow = new THREE.Mesh(UNIT_PLANE, M.glow);
  fireGlow.scale.set(2.6, 2.0, 1);
  fireGlow.position.set(f.x, 1.1, f.z - 1.5);
  fireGlow.rotation.y = Math.PI;
  fireGlow.renderOrder = 2;
  c.props.add(fireGlow);
  const emberMat = basic(PALETTE.crimson);
  B.box(M.steel, 1.4, 0.08, 0.5, f.x, 0.6, f.z - 1.55);
  const light = addLight(c, PALETTE.red, 26, 16, f.x, 1.6, f.z - 2.4);
  c.out.pulses.push({ materials: [fireMat, emberMat], baseColors: [new THREE.Color(PALETTE.red), new THREE.Color(PALETTE.crimson)], light, baseIntensity: 26, speed: 5, phase: 0.4, scaleTarget: null });
  c.disposables.push(fireMat, emberMat);
  c.grid.blockBox(f.x, f.z, 4.4, 2.8);
  addInteractable(c, "furnace", "Open forge", { kind: "forge" }, f, [4.6, 3.4, 3.4], { x: f.x, z: f.z - 2.8 });

  // Anvil + quench barrel
  const a = LANDMARKS.anvil;
  B.box(M.onyx, 0.6, 0.5, 0.6, a.x, 0, a.z);
  B.box(M.steel, 1.0, 0.3, 0.4, a.x, 0.5, a.z);
  B.box(M.steel, 0.3, 0.2, 0.25, a.x + 0.6, 0.6, a.z);
  B.cyl(M.charcoal, 0.45, 0.9, a.x + 2.2, 0, a.z, 8);
  B.cyl(M.onyx, 0.4, 0.04, a.x + 2.2, 0.9, a.z, 8);
  c.grid.blockBox(a.x, a.z, 1.0, 0.8);
  c.grid.blockBox(a.x + 2.2, a.z, 1.0, 1.0);
  addInteractable(c, "anvil", "Open forge", { kind: "forge" }, a, [1.6, 1.4, 1.4], { x: a.x, z: a.z + 1.5 });

  // Workbenches
  const tools = progress.tools.length;
  c.out.slotCounts.benches = Math.min(tools, SLOTS.benches.length);
  SLOTS.benches.forEach((p, k) => {
    B.box(M.charcoal, 1.7, 0.1, 0.8, p.x, 0.82, p.z);
    for (const [dx, dz] of [
      [-0.75, -0.3],
      [0.75, -0.3],
      [-0.75, 0.3],
      [0.75, 0.3],
    ]) {
      B.box(M.onyx, 0.1, 0.82, 0.1, p.x + dx, 0, p.z + dz);
    }
    B.box(M.onyx, 1.5, 0.06, 0.6, p.x, 0.3, p.z);
    if (k < tools) {
      switch (k % 3) {
        case 0:
          B.box(M.steel, 0.5, 0.3, 0.35, p.x, 0.92, p.z);
          B.box(M.neon, 0.2, 0.05, 0.12, p.x, 1.22, p.z);
          break;
        case 1:
          B.cyl(M.steel, 0.16, 0.35, p.x - 0.2, 0.92, p.z, 8);
          B.box(M.neon, 0.06, 0.06, 0.06, p.x - 0.2, 1.27, p.z);
          B.box(M.charcoal, 0.35, 0.2, 0.25, p.x + 0.35, 0.92, p.z);
          break;
        default:
          B.box(M.charcoal, 0.6, 0.05, 0.4, p.x, 0.92, p.z);
          B.box(M.neon, 0.45, 0.02, 0.28, p.x, 0.97, p.z);
          break;
      }
    } else {
      B.box(M.stone2, 0.2, 0.05, 0.2, p.x + 0.5, 0.92, p.z + 0.2);
    }
    c.grid.blockBox(p.x, p.z, 1.9, 1.0);
    const tool = k < tools ? progress.tools[k] : undefined;
    if (tool) toolScreen(c, k, tool.image ?? "", p);
    const it = addInteractable(
      c,
      `bench-${k}`,
      tool ? `Inspect tool · ${short(tool.name)}` : "Empty bench",
      tool ? { kind: "forge", index: k } : { kind: "forge" },
      p,
      [2.0, tool ? 2.0 : 1.6, 1.4],
      { x: p.x, z: p.z + 1.5 },
    );
    if (tool) it.focus = new THREE.Vector3(p.x, SCREEN_Y - 0.05, p.z + SCREEN_DZ);
  });

  // Hanging tools / hooks on the back wall
  for (let x = -40; x <= -26; x += 3.5) {
    B.box(M.steel, 0.06, 0.6, 0.06, x, 1.6, r.z1 - 0.05);
    B.box(M.onyx, 0.3, 0.1, 0.1, x, 2.2, r.z1 - 0.05);
  }
}

/**
 * A rocky dome: rings that start on a rounded-square outline and close in on
 * the round hole at the top (the oculus), with every vertex knocked about.
 * Faces for which `skip` is true are left out (the way in).
 */
function rockDome(
  c: Ctx,
  mat: THREE.Material,
  s: { x: number; z: number; rx: number; rz: number; y: number; h: number; rough: number; seed: number },
  skip: (x: number, y: number, z: number) => boolean,
): void {
  const SEG = 64;
  const RINGS = 10;
  const rnd = mulberry32(s.seed);
  const v: THREE.Vector3[][] = [];
  for (let j = 0; j <= RINGS; j++) {
    const a = ((j / RINGS) * Math.PI) / 2;
    const close = 1 - Math.pow(Math.max(0, Math.cos(a)), 0.7);
    const row: THREE.Vector3[] = [];
    for (let i = 0; i < SEG; i++) {
      const t = (i / SEG) * Math.PI * 2;
      const edge = caveOutline(t, s.x, s.z, s.rx, s.rz);
      const last = j === RINGS;
      const out = last ? 1 : 1 + rnd() * s.rough;
      row.push(
        new THREE.Vector3(
          THREE.MathUtils.lerp(s.x + (edge.x - s.x) * out, CAVE_HEART.x + Math.cos(t) * OCULUS_R, close),
          s.y + s.h * Math.sin(a) + (last || j === 0 ? 0 : (rnd() - 0.5) * 0.45),
          THREE.MathUtils.lerp(s.z + (edge.z - s.z) * out, CAVE_HEART.z + Math.sin(t) * OCULUS_R, close),
        ),
      );
    }
    v.push(row);
  }
  const pos: number[] = [];
  const tri = (a: THREE.Vector3, b: THREE.Vector3, d: THREE.Vector3): void => {
    if (skip((a.x + b.x + d.x) / 3, (a.y + b.y + d.y) / 3, (a.z + b.z + d.z) / 3)) return;
    pos.push(a.x, a.y, a.z, b.x, b.y, b.z, d.x, d.y, d.z);
  };
  for (let j = 0; j < RINGS; j++) {
    for (let i = 0; i < SEG; i++) {
      const k = (i + 1) % SEG;
      tri(v[j][i], v[j + 1][i], v[j][k]);
      tri(v[j][k], v[j + 1][i], v[j + 1][k]);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.computeVertexNormals();
  c.disposables.push(geo);
  c.ground.add(new THREE.Mesh(geo, mat));
}

const OCULUS_R = 1.5;

/**
 * The cave under the south-east corner: stone steps down through a cutting
 * and a short tunnel into a rock chamber, where a chest floats for every
 * file in content/cave/. A hole in the roof lets the sky in over the crystal.
 *
 * Everything here goes in the ground group (not the props), so the wet-ground
 * reflection does not hang a second, upside-down cave in the air.
 */
function buildCave(c: Ctx): void {
  const { M, progress } = c;
  const G = new Batcher();
  const F = CAVE.floorY;
  const rnd = mulberry32(77);
  const midZ = (CAVE.z0 + CAVE.z1) / 2;

  // --- Ground around the cutting, and the chamber floor ---
  const tex = crackedTexture();
  c.disposables.push(tex);
  const r = ZONE_BY_ID.cave.rect;
  groundPlane(c, { x0: r.x0, z0: r.z0, x1: CAVE.x0, z1: r.z1 }, tex);
  groundPlane(c, { x0: CAVE.x0, z0: r.z0, x1: 32, z1: CAVE.z0 }, tex);
  groundPlane(c, { x0: CAVE.x0, z0: CAVE.z1, x1: 32, z1: r.z1 }, tex);
  groundPlane(c, { x0: CAVE.x1 - 0.5, z0: 13, x1: 45.5, z1: 33 }, tex, F, 1);

  // --- Steps, cutting walls, tunnel roof ---
  const steps = 18;
  const run = (CAVE.x1 - CAVE.x0) / steps;
  for (let i = 0; i < steps; i++) {
    const x = CAVE.x0 + (i + 0.5) * run;
    const top = groundY(x, midZ);
    G.box(i % 2 ? M.stone : M.stone2, run, 0.8, CAVE.z1 - CAVE.z0, x, top - 0.8, midZ);
    G.box(M.rimStone, 0.07, 0.03, CAVE.z1 - CAVE.z0, x + run / 2 - 0.05, top, midZ);
  }
  const wallLen = CAVE.x1 + 0.8 - CAVE.x0;
  for (const z of [CAVE.z0 - 0.6, CAVE.z1 + 0.6]) {
    G.box(M.caveRock, wallLen, -F + 0.6, 1.2, CAVE.x0 + wallLen / 2, F - 0.5, z);
    // Boulders along the top of the cutting
    for (let x = CAVE.x0 + 0.3; x < CAVE.mouthX + 0.6; x += 0.85) {
      G.ico(rnd() > 0.5 ? M.stone : M.stone2, 0.38 + rnd() * 0.24, x, 0.2, z + (rnd() - 0.5) * 0.4, rnd() * 3, 0.8);
    }
    // Small red lamps down the tunnel
    for (const x of [CAVE.x0 + 1.6, CAVE.x0 + 4.4, CAVE.x0 + 7.2]) {
      const inner = z < midZ ? CAVE.z0 + 0.06 : CAVE.z1 - 0.06;
      const y = groundY(x, midZ) + 1.25;
      G.box(M.onyx, 0.26, 0.34, 0.12, x, y, inner);
      G.box(M.lanternWarm, 0.16, 0.22, 0.16, x, y + 0.06, inner);
    }
  }
  G.add(UNIT_BOX, M.caveRock, tr(29.7, 0.95, midZ, 0, 5.9, 1.2, 6.4, 0, -0.27));

  // --- The hill outside, the chamber inside, and the shaft joining their holes ---
  const inWay = (z: number): boolean => Math.abs(z - midZ) < 2.7;
  rockDome(c, M.caveHill, { x: 36.6, z: 23, rx: 9.1, rz: 9.6, y: -0.3, h: 4.2, rough: 0.05, seed: 5 }, (x, y, z) => x < 32 && y < 1.9 && inWay(z));
  rockDome(c, M.caveRock, { ...CAVE.chamber, y: F - 0.1, h: 5.4, rough: 0.07, seed: 9 }, (x, y, z) => x < 33.5 && y < 0.1 && inWay(z));
  const shaft = new THREE.CylinderGeometry(OCULUS_R, OCULUS_R + 0.05, 3.2, 12, 1, true);
  const shaftMesh = new THREE.Mesh(shaft, M.caveRock);
  shaftMesh.position.set(CAVE_HEART.x, 2.75, CAVE_HEART.z);
  c.ground.add(shaftMesh);
  c.disposables.push(shaft);
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    G.ico(M.stone2, 0.45 + rnd() * 0.25, CAVE_HEART.x + Math.cos(a) * 1.85, 4.05, CAVE_HEART.z + Math.sin(a) * 1.85, rnd() * 3, 0.8);
  }
  // Rocks framing both ends of the tunnel, so the way in reads as broken open
  for (const [x, base, half] of [
    [CAVE.mouthX + 0.3, 0.1, 2.75],
    [CAVE.x1 + 0.7, F, 2.75],
  ]) {
    for (const side of [-1, 1]) {
      for (let y = 0; y < 3.4; y += 0.75) G.ico(M.caveRock, 0.55 + rnd() * 0.2, x, base + y, midZ + side * (half + rnd() * 0.3), rnd() * 3);
    }
    for (let z = -half; z <= half; z += 0.9) G.ico(M.caveRock, 0.55 + rnd() * 0.25, x, base + (base < 0 ? 4.35 : 2.05) + rnd() * 0.3, midZ + z, rnd() * 3);
  }

  // --- A torii straddles the way down ---
  const tx = CAVE.mouthX - 1;
  for (const z of [CAVE.z0 - 0.45, CAVE.z1 + 0.45]) {
    G.box(M.onyx, 0.5, 0.5, 0.5, tx, 0, z);
    G.box(M.redPaint, 0.3, 3.4, 0.3, tx, 0.3, z);
  }
  G.box(M.redPaint, 0.24, 0.24, 6.2, tx, 2.9, midZ);
  G.box(M.onyx, 0.42, 0.26, 7.2, tx, 3.6, midZ);
  G.box(M.redPaint, 0.34, 0.16, 6.9, tx, 3.44, midZ);
  // Sacred rope with paper streamers
  G.box(M.bone, 0.1, 0.1, 5, tx - 0.1, 2.62, midZ);
  for (const dz of [-1.6, -0.55, 0.55, 1.6]) {
    G.box(M.bone, 0.02, 0.2, 0.14, tx - 0.1, 2.4, midZ + dz);
    G.box(M.bone, 0.02, 0.2, 0.14, tx - 0.1, 2.22, midZ + dz + 0.08);
  }
  neonSign(c, "窟", tx - 0.2, 4.7, midZ, -Math.PI / 2, 1, 0.4);

  // --- Stalactites, stalagmites and crystals along the walls ---
  for (let i = 0; i < 46; i++) {
    const t = rnd() * Math.PI * 2;
    const e = caveOutline(t, CAVE.chamber.x, CAVE.chamber.z, CAVE.chamber.rx - 0.35, CAVE.chamber.rz - 0.35);
    if (e.x < 34 && inWay(e.z)) continue;
    const kind = i % 4;
    if (kind === 0) G.add(UNIT_CONE4, M.caveRock, tr(e.x, F + 0.6, e.z, rnd() * 3, 0.3, 1.2 + rnd() * 0.8, 0.3));
    else if (kind === 1) {
      const lean = (rnd() - 0.5) * 0.7;
      G.add(UNIT_CONE4, M.crystal, tr(e.x, F + 0.45, e.z, rnd() * 3, 0.13, 1 + rnd() * 0.6, 0.13, lean, -lean));
      G.add(UNIT_CONE4, M.crystal, tr(e.x + 0.2, F + 0.25, e.z + 0.16, rnd() * 3, 0.1, 0.6, 0.1, -lean, lean));
    } else {
      const k = 0.35 + rnd() * 0.45;
      const x = THREE.MathUtils.lerp(CAVE.chamber.x, e.x, k);
      const z = THREE.MathUtils.lerp(CAVE.chamber.z, e.z, k);
      const len = 0.7 + rnd() * 1.1;
      if (Math.hypot(x - CAVE_HEART.x, z - CAVE_HEART.z) < 2.4) continue;
      G.add(UNIT_CONE4, M.caveRock, tr(x, 1.15 - len / 2, z, rnd() * 3, 0.24, len, 0.24, Math.PI));
    }
  }

  // --- The crystal under the hole in the roof: opens the list of every chest ---
  const h = CAVE_HEART;
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2;
    G.ico(M.stone2, 0.4, h.x + Math.cos(a) * 0.75, F + 0.12, h.z + Math.sin(a) * 0.75, i, 0.7);
    G.add(UNIT_CONE4, M.crystal, tr(h.x + Math.cos(a) * 0.42, F + 0.65, h.z + Math.sin(a) * 0.42, a, 0.15, 0.9 + (i % 3) * 0.35, 0.15, Math.sin(a) * 0.4, -Math.cos(a) * 0.4));
  }
  G.add(UNIT_CONE4, M.crystal, tr(h.x, F + 1.15, h.z, 0.5, 0.3, 2.2, 0.3));
  c.grid.blockBox(h.x, h.z, 1.6, 1.6);
  // Light falling through the hole: nested shafts, so it fades toward the edge.
  const beamMat = glowMaterial(0.022);
  beamMat.color.setHex(0xffc9a0);
  c.disposables.push(beamMat);
  for (const k of [0.3, 0.5, 0.7, 0.9]) {
    const geo = new THREE.CylinderGeometry(OCULUS_R * k, OCULUS_R * k * 1.25, 7.4, 12, 1, true);
    const beam = new THREE.Mesh(geo, beamMat);
    beam.position.set(h.x, F + 3.7, h.z);
    beam.renderOrder = 3;
    c.ground.add(beam);
    c.disposables.push(geo);
  }
  const lower = (it: Interactable, top: number): Interactable => {
    it.box.min.y = F;
    it.box.max.y = F + top;
    return it;
  };
  lower(addInteractable(c, "cave-heart", "See every chest", { kind: "chests" }, h, [1.6, 1, 1.6], { x: h.x - 2, z: h.z }), 2.4).focus = new THREE.Vector3(h.x, F + 1.3, h.z);

  // --- Pedestals and the chests over them ---
  const n = progress.chests.length;
  c.out.slotCounts.chests = Math.min(n, SLOTS.chests.length);
  SLOTS.chests.forEach((p, k) => {
    G.cyl(M.stone2, 0.72, 0.16, p.x, F, p.z, 8);
    G.cyl(M.stone, 0.5, 0.3, p.x, F + 0.16, p.z, 8);
    c.grid.blockBox(p.x, p.z, 1, 1);
    const chest = progress.chests[k];
    const d = Math.hypot(h.x - p.x, h.z - p.z);
    const approach = { x: p.x + ((h.x - p.x) / d) * 2, z: p.z + ((h.z - p.z) / d) * 2 };
    const it = addInteractable(c, `chest-${k}`, chest ? `Open chest · ${short(chest.title)}` : "Empty pedestal", chest ? { kind: "chests", index: k } : { kind: "chests" }, p, [1.5, 1, 1.5], approach);
    lower(it, chest ? 2.3 : 0.9).focus = new THREE.Vector3(p.x, F + (chest ? CHEST_Y + 0.2 : 0.5), p.z);
    if (chest) floatingChest(c, k, p, Math.atan2(h.x - p.x, h.z - p.z));
    else G.box(M.crystal, 0.1, 0.02, 0.1, p.x, F + 0.46, p.z, Math.PI / 4);
  });

  for (const m of G.flush(c.ground)) c.disposables.push(m.geometry);
  addLight(c, 0xff7a48, 60, 20, h.x - 0.6, F + 3.4, h.z);
}

/** How high over the cave floor a chest hangs. */
const CHEST_Y = 1.15;

/** One enchanted chest: it bobs and turns a little, and its lid swings up when it is opened. */
function floatingChest(c: Ctx, k: number, p: Pt, facing: number): void {
  const { M } = c;
  const F = CAVE.floorY;
  const root = new THREE.Group();
  root.position.set(p.x, F + CHEST_Y, p.z);
  root.rotation.y = facing;

  const flush = (b: Batcher, to: THREE.Object3D): void => {
    for (const m of b.flush(to)) c.disposables.push(m.geometry);
  };
  const body = new Batcher();
  body.box(M.chestWood, 1, 0.46, 0.62, 0, -0.23, 0);
  for (const x of [-0.46, 0.46]) body.box(M.gold, 0.12, 0.5, 0.66, x, -0.25, 0);
  body.box(M.gold, 1.02, 0.07, 0.64, 0, -0.25, 0);
  body.box(M.gold, 1.02, 0.05, 0.64, 0, 0.17, 0);
  body.box(M.lanternWarm, 0.88, 0.02, 0.5, 0, 0.225, 0); // light inside, seen once the lid is up
  flush(body, root);

  const lid = new THREE.Group();
  lid.position.set(0, 0.23, -0.31);
  const top = new Batcher();
  top.box(M.chestWood, 1, 0.16, 0.62, 0, 0, 0.31);
  top.box(M.chestWood, 0.98, 0.1, 0.42, 0, 0.16, 0.31);
  for (const x of [-0.46, 0.46]) {
    top.box(M.gold, 0.12, 0.18, 0.66, x, 0, 0.31);
    top.box(M.gold, 0.12, 0.1, 0.46, x, 0.18, 0.31);
  }
  top.box(M.gold, 0.2, 0.24, 0.06, 0, -0.1, 0.64);
  top.box(M.neon, 0.07, 0.1, 0.04, 0, -0.03, 0.67);
  flush(top, lid);
  root.add(lid);

  // The scroll that floats up out of it
  const scroll = new THREE.Group();
  const roll = new Batcher();
  roll.add(UNIT_CYL, M.bone, tr(0, 0, 0, 0, 0.09, 0.5, 0.09, 0, Math.PI / 2));
  roll.box(M.redPaint, 0.08, 0.2, 0.2, 0, -0.1, 0);
  flush(roll, scroll);
  root.add(scroll);

  const magic = glowMaterial(0.2);
  magic.color.setHex(0xffa040);
  const bloom = glowMaterial(0.12);
  bloom.color.setHex(0xff7a28);
  const halo = new THREE.Mesh(CHEST_HALO, magic);
  halo.rotation.x = -Math.PI / 2;
  halo.position.y = -0.42;
  halo.scale.setScalar(1.15);
  const halo2 = new THREE.Mesh(CHEST_HALO, magic);
  halo2.rotation.x = -Math.PI / 2;
  halo2.position.y = -0.56;
  halo2.scale.setScalar(0.75);
  const beam = new THREE.Mesh(CHEST_BEAM, magic);
  beam.position.y = 1;
  for (const m of [halo, halo2, beam]) {
    m.renderOrder = 3;
    root.add(m);
  }
  // Warm light pooled on the pedestal, and a soft bloom behind the chest
  const pool = new THREE.Mesh(CHEST_POOL, bloom);
  pool.rotation.x = -Math.PI / 2;
  pool.position.y = 0.5 - CHEST_Y;
  const back = new THREE.Mesh(CHEST_POOL, bloom);
  back.position.set(0, 0.05, -0.45);
  back.scale.setScalar(1.15);
  for (const m of [pool, back]) {
    m.renderOrder = 2;
    root.add(m);
  }
  const motes = new THREE.Group();
  const spark = new Batcher();
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    spark.box(i % 2 ? M.neon : M.lanternWarm, 0.045, 0.045, 0.045, Math.cos(a) * (0.75 + (i % 2) * 0.12), -0.2 + i * 0.16, Math.sin(a) * 0.75);
  }
  flush(spark, motes);
  root.add(motes);
  c.disposables.push(magic, bloom);

  c.out.dynamic.add(root);
  const phase = k * 1.7;
  c.out.rigs.push({
    id: `chest-${k}`,
    root,
    noMirror: true,
    tick(_dt, t) {
      root.position.y = F + CHEST_Y + Math.sin(t * 1.15 + phase) * 0.09;
      root.rotation.y = facing + Math.sin(t * 0.5 + phase) * 0.14;
      halo.rotation.z = t * 0.5 + phase;
      halo2.rotation.z = -t * 0.8;
      motes.rotation.y = t * 0.6 + phase;
    },
    apply(open, hover) {
      lid.rotation.x = -open * 1.9;
      scroll.visible = open > 0.02;
      scroll.position.y = 0.1 + open * 0.65;
      scroll.rotation.y = open * Math.PI * 2;
      beam.visible = open > 0.02;
      beam.scale.set(0.6 + open * 0.4, Math.max(0.01, open), 0.6 + open * 0.4);
      beam.position.y = 0.23 + 0.8 * open;
      bloom.opacity = 0.12 + hover * 0.1 + open * 0.12;
      magic.opacity = 0.34 + hover * 0.35 + open * 0.1;
    },
  });
}

const CHEST_HALO = new THREE.RingGeometry(0.52, 0.7, 6);
const CHEST_POOL = new THREE.CircleGeometry(0.95, 10);
const CHEST_BEAM = new THREE.CylinderGeometry(0.62, 0.34, 1.6, 10, 1, true);

function buildLanterns(c: Ctx, dimmed: boolean): void {
  for (const l of LANTERNS) {
    if (l.kind === "stone") stoneLantern(c, l.x, l.z);
    else {
      // Paper lanterns glow by material only, to stay inside the 12 point light budget.
      paperLantern(c, l.x, l.z, false);
    }
  }
  if (dimmed) {
    for (const m of c.out.lanternMaterials) m.color.multiplyScalar(0.3);
    for (const { light, base } of c.out.lanternLights) light.intensity = base * 0.25;
  }
}

/** Distant skyline silhouettes beyond the district perimeter — makes the world feel larger. */
function buildSkyline(c: Ctx): void {
  const { B, M } = c;
  const rng = mulberry32(42);
  const r = (): number => rng();

  /** Scatter window lights on the inward face of a building centred at (bx, bz). */
  const windows = (bx: number, bz: number, bh: number, faceX: number | null, faceZ: number | null, w: number, d: number): void => {
    const count = Math.floor(bh * 1.2);
    for (let i = 0; i < count; i++) {
      if (r() > 0.55) continue;
      const wy = 1.5 + r() * (bh - 2);
      const wx = faceX !== null ? faceX : bx + (r() - 0.5) * w * 0.8;
      const wz = faceZ !== null ? faceZ : bz + (r() - 0.5) * d * 0.8;
      const s = 0.12 + r() * 0.1;
      B.box(r() > 0.3 ? M.neon : M.lantern, s, s, s, wx, wy, wz);
    }
  };

  // North skyline (behind arena wall)
  for (let x = -55; x < 55; x += r() * 4 + 3) {
    const w = 2 + r() * 4;
    const h = 5 + r() * 14;
    const d = 2 + r() * 3;
    const z = -42 - r() * 20;
    B.box(M.onyx, w, h, d, x, 0, z);
    if (r() > 0.5) B.box(M.charcoal, w * 0.4, 1 + r() * 3, d * 0.4, x + (r() - 0.5) * w * 0.4, h, z);
    windows(x, z, h, null, z + d * 0.51, w, d);
  }

  // South skyline (behind forge and cave)
  for (let x = -55; x < 55; x += r() * 4 + 3) {
    const w = 2 + r() * 4;
    const h = 4 + r() * 12;
    const d = 2 + r() * 3;
    const z = 40 + r() * 20;
    B.box(M.onyx, w, h, d, x, 0, z);
    if (r() > 0.5) B.box(M.charcoal, w * 0.3, 1 + r() * 2, d * 0.3, x, h, z);
    windows(x, z, h, null, z - d * 0.51, w, d);
  }

  // East skyline
  for (let z = -55; z < 55; z += r() * 4 + 3) {
    const w = 2 + r() * 3;
    const h = 4 + r() * 10;
    const d = 2 + r() * 4;
    const x = 50 + r() * 18;
    B.box(M.onyx, w, h, d, x, 0, z);
    windows(x, z, h, x - w * 0.51, null, w, d);
  }

  // West skyline
  for (let z = -55; z < 55; z += r() * 4 + 3) {
    const w = 2 + r() * 3;
    const h = 4 + r() * 10;
    const d = 2 + r() * 4;
    const x = -50 - r() * 18;
    B.box(M.onyx, w, h, d, x, 0, z);
    windows(x, z, h, x + w * 0.51, null, w, d);
  }

  // Corner towers — taller anchor points
  for (const [x, z] of [[-58, -50], [58, -50], [-58, 48], [58, 48]]) {
    const h = 14 + r() * 8;
    B.box(M.onyx, 5, h, 5, x, 0, z);
    B.box(M.charcoal, 3, 2, 3, x, h, z);
    B.cyl(M.onyx, 0.08, 4, x, h + 2, z, 6);
    B.box(M.neon, 0.12, 0.12, 0.12, x, h + 2, z + 2.6);
    windows(x, z, h, null, z + 2.6, 4, 4);
  }
}

/** Scatter environmental detail — crates, barrels, pipes, AC units, antennas. */
function buildScatter(c: Ctx): void {
  const { B, M } = c;

  // --- Stacked crates along building walls ---
  // West buildings
  B.box(M.charcoal, 0.9, 0.9, 0.9, -13.4, 0, -10);
  B.box(M.stone2, 0.7, 0.7, 0.7, -13.4, 0.9, -10);
  B.box(M.charcoal, 0.9, 0.9, 0.9, -13.4, 0, -8.5);

  // East buildings
  B.box(M.charcoal, 0.8, 0.8, 0.8, 13.4, 0, 8);
  B.box(M.stone2, 0.6, 0.6, 0.6, 13.6, 0.8, 8);
  B.box(M.charcoal, 0.8, 0.5, 1.2, 13.4, 0, 6.2);

  // --- Barrels (cylinders) ---
  B.cyl(M.stone2, 0.4, 0.9, -13.5, 0, 7, 8);
  B.cyl(M.stone2, 0.4, 0.9, -13.0, 0, 7.6, 8);
  B.cyl(M.charcoal, 0.35, 0.8, 13.5, 0, -11, 8);
  B.cyl(M.stone2, 0.4, 0.9, 13.0, 0, -12, 8);

  // --- Pipes along building bases ---
  B.cyl(M.onyx, 0.08, 4, -13.1, 2.8, -8.5, 6);
  B.cyl(M.onyx, 0.08, 4, -13.1, 2.8, -6, 6);
  B.cyl(M.onyx, 0.08, 5, 13.1, 3.0, 5, 6);

  // Horizontal pipe runs (rotated boxes as pipes)
  B.box(M.onyx, 0.14, 0.14, 7, -13.1, 5.2, -8.5);
  B.box(M.onyx, 0.14, 0.14, 8, 13.1, 5.6, 7);

  // --- AC units on building rooftops ---
  B.box(M.stone2, 1.2, 0.5, 0.8, -16, 8, -8);
  B.box(M.onyx, 0.1, 0.4, 0.1, -16.5, 8.5, -8);
  B.box(M.stone2, 1.0, 0.5, 0.8, 15, 9.5, -9);
  B.box(M.onyx, 0.1, 0.4, 0.1, 14.5, 10, -9);
  B.box(M.stone2, 1.4, 0.6, 1.0, -16, 7, 7);
  B.box(M.stone2, 1.0, 0.4, 0.7, 16, 7.5, 8);

  // --- Antenna poles on rooftops ---
  B.cyl(M.onyx, 0.05, 3, -15, 8, -11, 6);
  B.box(M.onyx, 1.2, 0.05, 0.05, -15, 10.5, -11);
  B.box(M.onyx, 0.8, 0.05, 0.05, -15, 10.0, -11);
  B.cyl(M.onyx, 0.05, 2.5, 16, 9.5, -6, 6);
  B.box(M.onyx, 1.0, 0.05, 0.05, 16, 11.5, -6);

  // --- Water tanks on far buildings ---
  B.cyl(M.stone2, 0.6, 1.2, -20, 11, -27, 8);
  B.box(M.onyx, 0.08, 1.4, 0.08, -20.5, 9.6, -27);
  B.cyl(M.charcoal, 0.5, 1.0, 21, 10, -28, 8);

  // --- Small debris / detail near roads ---
  // Stone blocks
  B.box(M.stone2, 0.3, 0.2, 0.3, 11, 0, -1);
  B.box(M.stone2, 0.2, 0.15, 0.2, 11.4, 0, -0.5);
  B.box(M.stone2, 0.25, 0.18, 0.4, -11, 0, 1.5);
  // Drain grates
  B.box(M.onyx, 0.6, 0.03, 0.4, 5, 0, -11.5);
  B.box(M.onyx, 0.6, 0.03, 0.4, -4, 0, 11.5);

  // --- Corridor clutter ---
  // SW corridor (to forge)
  B.box(M.charcoal, 0.6, 0.5, 0.6, -11, 0, 20);
  B.cyl(M.stone2, 0.3, 0.7, -11, 0, 21.5, 8);
  // SE corridor (to the cave)
  B.box(M.charcoal, 0.5, 0.4, 0.5, 11, 0, 20.5);
  B.box(M.stone2, 0.4, 0.3, 0.6, 11, 0.4, 20.5);

  // --- Bollards along road edges ---
  for (const x of [-3.5, 3.5]) {
    B.cyl(M.stone, 0.15, 0.6, x, 0, -12.5, 6);
    B.cyl(M.stone, 0.15, 0.6, x, 0, 12, 6);
  }

  // --- Utility poles along outer edge ---
  B.cyl(M.onyx, 0.1, 6, -44, 0, -15, 6);
  B.box(M.onyx, 2, 0.08, 0.08, -44, 5.5, -15);
  B.cyl(M.onyx, 0.1, 7, 44, 0, -15, 6);
  B.box(M.onyx, 2, 0.08, 0.08, 44, 6.5, -15);
  B.cyl(M.onyx, 0.1, 5, -44, 0, 15, 6);
  B.box(M.onyx, 1.5, 0.08, 0.08, -44, 4.5, 15);
}

function buildCorridorProps(c: Ctx): void {
  const { B, M } = c;
  // Low walls along the corridors so the gaps between zones read as streets.
  B.box(M.stone, 0.4, 0.8, 12, -12.3, 0, 18);
  B.box(M.stone, 0.4, 0.8, 12, 12.3, 0, 18);
  B.box(M.stone, 10, 0.8, 0.4, -17, 0, 18.7);
  B.box(M.stone, 10, 0.8, 0.4, 17, 0, 18.7);
  B.box(M.stone, 10, 0.8, 0.4, -17, 0, 23.3);
  B.box(M.stone, 10, 0.8, 0.4, 17, 0, 23.3);
  B.box(M.stone, 8, 0.6, 0.4, -16, 0, -2.3);
  B.box(M.stone, 8, 0.6, 0.4, -16, 0, 2.3);
  B.box(M.stone, 8, 0.6, 0.4, 16, 0, -2.3);
  B.box(M.stone, 8, 0.6, 0.4, 16, 0, 2.3);
  // Road signs
  neonSign(c, "刃", -13.2, 3.4, 3.2, Math.PI / 2, 0.8, 0.3);
  neonSign(c, "巻", 13.2, 3.4, -3.2, -Math.PI / 2, 0.8, 0.3);
  neonSign(c, "鍛", -12.6, 2.8, 24.6, Math.PI / 2, 0.8, 0.5);
  neonSign(c, "窟", 12.6, 2.8, 24.6, -Math.PI / 2, 0.8, 0.5);
}

/**
 * One arrow-shaped plank of the direction board: a red edge, wood grain, the
 * section's kanji at the tail and a red chevron at the tip. Kanji only (no
 * Latin type in the 3D scene); the English names are crisp HTML labels.
 */
function signBoardTexture(kanji: string, tipLeft: boolean): THREE.CanvasTexture {
  const W = 96;
  const H = 24;
  const [c, ctx] = makeCanvas(W, H);
  // x of a point measured from the tail, mirrored when the tip is on the left
  const X = (x: number): number => (tipLeft ? W - x : x);
  const plank = (inset: number): void => {
    ctx.beginPath();
    ctx.moveTo(X(1 + inset), 2 + inset);
    ctx.lineTo(X(80 - inset * 0.4), 2 + inset);
    ctx.lineTo(X(94 - inset * 2), 12);
    ctx.lineTo(X(80 - inset * 0.4), 22 - inset);
    ctx.lineTo(X(1 + inset), 22 - inset);
    ctx.closePath();
    ctx.fill();
  };
  ctx.clearRect(0, 0, W, H);
  ctx.fillStyle = HEX.red;
  plank(0);
  ctx.fillStyle = HEX.charcoal;
  plank(1);
  ctx.fillStyle = HEX.stone2;
  for (const y of [7, 12, 17]) ctx.fillRect(Math.min(X(6), X(74)), y, 68, 1);
  ctx.font = "500 15px 'Noto Sans JP', sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = HEX.bone;
  ctx.fillText(kanji, X(kanji.length > 1 ? 24 : 18), 12.5);
  // chevrons toward the tip
  ctx.fillStyle = HEX.red;
  for (const x0 of [64, 71]) {
    for (let k = 0; k < 4; k++) {
      ctx.fillRect(X(x0 + k) - (tipLeft ? 1 : 0), 8 + k, 1, 1);
      ctx.fillRect(X(x0 + k) - (tipLeft ? 1 : 0), 16 - k, 1, 1);
    }
  }
  const t = pixelTexture(c);
  t.wrapS = THREE.ClampToEdgeWrapping;
  t.wrapT = THREE.ClampToEdgeWrapping;
  return t;
}

/**
 * The direction board (道標) at the crossroads: a post with a capped top and
 * one arrow plank per section, each turned to point at the section itself.
 * Reading it (E) opens the Directions dialog.
 */
function buildSignpost(c: Ctx): void {
  const { B, M } = c;
  const p = SIGNPOST;
  B.box(M.stone2, 0.5, 0.15, 0.5, p.x, 0, p.z);
  B.box(M.onyx, 0.16, 2.95, 0.16, p.x, 0.15, p.z);
  B.box(M.neon, 0.2, 0.05, 0.2, p.x, 2.82, p.z);
  B.cone(M.charcoal, 0.34, 0.26, p.x, 3.1, p.z, 4, Math.PI / 4);
  c.grid.blockBox(p.x, p.z, 2, 2);

  const W = 1.1;
  const H = 0.275;
  SIGNPOST_ZONES.forEach((zone, i) => {
    const to = ZONE_ENTRY[zone];
    const dx = to.x - p.x;
    const dz = to.z - p.z;
    const len = Math.hypot(dx, dz);
    const dir = { x: dx / len, z: dz / len };
    const y = 2.55 - i * 0.29;
    const g = new THREE.Group();
    // Local +X points at the section.
    g.rotation.y = Math.atan2(-dir.z, dir.x);
    g.position.set(p.x + dir.x * (W / 2 + 0.06), y, p.z + dir.z * (W / 2 + 0.06));
    for (const back of [false, true]) {
      const tex = signBoardTexture(ZONE_BY_ID[zone].kanji, back);
      const mat = new THREE.MeshBasicMaterial({ map: tex, alphaTest: 0.5, color: 0xc8c8c8 });
      const face = new THREE.Mesh(UNIT_PLANE, mat);
      face.scale.set(W, H, 1);
      face.position.z = back ? -0.02 : 0.02;
      if (back) face.rotation.y = Math.PI;
      g.add(face);
      c.disposables.push(tex, mat);
    }
    c.props.add(g);
    c.out.signBoards.push({ zone, label: new THREE.Vector3(p.x + dir.x * 0.85, y, p.z + dir.z * 0.85), dir });
  });

  // Read from the dojo road, clear of the blocked cells around the post.
  addInteractable(c, "signpost", "Read the direction board", { kind: "directions" }, p, [1.8, 3.1, 1.8], { x: p.x - 2, z: p.z + 2.2 }).focus = new THREE.Vector3(p.x, 1.9, p.z);
}

export function buildWorld(progress: Progress, grid: WalkGrid, dimmed: boolean): WorldBuild {
  const M = createMaterials();
  const props = new THREE.Group();
  const ground = new THREE.Group();
  const lights = new THREE.Group();
  props.name = "props";
  ground.name = "ground";
  lights.name = "lights";

  const disposables: { dispose(): void }[] = [...Object.values(M)];
  const bannerTex = bannerTexture("浪人");
  const bannerTex2 = bannerTexture("赤");
  disposables.push(bannerTex, bannerTex2);

  const out: WorldBuild = {
    props,
    ground,
    mirror: new THREE.Group(),
    lights,
    pointLights: [],
    interactables: [],
    neons: [],
    pulses: [],
    lanternMaterials: [M.lantern, M.lanternRed, M.lanternWarm],
    lanternLights: [],
    glows: [M.glow, M.glowSoft].map((material) => ({ material, base: material.opacity })),
    water: { mesh: new THREE.Mesh(), texture: new THREE.Texture() },
    pondRipple: new THREE.Texture(),
    sakura: new THREE.Vector3(),
    slotCounts: { blades: 0, shelves: 0, benches: 0, chests: 0 },
    toolScreens: [],
    holoPortrait: { state: "default" },
    signBoards: [],
    dynamic: new THREE.Group(),
    rigs: [],
    cutStand: null,
    arena: null,
    dispose: () => {
      for (const d of disposables) d.dispose();
    },
  };
  out.dynamic.name = "dynamic";

  const paperTex = paperTexture();
  const paperMat = new THREE.MeshBasicMaterial({ map: paperTex, side: THREE.DoubleSide });
  disposables.push(paperTex, paperMat);

  const c: Ctx = { M, B: new Batcher(), props, ground, lights, grid, progress, out, disposables, bannerTex, bannerTex2, paperMat };

  buildGrounds(c);
  BUILDINGS.forEach((b, i) => buildBuilding(c, b, i));
  buildCrossroads(c);
  buildPond(c);
  buildDojo(c);
  buildArena(c);
  buildShrine(c);
  buildArchive(c);
  buildForge(c);
  buildCave(c);
  buildLanterns(c, dimmed);
  buildCorridorProps(c);
  buildScatter(c);
  buildSkyline(c);
  buildSignpost(c);

  const merged = c.B.flush(props);
  for (const m of merged) disposables.push(m.geometry);

  // Reflection: the whole prop set mirrored below the ground plane.
  const mirror = props.clone(true);
  mirror.name = "mirror";
  mirror.scale.y = -1;
  mirror.position.y = -0.02;
  out.mirror = mirror;

  return out;
}

export { createMaterials };
export type { Materials };
