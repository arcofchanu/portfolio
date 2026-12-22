/**
 * Sound, synthesised at runtime with the Web Audio API: no audio files and no
 * requests. Ambient beds sit at places in the district and pan with the view;
 * one-shots cover footsteps, dialogs and everything you can strike, stoke or
 * cut. Audio starts on the first gesture (autoplay rules); mute is remembered.
 */

import type { InteractKind } from "./world/build";
import { CAVE, groundY, BRIDGE, CANAL, LANDMARKS, POND, ZONE_BY_ID, zoneAt, type GroundKind, type Pt, type Rect, type ZoneId } from "./world/map";

const STORE_KEY = "ronin-sound";
/** Ambient beds are re-mixed at this rate, not every frame. */
const MIX_INTERVAL = 1 / 15;
const GESTURES = ["pointerdown", "keydown", "touchend"] as const;
const WIND_LEVEL = 0.12;

type Surface = GroundKind | "wood";
/** One partial of a struck sound: frequency ratio, amplitude, seconds to silence. */
type Partial3 = readonly [number, number, number];

const BELL: Partial3[] = [[1, 1, 1.6], [2.76, 0.3, 0.7], [5.4, 0.1, 0.35]];
const TEMPLE: Partial3[] = [[1, 1, 3.4], [1.004, 0.6, 3.2], [2.0, 0.35, 2.2], [2.76, 0.22, 1.4], [5.4, 0.07, 0.6]];
const FURIN: Partial3[] = [[1, 1, 2.4], [2.32, 0.35, 1.3], [4.25, 0.12, 0.6]];
const GONG: Partial3[] = [
  [1, 0.5, 6.5],
  [1.008, 0.35, 6],
  [1.52, 0.22, 4.6],
  [2.03, 0.2, 3.6],
  [2.61, 0.14, 2.8],
  [3.14, 0.11, 2.2],
  [3.92, 0.08, 1.6],
  [4.77, 0.06, 1.2],
  [5.63, 0.04, 0.9],
];
const ANVIL: Partial3[] = [[1, 0.5, 1.5], [2.37, 0.3, 1.0], [3.91, 0.2, 0.65], [5.43, 0.12, 0.42], [7.2, 0.08, 0.28]];
const BLADE: Partial3[] = [[1, 1, 1.3], [1.48, 0.5, 0.9], [2.31, 0.3, 0.6]];
const GRATE: Partial3[] = [[1, 1, 0.14], [2.17, 0.6, 0.09], [3.51, 0.35, 0.05]];
const FURIN_NOTES = [1318.51, 1567.98, 1760, 2093, 2349.32];
/** Miyako-bushi on E over two octaves, for the welcome theme's koto. */
const THEME_SCALE = [164.81, 174.61, 220, 246.94, 261.63, 329.63, 349.23, 440, 493.88, 523.25, 659.26];
/** The welcome theme moves on this pulse (ms); the heartbeat drum lands every eighth. */
const THEME_PULSE = 450;

interface Theme {
  bus: GainNode;
  nodes: AudioScheduledSourceNode[];
  timer: number;
  tick: number;
  note: number;
  phrase: number;
  phraseLen: number;
  rest: number;
}

/** Two or three koto notes from the miyako-bushi scale on E, one phrase per zone. */
const ZONE_NOTES: Record<ZoneId, readonly number[]> = {
  dojo: [329.63, 493.88],
  crossroads: [440, 659.26],
  arena: [246.94, 329.63, 493.88],
  shrine: [349.23, 523.25],
  archive: [493.88, 659.26],
  forge: [220, 329.63],
  cave: [164.81, 246.94, 349.23],
};

interface Bed {
  rect: Rect;
  radius: number;
  level: number;
  /** Fraction still heard from inside the dojo. */
  indoor: number;
  /** Share still heard down in the cave. */
  underground: number;
  gain: GainNode;
  pan: StereoPannerNode;
}

interface Voice {
  /** Delay from now, seconds. */
  at?: number;
  gain: number;
  attack?: number;
  decay: number;
  /** Reverb send, 0..1. */
  send?: number;
  /** World position: pans with the view and fades out by `range` metres. */
  from?: Pt;
  range?: number;
  /** Where it plays (default: the effects bus); the welcome theme routes its own notes so they fade with it. */
  out?: AudioNode;
}

interface Envelope {
  g: GainNode;
  t: number;
  end: number;
  level: number;
}

const noop = (): void => {};
const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));
const rand = (lo: number, hi: number): number => lo + Math.random() * (hi - lo);
const point = (p: Pt): Rect => ({ x0: p.x, z0: p.z, x1: p.x, z1: p.z });
const inRect = (r: Rect, x: number, z: number): boolean => x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1;

function chain(...nodes: AudioNode[]): void {
  for (let i = 0; i < nodes.length - 1; i++) nodes[i].connect(nodes[i + 1]);
}

function surfaceAt(x: number, z: number): Surface {
  const zone = zoneAt(x, z);
  if (zone) return zone.ground;
  return inRect(BRIDGE, x, z) ? "wood" : "paving";
}

function readStored(): string | null {
  try {
    return localStorage.getItem(STORE_KEY);
  } catch {
    return null;
  }
}

function store(on: boolean): void {
  try {
    localStorage.setItem(STORE_KEY, on ? "on" : "off");
  } catch {
    /* storage blocked: the setting lasts this visit only */
  }
}

function createContext(): AudioContext | null {
  const AC: typeof AudioContext | undefined = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AC) return null;
  try {
    return new AC({ latencyHint: "interactive" });
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
//  Buffers, generated once when audio starts
// ---------------------------------------------------------------------------

/** A mono loop with its seam crossfaded, so brown noise does not click each pass. */
function loopBuffer(ctx: BaseAudioContext, seconds: number, gen: (n: number) => Float32Array): AudioBuffer {
  const len = Math.floor(ctx.sampleRate * seconds);
  const fade = Math.floor(ctx.sampleRate * 0.05);
  const raw = gen(len + fade);
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const d = buf.getChannelData(0);
  d.set(raw.subarray(0, len));
  for (let i = 0; i < fade; i++) {
    const w = i / fade;
    d[i] = raw[i] * w + raw[len + i] * (1 - w);
  }
  return buf;
}

function whiteNoise(n: number): Float32Array {
  const d = new Float32Array(n);
  for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
  return d;
}

function brownNoise(n: number): Float32Array {
  const d = new Float32Array(n);
  let last = 0;
  for (let i = 0; i < n; i++) {
    last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02;
    d[i] = last * 3.5;
  }
  return d;
}

/** Sparse decaying pops: embers bursting in a fire. */
function crackleNoise(n: number, rate: number): Float32Array {
  const d = new Float32Array(n);
  let i = 0;
  while (i < n) {
    i += Math.floor(rate * rand(0.004, 0.09));
    const len = Math.floor(rate * rand(0.0008, 0.005));
    const amp = Math.random() ** 2;
    for (let k = 0; k < len && i + k < n; k++) d[i + k] = (Math.random() * 2 - 1) * amp * (1 - k / len);
  }
  return d;
}

/** Stereo reverb tail that darkens as it decays. */
function impulse(ctx: BaseAudioContext, seconds: number): AudioBuffer {
  const len = Math.floor(ctx.sampleRate * seconds);
  const buf = ctx.createBuffer(2, len, ctx.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch);
    let lp = 0;
    for (let i = 0; i < len; i++) {
      const u = i / len;
      lp += (Math.random() * 2 - 1 - lp) * (0.6 - 0.45 * u);
      d[i] = lp * (1 - u) ** 3.2;
    }
  }
  return buf;
}

/** Karplus-Strong pluck: a soft koto-like string. */
function pluck(ctx: BaseAudioContext, freq: number): AudioBuffer {
  const rate = ctx.sampleRate;
  const len = Math.floor(rate * 2.2);
  const buf = ctx.createBuffer(1, len, rate);
  const d = buf.getChannelData(0);
  const period = Math.max(2, Math.round(rate / freq));
  const ring = new Float32Array(period);
  let prev = 0;
  for (let i = 0; i < period; i++) {
    prev = prev * 0.5 + (Math.random() * 2 - 1) * 0.5;
    ring[i] = prev;
  }
  let peak = 0;
  for (let i = 0, k = 0; i < len; i++) {
    const next = k + 1 === period ? 0 : k + 1;
    const v = ring[k];
    ring[k] = (v + ring[next]) * 0.4985;
    d[i] = v;
    peak = Math.max(peak, Math.abs(v));
    k = next;
  }
  const fade = Math.floor(rate * 0.3);
  for (let i = 0; i < len; i++) {
    d[i] /= peak || 1;
    if (i > len - fade) d[i] *= (len - i) / fade;
  }
  return buf;
}

// ---------------------------------------------------------------------------
//  The sound engine
// ---------------------------------------------------------------------------

export class Sfx {
  /** Sounds played, by name (diagnostics and tests). */
  readonly played: Record<string, number> = {};

  private ctx: BaseAudioContext | null = null;
  private master!: GainNode;
  private bus!: GainNode;
  private ambience!: GainNode;
  private verb!: ConvolverNode;
  private white!: AudioBuffer;
  /** Built a moment after audio starts (with the ambient beds), so the first gesture does not stall. */
  private brown: AudioBuffer | null = null;
  private crackle: AudioBuffer | null = null;
  private readonly deferred: number[] = [];
  private readonly plucks = new Map<number, AudioBuffer>();
  private readonly beds: Bed[] = [];
  private muted: boolean;
  private suspendTimer = 0;
  private mixClock = 0;
  private lastHover = 0;
  private readonly listener = { x: 0, z: 0, yaw: 0 };
  private readonly timers = { canal: 1, pond: 2, furin: 1, cat: 4, birds: 2 };
  private wind: Bed | null = null;
  private theme: Theme | null = null;
  /** Rushing air during the drop from the sky (cut off on touchdown). */
  private fall: { g: GainNode; nodes: AudioScheduledSourceNode[] } | null = null;
  /** False for a context made by tryStart before any gesture. */
  private bornInGesture = false;

  /** Pass a context (e.g. an OfflineAudioContext) to render straight away; otherwise audio starts on the first gesture. */
  constructor(opts: { context?: BaseAudioContext } = {}) {
    if (opts.context) {
      this.muted = false;
      this.attach(opts.context);
      return;
    }
    this.muted = readStored() === "off";
    for (const type of GESTURES) window.addEventListener(type, this.unlock, true);
    document.addEventListener("visibilitychange", this.onVisibility);
  }

  get on(): boolean {
    return !this.muted;
  }

  /** True once the audio context is running (a gesture has unlocked it and sound is on). */
  get running(): boolean {
    return this.ctx instanceof AudioContext && this.ctx.state === "running";
  }

  /**
   * Start audio without waiting for a gesture. Some browsers allow it (a site
   * you visit often, for one); most keep it suspended until the first click,
   * tap or key. Resolves true if sound is playing.
   */
  async tryStart(): Promise<boolean> {
    if (this.muted) return false;
    if (!this.ctx) {
      const c = createContext();
      if (!c) return false;
      this.attach(c);
    }
    const c = this.ctx;
    if (!(c instanceof AudioContext)) return false;
    if (c.state === "running") return true;
    const timeout = new Promise<boolean>((resolve) => window.setTimeout(() => resolve(false), 250));
    const resumed = c.resume().then(
      () => c.state === "running",
      () => false,
    );
    return Promise.race([resumed, timeout]);
  }

  get themePlaying(): boolean {
    return this.theme !== null;
  }

  /** Fade world SFX (ambient beds + one-shots) to silence; the ambient music keeps playing. */
  muteWorld(): void {
    const c = this.ctx;
    if (!c) return;
    this.ambience.gain.setTargetAtTime(0, c.currentTime, 0.3);
    this.bus.gain.setTargetAtTime(0, c.currentTime, 0.3);
  }

  /** Restore world SFX levels. */
  unmuteWorld(): void {
    const c = this.ctx;
    if (!c) return;
    this.ambience.gain.setTargetAtTime(0.5, c.currentTime, 0.15);
    this.bus.gain.setTargetAtTime(1, c.currentTime, 0.15);
  }

  setOn(on: boolean): void {
    this.muted = !on;
    store(on);
    const c = this.ctx;
    if (!c) return;
    window.clearTimeout(this.suspendTimer);
    this.master.gain.setTargetAtTime(on ? 1 : 0, c.currentTime, 0.04);
    if (!(c instanceof AudioContext)) return;
    if (on) c.resume().catch(noop);
    else this.suspendTimer = window.setTimeout(() => this.muted && c.suspend().catch(noop), 250);
  }

  toggle(): boolean {
    this.setOn(this.muted);
    return !this.muted;
  }

  private unlock = (): void => {
    // A context made before any gesture (tryStart) can stay suspended for good
    // in some browsers even after one; swap it for a fresh one made in this gesture.
    if (this.ctx instanceof AudioContext && !this.bornInGesture && !this.muted && this.ctx.state !== "running") this.detach();
    if (!this.ctx) {
      const c = createContext();
      if (!c) {
        this.unbind();
        return;
      }
      this.bornInGesture = true;
      this.attach(c);
    }
    const c = this.ctx;
    if (c instanceof AudioContext && !this.muted && c.state !== "running" && document.visibilityState === "visible") c.resume().catch(noop);
  };

  private onVisibility = (): void => {
    const c = this.ctx;
    if (!(c instanceof AudioContext)) return;
    if (document.visibilityState === "hidden") c.suspend().catch(noop);
    else if (!this.muted) c.resume().catch(noop);
  };

  /** Drop the context and everything built on it, so a fresh one can be attached. */
  private detach(): void {
    for (const id of this.deferred) window.clearTimeout(id);
    this.deferred.length = 0;
    if (this.theme) window.clearTimeout(this.theme.timer);
    this.theme = null;
    if (this.ambient) window.clearTimeout(this.ambient.timer);
    this.ambient = null;
    this.beds.length = 0;
    this.wind = null;
    this.brown = null;
    this.crackle = null;
    this.plucks.clear();
    if (this.ctx instanceof AudioContext) this.ctx.close().catch(noop);
    this.ctx = null;
  }

  private unbind(): void {
    for (const type of GESTURES) window.removeEventListener(type, this.unlock, true);
    document.removeEventListener("visibilitychange", this.onVisibility);
  }

  private attach(c: BaseAudioContext): void {
    this.ctx = c;
    // Only the short white-noise loop the one-shots need is made inside the
    // gesture; the beds' noise and the reverb tail follow in later tasks.
    this.white = loopBuffer(c, 1, whiteNoise);

    this.master = c.createGain();
    this.master.gain.value = this.muted ? 0 : 1;
    const comp = c.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.knee.value = 10;
    comp.ratio.value = 3.5;
    comp.attack.value = 0.003;
    comp.release.value = 0.2;
    chain(this.master, comp, c.destination);

    this.bus = c.createGain();
    this.bus.connect(this.master);
    this.verb = c.createConvolver();
    const wet = c.createGain();
    wet.gain.value = 0.5;
    chain(this.verb, wet, this.master);
    this.ambience = c.createGain();
    this.ambience.gain.value = 0.5;
    this.ambience.connect(this.master);
    this.later(() => {
      this.brown = loopBuffer(c, 2, brownNoise);
      this.crackle = loopBuffer(c, 3, (n) => crackleNoise(n, c.sampleRate));
      this.buildBeds();
    });
    this.later(() => {
      this.verb.buffer = impulse(c, 1.6);
    });
    if (this.muted && c instanceof AudioContext) c.suspend().catch(noop);
  }

  /** Run in a later task for live audio; at once for an offline render. */
  private later(fn: () => void): void {
    if (this.ctx instanceof AudioContext) this.deferred.push(window.setTimeout(fn, 0));
    else fn();
  }

  // -------------------------------------------------------------------------
  //  Ambient beds
  // -------------------------------------------------------------------------

  private bed(rect: Rect, radius: number, level: number, indoor: number, underground = 0): Bed {
    const c = this.ctx!;
    const gain = c.createGain();
    gain.gain.value = 0;
    const pan = c.createStereoPanner();
    chain(gain, pan, this.ambience);
    const b = { rect, radius, level, indoor, underground, gain, pan };
    this.beds.push(b);
    return b;
  }

  private buildBeds(): void {
    const c = this.ctx!;
    const brown = this.brown!;
    const crackle = this.crackle!;
    const gain = (v: number): GainNode => {
      const g = c.createGain();
      g.gain.value = v;
      return g;
    };
    const filter = (type: BiquadFilterType, freq: number, q = 0.7): BiquadFilterNode => {
      const f = c.createBiquadFilter();
      f.type = type;
      f.frequency.value = freq;
      f.Q.value = q;
      return f;
    };
    const lfo = (param: AudioParam, rate: number, depth: number): void => {
      const o = c.createOscillator();
      o.frequency.value = rate;
      o.connect(gain(depth)).connect(param);
      o.start();
    };
    const loop = (buf: AudioBuffer, rate = 1): AudioBufferSourceNode => {
      const s = c.createBufferSource();
      s.buffer = buf;
      s.loop = true;
      s.playbackRate.value = rate;
      s.start(0, Math.random() * buf.duration);
      return s;
    };
    const osc = (type: OscillatorType, freq: number): OscillatorNode => {
      const o = c.createOscillator();
      o.type = type;
      o.frequency.value = freq;
      o.start();
      return o;
    };

    // Night wind over the roofs, everywhere; muffled inside the dojo.
    const wind = this.bed({ x0: -99, z0: -99, x1: 99, z1: 99 }, 1, WIND_LEVEL, 0.3);
    this.wind = wind;
    const wf = filter("lowpass", 380, 0.4);
    lfo(wf.frequency, 0.05, 160);
    const wg = gain(0.75);
    lfo(wg.gain, 0.09, 0.3);
    chain(loop(brown), wf, wg, wind.gain);
    const gust = filter("bandpass", 850, 0.7);
    lfo(gust.frequency, 0.037, 350);
    const gg = gain(0.05);
    lfo(gg.gain, 0.07, 0.04);
    chain(loop(this.white), gust, gg, wind.gain);

    // Canal water under the bridge.
    const canal = this.bed(CANAL, 13, 0.3, 0.2);
    const cf = filter("bandpass", 650, 0.7);
    lfo(cf.frequency, 0.29, 200);
    const cg = gain(0.5);
    lfo(cg.gain, 0.41, 0.2);
    chain(loop(this.white), cf, cg, canal.gain);
    chain(loop(brown, 1.3), filter("lowpass", 420), gain(0.6), canal.gain);

    // Forge furnace: roar and crackle.
    const furnace = this.bed(point(LANDMARKS.furnace), 18, 0.4, 0.15);
    const rg = gain(0.9);
    lfo(rg.gain, 0.8, 0.2);
    lfo(rg.gain, 0.31, 0.15);
    chain(loop(brown, 0.8), filter("lowpass", 200, 0.5), rg, furnace.gain);
    chain(loop(crackle, 0.8), filter("bandpass", 2000, 0.7), gain(0.8), furnace.gain);

    // Arena braziers.
    for (const b of LANDMARKS.braziers) {
      const bed = this.bed(point(b), 9, 0.28, 0.2);
      chain(loop(crackle, rand(0.95, 1.15)), filter("highpass", 900), gain(0.8), bed.gain);
      chain(loop(brown, 1.1), filter("lowpass", 260, 0.5), gain(0.35), bed.gain);
    }

    // Server racks along the archive's east wall: mains hum and fans.
    const archive = this.bed({ x0: 40, z0: -11, x1: 44, z1: 5 }, 16, 0.035, 0);
    const hum = filter("lowpass", 320);
    osc("sawtooth", 50).connect(hum);
    osc("sawtooth", 100.4).connect(hum);
    hum.connect(archive.gain);
    chain(loop(this.white), filter("bandpass", 5200, 0.9), gain(0.25), archive.gain);

    // Vending machine compressor at the crossroads.
    const vend = this.bed(point(LANDMARKS.vending), 5, 0.05, 0);
    osc("sine", 120).connect(vend.gain);
    chain(osc("triangle", 240.6), gain(0.2), vend.gain);

    // The cave: a low drone, with a thin shimmer from the chests over it.
    const cave = this.bed({ x0: 31.5, z0: 14, x1: 44, z1: 32 }, 8, 0.045, 0, 1);
    const drone = filter("lowpass", 300);
    osc("sine", 55).connect(drone);
    osc("sine", 55.35).connect(drone);
    osc("triangle", 82.4).connect(drone);
    drone.connect(cave.gain);
    for (const [f, rate] of [[1318.5, 0.13], [1976, 0.19], [2637, 0.23]]) {
      const g = gain(0.03);
      lfo(g.gain, rate, 0.03);
      chain(osc("sine", f), g, cave.gain);
    }
  }

  private mixBeds(): void {
    const c = this.ctx!;
    const { x, z } = this.listener;
    const indoor = inRect(ZONE_BY_ID.dojo.rect, x, z);
    // The street fades out on the way down the cave steps, and the cave fades in.
    const depth = groundY(x, z) / CAVE.floorY;
    for (const b of this.beds) {
      const dx = clamp(x, b.rect.x0, b.rect.x1) - x;
      const dz = clamp(z, b.rect.z0, b.rect.z1) - z;
      const d = Math.hypot(dx, dz);
      let g = d >= b.radius ? 0 : b.level * (1 - d / b.radius) ** 2;
      if (indoor) g *= b.indoor;
      g *= 1 + (b.underground - 1) * depth;
      if (b.underground) g *= depth;
      b.gain.gain.setTargetAtTime(g, c.currentTime, 0.2);
      b.pan.pan.setTargetAtTime(this.panFor(dx, dz, d), c.currentTime, 0.1);
    }
  }

  /** Stereo position of something dx, dz away: right of the view is positive. */
  private panFor(dx: number, dz: number, d: number): number {
    if (d < 0.5) return 0;
    const yaw = this.listener.yaw;
    return clamp(((-dx * Math.cos(yaw) + dz * Math.sin(yaw)) / d) * 0.8 * Math.min(1, d / 3), -1, 1);
  }

  /** Gain and pan of a sound at `p` heard from the player. */
  private place(p: Pt, range: number): { gain: number; pan: number } {
    const dx = p.x - this.listener.x;
    const dz = p.z - this.listener.z;
    const d = Math.hypot(dx, dz);
    return { gain: d >= range ? 0 : (1 - d / range) ** 2, pan: this.panFor(dx, dz, d) };
  }

  /** Follow the player: re-mix the beds and drop in water, wind bells, birds by day and the odd meow. */
  update(x: number, z: number, yaw: number, dt: number, daylight: number, cat?: Pt): void {
    const c = this.ctx;
    if (!c || this.muted || (c instanceof AudioContext && c.state !== "running")) return;
    this.listener.x = x;
    this.listener.z = z;
    this.listener.yaw = yaw;
    // The wind drops a little by day.
    if (this.wind) this.wind.level = WIND_LEVEL * (1 - 0.4 * daylight);
    this.mixClock -= dt;
    if (this.mixClock <= 0) {
      this.mixClock = MIX_INTERVAL;
      this.mixBeds();
    }
    const t = this.timers;
    t.canal -= dt;
    t.pond -= dt;
    t.furin -= dt;
    t.cat -= dt;
    t.birds -= dt;
    if (t.birds <= 0) {
      t.birds = rand(1.8, 5.5);
      if (daylight > 0.4) {
        // Somewhere on the rooftops around you; faint from inside the dojo.
        const a = rand(0, Math.PI * 2);
        const r = rand(10, 22);
        const indoor = inRect(ZONE_BY_ID.dojo.rect, x, z) || groundY(x, z) < -1 ? 0.3 : 1;
        this.birds({ x: x + Math.cos(a) * r, z: z + Math.sin(a) * r }, daylight * indoor);
      }
    }
    if (t.canal <= 0) {
      t.canal = rand(0.12, 0.45);
      const p = { x: clamp(x + rand(-4, 4), CANAL.x0, CANAL.x1), z: rand(CANAL.z0, CANAL.z1) };
      if (this.place(p, 12).gain > 0) this.bubble(p, 12, rand(0.03, 0.07));
    }
    if (t.pond <= 0) {
      t.pond = rand(1.6, 4.5);
      const p = { x: POND.x + rand(-2.4, 2.4), z: POND.z + rand(-1.8, 1.8) };
      if (this.place(p, 11).gain > 0) {
        this.bubble(p, 11, 0.08);
        this.hiss({ from: p, range: 11, at: 0.01, filter: "bandpass", freq: 3000, q: 1.5, gain: 0.03, decay: 0.05, send: 0.1 });
      }
    }
    if (t.furin <= 0) {
      t.furin = rand(2.5, 7);
      const s = LANDMARKS.shrineAltar;
      const p = { x: s.x + rand(-6, 6), z: s.z + rand(-6, 6) };
      if (this.place(p, 18).gain > 0) this.bell({ from: p, range: 18, freq: FURIN_NOTES[Math.floor(Math.random() * FURIN_NOTES.length)], gain: 0.04, partials: FURIN, send: 0.5 });
    }
    if (cat && t.cat <= 0 && Math.hypot(cat.x - x, cat.z - z) < 2.6) {
      t.cat = rand(14, 26);
      this.meow({ x: cat.x, z: cat.z });
    }
  }

  // -------------------------------------------------------------------------
  //  Voices
  // -------------------------------------------------------------------------

  /** Count a sound and say whether it can play. */
  private ready(name: string): boolean {
    if (!this.ctx || this.muted) return false;
    this.played[name] = (this.played[name] ?? 0) + 1;
    return true;
  }

  /** Envelope for one sound: rises over `attack`, dies over `decay`, routed to the mix. */
  private voice(o: Voice): Envelope | null {
    const c = this.ctx!;
    let level = o.gain;
    let pan = 0;
    if (o.from) {
      const s = this.place(o.from, o.range ?? 24);
      level *= s.gain;
      pan = s.pan;
    }
    if (level < 0.0005) return null;
    const t = c.currentTime + 0.005 + (o.at ?? 0);
    const a = o.attack ?? 0.003;
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(level, t + a);
    g.gain.exponentialRampToValueAtTime(0.0001, t + a + o.decay);
    let out: AudioNode = g;
    if (pan) {
      const p = c.createStereoPanner();
      p.pan.value = pan;
      out = g.connect(p);
    }
    out.connect(o.out ?? this.bus);
    if (o.send) {
      const s = c.createGain();
      s.gain.value = o.send;
      chain(out, s, this.verb);
    }
    return { g, t, end: t + a + o.decay + 0.02, level };
  }

  private tone(o: Voice & { freq: number; to?: number; glide?: number; type?: OscillatorType }): void {
    const v = this.voice(o);
    if (!v) return;
    const osc = this.ctx!.createOscillator();
    osc.type = o.type ?? "sine";
    osc.frequency.setValueAtTime(o.freq, v.t);
    if (o.to) osc.frequency.exponentialRampToValueAtTime(o.to, v.t + (o.glide ?? o.decay));
    osc.connect(v.g);
    osc.start(v.t);
    osc.stop(v.end);
  }

  private hiss(o: Voice & { filter: BiquadFilterType; freq: number; to?: number; sweep?: number; q?: number; noise?: "white" | "brown" }): void {
    const v = this.voice(o);
    if (!v) return;
    const c = this.ctx!;
    const buf = o.noise === "brown" && this.brown ? this.brown : this.white;
    const src = c.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    const f = c.createBiquadFilter();
    f.type = o.filter;
    f.Q.value = o.q ?? 0.8;
    f.frequency.setValueAtTime(o.freq, v.t);
    if (o.to) f.frequency.exponentialRampToValueAtTime(o.to, v.t + (o.sweep ?? o.decay));
    chain(src, f, v.g);
    src.start(v.t, Math.random() * buf.duration);
    src.stop(v.end);
  }

  /** A struck, ringing thing: one decaying sine per partial. `bend` starts each partial sharp and lets it settle. */
  private bell(o: Omit<Voice, "decay"> & { freq: number; partials: readonly Partial3[]; bend?: number }): void {
    for (const [ratio, amp, decay] of o.partials) {
      const f = o.freq * ratio;
      this.tone({ ...o, freq: o.bend ? f * o.bend : f, to: o.bend ? f : undefined, glide: 0.6, gain: o.gain * amp, decay });
    }
  }

  private chime(notes: readonly number[], gain: number, at = 0): void {
    notes.forEach((f, i) => this.bell({ at: at + i * 0.075, freq: f, gain, partials: BELL, send: 0.35 }));
  }

  private koto(freq: number, at: number, gain: number, out?: AudioNode): void {
    const c = this.ctx!;
    const key = Math.round(freq);
    let buf = this.plucks.get(key);
    if (!buf) {
      buf = pluck(c, freq);
      this.plucks.set(key, buf);
    }
    const v = this.voice({ at, gain, attack: 0.002, decay: 2.6, send: 0.35, out });
    if (!v) return;
    const src = c.createBufferSource();
    src.buffer = buf;
    const lp = c.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.value = 3200;
    chain(src, lp, v.g);
    src.start(v.t);
    src.stop(v.end);
  }

  private bubble(p: Pt, range: number, gain: number): void {
    const f = rand(500, 1300);
    this.tone({ from: p, range, freq: f, to: f * rand(1.6, 2.4), glide: 0.04, gain, attack: 0.002, decay: rand(0.03, 0.07), send: 0.1 });
  }

  /** A bird's phrase: two to five quick chirps sliding up (or down). */
  private birds(p: Pt, level: number): void {
    this.played.birds = (this.played.birds ?? 0) + 1;
    const n = 2 + Math.floor(Math.random() * 4);
    const base = rand(2600, 4000);
    const up = Math.random() < 0.6;
    let at = 0;
    for (let i = 0; i < n; i++) {
      const f = base * rand(0.92, 1.1);
      this.tone({ from: p, range: 32, at, freq: up ? f : f * 1.4, to: up ? f * 1.45 : f, glide: 0.045, gain: rand(0.05, 0.08) * level, attack: 0.004, decay: 0.05, send: 0.3 });
      at += rand(0.07, 0.14);
    }
  }

  private meow(p: Pt): void {
    this.played.meow = (this.played.meow ?? 0) + 1;
    const v = this.voice({ from: p, range: 10, gain: 0.2, attack: 0.06, decay: 0.55, send: 0.2 });
    if (!v) return;
    const c = this.ctx!;
    const t = v.t;
    // Hold the cry, then let it fall away (the default envelope dies too soon).
    v.g.gain.cancelScheduledValues(t);
    v.g.gain.setValueAtTime(0.0001, t);
    v.g.gain.linearRampToValueAtTime(v.level, t + 0.06);
    v.g.gain.setValueAtTime(v.level, t + 0.32);
    v.g.gain.linearRampToValueAtTime(0.0001, t + 0.6);
    const k = rand(0.9, 1.15);
    const osc = c.createOscillator();
    osc.type = "sawtooth";
    osc.frequency.setValueAtTime(470 * k, t);
    osc.frequency.linearRampToValueAtTime(720 * k, t + 0.17);
    osc.frequency.linearRampToValueAtTime(520 * k, t + 0.58);
    const vib = c.createOscillator();
    vib.frequency.value = 6;
    const depth = c.createGain();
    depth.gain.value = 10;
    vib.connect(depth).connect(osc.frequency);
    // Two formants sliding from "ee" through "ah" to "oo".
    for (const [q, a, b, e] of [
      [5, 450, 1000, 600],
      [7, 2300, 1500, 900],
    ]) {
      const f = c.createBiquadFilter();
      f.type = "bandpass";
      f.Q.value = q;
      f.frequency.setValueAtTime(a, t);
      f.frequency.linearRampToValueAtTime(b, t + 0.2);
      f.frequency.linearRampToValueAtTime(e, t + 0.58);
      chain(osc, f, v.g);
    }
    osc.start(t);
    vib.start(t);
    osc.stop(t + 0.62);
    vib.stop(t + 0.62);
  }

  // -------------------------------------------------------------------------
  //  Sounds
  // -------------------------------------------------------------------------

  /** One footfall at x, z; the ground decides the sound. */
  step(x: number, z: number): void {
    const surface = surfaceAt(x, z);
    if (!this.ready(`step:${surface}`)) return;
    const v = rand(0.8, 1.1);
    const p = rand(0.9, 1.1);
    switch (surface) {
      case "tatami":
        this.hiss({ filter: "lowpass", freq: 650 * p, gain: 0.16 * v, attack: 0.006, decay: 0.08, send: 0.12 });
        this.tone({ freq: 85 * p, to: 60, gain: 0.14 * v, decay: 0.07, send: 0.12 });
        break;
      case "gravel":
        for (let i = 0; i < 6; i++) this.hiss({ at: i * 0.011 + rand(0, 0.008), filter: "bandpass", freq: rand(1800, 4200) * p, q: 1.4, gain: rand(0.06, 0.18) * v, decay: rand(0.012, 0.03) });
        this.hiss({ filter: "lowpass", freq: 500, gain: 0.12 * v, decay: 0.05 });
        break;
      case "grid":
        this.hiss({ filter: "bandpass", freq: 2600 * p, q: 1.8, gain: 0.1 * v, decay: 0.035 });
        this.bell({ freq: 640 * p, gain: 0.05 * v, partials: GRATE, send: 0.1 });
        this.tone({ freq: 95 * p, to: 70, gain: 0.1 * v, decay: 0.06 });
        break;
      case "wood":
        this.tone({ freq: 160 * p, to: 110, type: "triangle", gain: 0.12 * v, decay: 0.09 });
        this.hiss({ filter: "bandpass", freq: 600 * p, q: 1.5, gain: 0.07 * v, decay: 0.05 });
        break;
      case "scorched":
        this.hiss({ filter: "lowpass", freq: 1100 * p, gain: 0.24 * v, decay: 0.06 });
        for (let i = 0; i < 3; i++) this.hiss({ at: rand(0, 0.03), filter: "bandpass", freq: rand(1400, 2400), q: 1.2, gain: rand(0.05, 0.11) * v, decay: 0.02 });
        break;
      case "cracked":
        this.hiss({ filter: "bandpass", freq: 1250 * p, q: 1, gain: 0.14 * v, decay: 0.055 });
        this.hiss({ at: rand(0.01, 0.03), filter: "bandpass", freq: rand(2400, 3200), q: 1.5, gain: 0.05 * v, decay: 0.02 });
        this.tone({ freq: 90 * p, to: 65, gain: 0.08 * v, decay: 0.05 });
        break;
      default:
        // Wet stone: a tap and a small splash.
        this.hiss({ filter: "bandpass", freq: 1600 * p, q: 1.3, gain: 0.13 * v, decay: 0.045 });
        this.hiss({ at: 0.006, filter: "highpass", freq: 3800, gain: 0.04 * v, attack: 0.008, decay: 0.07 });
        this.tone({ freq: 100 * p, to: 70, gain: 0.09 * v, decay: 0.05 });
    }
  }

  zone(id: ZoneId): void {
    if (!this.ready("zone")) return;
    ZONE_NOTES[id].forEach((f, i) => this.koto(f, i * 0.12, 0.12 - i * 0.02));
  }

  /** The crosshair found something to use. */
  hover(): void {
    const now = performance.now();
    if (now - this.lastHover < 90) return;
    if (!this.ready("hover")) return;
    this.lastHover = now;
    this.tone({ freq: 2300, gain: 0.022, decay: 0.03 });
  }

  /** A button or link in a dialog. */
  tick(): void {
    if (!this.ready("tick")) return;
    this.tone({ freq: 1700, gain: 0.04, decay: 0.035 });
    this.hiss({ filter: "highpass", freq: 5000, gain: 0.025, decay: 0.012 });
  }

  close(): void {
    if (!this.ready("close")) return;
    this.tone({ freq: 587.33, to: 440, glide: 0.12, gain: 0.05, attack: 0.004, decay: 0.22, send: 0.2 });
    this.hiss({ filter: "bandpass", freq: 2400, to: 900, q: 0.8, gain: 0.03, attack: 0.02, decay: 0.12 });
  }

  index(): void {
    if (!this.ready("index")) return;
    this.chime([783.99, 1174.66], 0.05);
  }

  /** The sound of a dialog opening, by what it shows. */
  open(action: InteractKind): void {
    switch (action.kind) {
      case "operator":
        return this.holo();
      case "scoreboard":
        return this.board();
      case "blades":
        return action.index === undefined ? this.templeBell() : this.draw();
      case "scrolls":
        return action.index === undefined ? this.terminal() : this.rustle();
      case "forge":
        return this.clang();
      case "chests":
        return this.chest(action.index !== undefined);
      case "informant":
        return this.informant();
      case "path":
        return this.rustle();
      case "category":
        return this.flap();
      case "directions":
        return this.signpost();
      default:
        // The cut, the gong and the braziers make their own sounds.
        return;
    }
  }

  private holo(): void {
    if (!this.ready("holo")) return;
    for (const f of [320, 323.5]) this.tone({ freq: f, to: 1280, glide: 0.32, type: "triangle", gain: 0.035, attack: 0.04, decay: 0.38, send: 0.3 });
    this.chime([1318.51, 1975.53], 0.035, 0.28);
  }

  /** Scoreboard: blips that climb with the count-up, then a chime. */
  private board(): void {
    if (!this.ready("board")) return;
    for (let i = 0; i < 9; i++) this.tone({ at: i * 0.07, freq: 520 * 2 ** (i / 9), type: "square", gain: 0.018, decay: 0.035 });
    this.chime([880, 1318.51], 0.045, 0.66);
  }

  private terminal(): void {
    if (!this.ready("terminal")) return;
    [1320, 1760, 2093].forEach((f, i) => this.tone({ at: i * 0.06, freq: f, type: "square", gain: 0.016, decay: 0.04 }));
    this.chime([659.26, 987.77], 0.04, 0.2);
  }

  private templeBell(): void {
    if (!this.ready("temple")) return;
    this.bell({ freq: 293.66, gain: 0.065, partials: TEMPLE, send: 0.5 });
  }

  /** A katana leaving its saya: a rising scrape, then the blade rings. */
  private draw(): void {
    if (!this.ready("draw")) return;
    this.hiss({ filter: "bandpass", freq: 2200, to: 7200, sweep: 0.4, q: 2.5, gain: 0.09, attack: 0.06, decay: 0.38, send: 0.2 });
    this.hiss({ at: 0.02, filter: "highpass", freq: 6000, gain: 0.03, attack: 0.1, decay: 0.3 });
    this.bell({ at: 0.4, freq: 2793 * rand(0.98, 1.02), gain: 0.045, partials: BLADE, send: 0.4 });
  }

  /** Paper unrolling, then the roller taps. */
  private rustle(): void {
    if (!this.ready("rustle")) return;
    this.hiss({ filter: "bandpass", freq: 3200, q: 0.6, gain: 0.035, attack: 0.12, decay: 0.42 });
    for (let i = 0; i < 10; i++) this.hiss({ at: rand(0, 0.5), filter: "bandpass", freq: rand(2200, 5200), q: 1.1, gain: rand(0.03, 0.08), attack: 0.004, decay: rand(0.02, 0.06) });
    this.tone({ at: 0.56, freq: 760, type: "triangle", gain: 0.05, decay: 0.05, send: 0.15 });
  }

  private clang(): void {
    if (!this.ready("clang")) return;
    this.hiss({ filter: "highpass", freq: 2500, gain: 0.12, decay: 0.02 });
    this.bell({ freq: 720 * rand(0.98, 1.02), gain: 0.11, partials: ANVIL, send: 0.4 });
  }

  /** A chest: the latch, a creaking lid, then the light getting out. Without `lid`, only the light. */
  private chest(lid: boolean): void {
    if (!this.ready("chest")) return;
    if (lid) {
      this.tone({ freq: 190, to: 110, type: "triangle", gain: 0.13, decay: 0.07, send: 0.2 });
      for (let i = 0; i < 7; i++) this.tone({ at: 0.08 + i * 0.045, freq: 240 + i * 22, to: 220 + i * 26, type: "sawtooth", gain: 0.012, decay: 0.035, send: 0.25 });
    }
    [659.26, 880, 1174.66, 1318.51, 1760].forEach((f, i) => this.tone({ at: (lid ? 0.32 : 0) + i * 0.07, freq: f, type: "sine", gain: 0.035, attack: 0.01, decay: 0.7, send: 0.6 }));
  }

  private informant(): void {
    if (!this.ready("informant")) return;
    this.chime([392, 587.33], 0.045);
  }

  /** Rapping the direction board: two wooden knocks, then a small chime. */
  private signpost(): void {
    if (!this.ready("signpost")) return;
    [0, 0.09].forEach((at, i) => {
      this.tone({ at, freq: 240 - i * 40, to: 160 - i * 30, type: "triangle", gain: 0.12 - i * 0.03, decay: 0.07, send: 0.15 });
      this.hiss({ at, filter: "bandpass", freq: 1300, q: 1.5, gain: 0.05, decay: 0.03 });
    });
    this.chime([523.25, 783.99], 0.04, 0.16);
  }

  /** A banner snapping in the wind. */
  private flap(): void {
    if (!this.ready("flap")) return;
    [0, 0.1, 0.19, 0.27].forEach((at, i) => this.hiss({ at, filter: "lowpass", freq: 1300 - i * 150, gain: 0.12 * (1 - i * 0.18), attack: 0.015, decay: 0.07 }));
  }

  gong(): void {
    if (!this.ready("gong")) return;
    this.tone({ freq: 75, to: 42, gain: 0.35, attack: 0.004, decay: 0.45, send: 0.3 });
    this.hiss({ filter: "lowpass", freq: 1600, gain: 0.18, decay: 0.06, send: 0.2 });
    this.bell({ freq: 92, bend: 1.012, gain: 0.3, partials: GONG, attack: 0.006, send: 0.5 });
  }

  /** Stoke brazier `index`: a whoosh, a roar and a spray of crackles from its side. */
  stoke(index: number): void {
    if (!this.ready("stoke")) return;
    const from = LANDMARKS.braziers[index];
    this.hiss({ from, filter: "bandpass", freq: 350, to: 1900, sweep: 0.5, q: 0.7, gain: 0.22, attack: 0.15, decay: 0.55, send: 0.15 });
    this.hiss({ from, noise: "brown", filter: "lowpass", freq: 320, gain: 0.3, attack: 0.08, decay: 0.9 });
    for (let k = 0; k < 16; k++) this.hiss({ from, at: rand(0.1, 1.4), filter: "bandpass", freq: rand(2000, 5000), q: 1, gain: rand(0.04, 0.16), decay: rand(0.006, 0.02) });
  }

  /** Tameshigiri: the swing, the slice and, if the roll was whole, its top half hitting the floor. */
  cut(falls: boolean): void {
    if (!this.ready("cut")) return;
    this.hiss({ filter: "bandpass", freq: 700, to: 4200, sweep: 0.16, q: 1.8, gain: 0.14, attack: 0.1, decay: 0.12, send: 0.15 });
    this.hiss({ at: 0.15, filter: "lowpass", freq: 2600, gain: 0.18, decay: 0.035, send: 0.2 });
    this.tone({ at: 0.15, freq: 230, to: 75, gain: 0.14, decay: 0.1 });
    if (!falls) return;
    this.tone({ at: 0.7, freq: 120, to: 60, gain: 0.13, decay: 0.14, send: 0.2 });
    this.hiss({ at: 0.7, filter: "lowpass", freq: 700, gain: 0.09, decay: 0.07 });
    this.tone({ at: 0.84, freq: 110, to: 70, gain: 0.05, decay: 0.08 });
  }

  // -------------------------------------------------------------------------
  //  Welcome screen
  // -------------------------------------------------------------------------

  /** The welcome card lighting up, in step with its CSS animation (the times below match its delays). */
  welcome(reducedMotion: boolean): void {
    if (!this.ready("welcome")) return;
    // Power on: a low drum and the hum of neon catching.
    this.tone({ freq: 66, to: 40, glide: 0.4, gain: 0.2, decay: 1.1, send: 0.4 });
    this.neon(0, 0.45, 0.025);
    if (reducedMotion) {
      this.chime([659.26, 987.77], 0.04, 0.3);
      return;
    }
    // The portrait materialises over its emitter: a rising holographic shimmer.
    for (const f of [300, 303.5]) this.tone({ at: 0.7, freq: f, to: 1200, glide: 0.6, type: "triangle", gain: 0.018, attack: 0.15, decay: 0.6, send: 0.4 });
    // The two words slide out of the cut on a breath of air.
    this.hiss({ at: 0.4, filter: "bandpass", freq: 700, to: 4800, sweep: 0.7, q: 0.9, gain: 0.035, attack: 0.3, decay: 0.6, send: 0.4 });
    // The red slashes catch, then buzz back each time they flicker.
    for (const at of [1.05, 1.23, 1.6, 1.96]) this.neon(at, 0.07, 0.045);
    // The cut comes down the screen like a blade leaving its saya, and rings.
    this.hiss({ at: 0.08, filter: "bandpass", freq: 1800, to: 6800, sweep: 0.4, q: 2.2, gain: 0.05, attack: 0.12, decay: 0.45, send: 0.3 });
    this.bell({ at: 0.55, freq: 2793, gain: 0.025, partials: BLADE, send: 0.5 });
    // The numbers count up.
    for (let i = 0; i < 22; i++) this.tone({ at: 0.95 + i * 0.062, freq: 1100 + i * 45 + rand(-40, 40), type: "square", gain: 0.008, decay: 0.025 });
    // The way in appears.
    this.chime([659.26, 987.77], 0.045, 1.3);
  }

  /** Neon catching: a buzzy burst of mains hum with a spark on top. */
  private neon(at: number, dur: number, gain: number): void {
    const v = this.voice({ at, gain, attack: 0.004, decay: dur });
    if (!v) return;
    const c = this.ctx!;
    const o = c.createOscillator();
    o.type = "sawtooth";
    o.frequency.value = 100;
    const f = c.createBiquadFilter();
    f.type = "bandpass";
    f.frequency.value = 1400;
    f.Q.value = 0.9;
    chain(o, f, v.g);
    o.start(v.t);
    o.stop(v.end);
    this.hiss({ at, filter: "highpass", freq: 3500, gain: gain * 0.5, decay: Math.min(0.03, dur) });
  }

  /** The welcome screen's music: a low pad, a slow heartbeat drum, and a koto wandering the miyako-bushi scale. */
  startTheme(): void {
    const c = this.ctx;
    if (!c || this.muted || this.theme) return;
    this.played.theme = (this.played.theme ?? 0) + 1;
    const t = c.currentTime;
    const bus = c.createGain();
    bus.gain.setValueAtTime(0.0001, t);
    bus.gain.exponentialRampToValueAtTime(1, t + 2.5);
    bus.connect(this.master);
    const send = c.createGain();
    send.gain.value = 0.35;
    chain(bus, send, this.verb);

    const nodes: AudioScheduledSourceNode[] = [];
    const lp = c.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.value = 520;
    lp.Q.value = 0.8;
    const pad = c.createGain();
    pad.gain.value = 0.028;
    chain(lp, pad, bus);
    for (const [type, f] of [
      ["triangle", 55],
      ["sine", 82.41],
      ["sine", 110.6],
      ["triangle", 164.81],
    ] as const) {
      const o = c.createOscillator();
      o.type = type;
      o.frequency.value = f;
      o.connect(lp);
      o.start(t);
      nodes.push(o);
    }
    const sweep = c.createOscillator();
    sweep.frequency.value = 0.05;
    const depth = c.createGain();
    depth.gain.value = 260;
    sweep.connect(depth).connect(lp.frequency);
    sweep.start(t);
    nodes.push(sweep);
    // A breath of air under it.
    const air = c.createBufferSource();
    air.buffer = this.white;
    air.loop = true;
    const af = c.createBiquadFilter();
    af.type = "bandpass";
    af.frequency.value = 1100;
    af.Q.value = 0.5;
    const ag = c.createGain();
    ag.gain.value = 0.012;
    chain(air, af, ag, bus);
    air.start(t);
    nodes.push(air);

    this.theme = { bus, nodes, timer: 0, tick: 0, note: 5, phrase: 0, phraseLen: 4, rest: 2 };
    this.themeStep();
  }

  private themeStep = (): void => {
    const th = this.theme;
    const c = this.ctx;
    if (!th || !c) return;
    th.timer = window.setTimeout(this.themeStep, THEME_PULSE);
    // Nothing is queued while audio is paused, so no burst of notes plays when it resumes.
    if (c instanceof AudioContext && c.state !== "running") return;
    th.tick++;
    if (th.tick % 8 === 1) {
      // Heartbeat: two soft taiko hits.
      for (const [at, g] of [
        [0, 0.08],
        [0.3, 0.05],
      ]) {
        this.tone({ at, freq: 64, to: 40, glide: 0.3, gain: g, decay: 0.55, send: 0.3, out: th.bus });
        this.hiss({ at, filter: "lowpass", freq: 320, gain: g * 0.3, decay: 0.08, out: th.bus });
      }
    }
    if (th.rest > 0) {
      th.rest--;
      return;
    }
    const steps = [-2, -1, -1, 1, 1, 2];
    th.note = clamp(th.note + steps[Math.floor(Math.random() * steps.length)], 3, THEME_SCALE.length - 1);
    const f = THEME_SCALE[th.note];
    this.koto(f, 0, rand(0.05, 0.08), th.bus);
    if (Math.random() < 0.15) this.koto(f / 2, 0.02, 0.035, th.bus);
    th.phrase++;
    if (th.phrase >= th.phraseLen) {
      th.phrase = 0;
      th.phraseLen = 3 + Math.floor(Math.random() * 3);
      th.rest = 2 + Math.floor(Math.random() * 4);
    } else if (Math.random() < 0.25) th.rest = 1;
  };

  // -------------------------------------------------------------------------
  //  Ambient world music — soothing drone + wandering koto
  // -------------------------------------------------------------------------

  private ambient: { bus: GainNode; nodes: AudioScheduledSourceNode[]; timer: number; note: number; tick: number; rest: number } | null = null;

  get ambientPlaying(): boolean {
    return this.ambient !== null;
  }

  startAmbient(): void {
    const c = this.ctx;
    if (!c || this.muted || this.ambient) return;
    this.played.ambient = (this.played.ambient ?? 0) + 1;
    const t = c.currentTime;
    const bus = c.createGain();
    bus.gain.setValueAtTime(0.0001, t);
    bus.gain.exponentialRampToValueAtTime(1, t + 4);
    bus.connect(this.master);
    const send = c.createGain();
    send.gain.value = 0.4;
    chain(bus, send, this.verb);

    const nodes: AudioScheduledSourceNode[] = [];

    // Deep pad: very low, warm drone
    const lp = c.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.value = 320;
    lp.Q.value = 0.6;
    const pad = c.createGain();
    pad.gain.value = 0.018;
    chain(lp, pad, bus);
    for (const [type, f] of [
      ["sine", 55],
      ["sine", 82.41],
      ["triangle", 110],
    ] as const) {
      const o = c.createOscillator();
      o.type = type;
      o.frequency.value = f;
      o.connect(lp);
      o.start(t);
      nodes.push(o);
    }
    // Slow LFO on the filter for gentle movement
    const sweep = c.createOscillator();
    sweep.frequency.value = 0.03;
    const depth = c.createGain();
    depth.gain.value = 140;
    sweep.connect(depth).connect(lp.frequency);
    sweep.start(t);
    nodes.push(sweep);

    // Soft air texture underneath
    const air = c.createBufferSource();
    air.buffer = this.white;
    air.loop = true;
    const af = c.createBiquadFilter();
    af.type = "bandpass";
    af.frequency.value = 800;
    af.Q.value = 0.4;
    const ag = c.createGain();
    ag.gain.value = 0.006;
    chain(air, af, ag, bus);
    air.start(t);
    nodes.push(air);

    this.ambient = { bus, nodes, timer: 0, note: 4, tick: 0, rest: 3 };
    this.ambientStep();
  }

  private ambientStep = (): void => {
    const a = this.ambient;
    const c = this.ctx;
    if (!a || !c) return;
    a.timer = window.setTimeout(this.ambientStep, 800);
    if (c instanceof AudioContext && c.state !== "running") return;
    a.tick++;
    if (a.rest > 0) { a.rest--; return; }
    const steps = [-2, -1, -1, 0, 1, 1, 2];
    a.note = clamp(a.note + steps[Math.floor(Math.random() * steps.length)], 2, THEME_SCALE.length - 2);
    this.koto(THEME_SCALE[a.note], 0, rand(0.025, 0.045), a.bus);
    if (Math.random() < 0.1) this.koto(THEME_SCALE[a.note] / 2, 0.03, 0.02, a.bus);
    if (a.tick % 6 === 0) a.rest = 2 + Math.floor(Math.random() * 5);
    else if (Math.random() < 0.35) a.rest = 1;
  };

  stopAmbient(): void {
    const a = this.ambient;
    const c = this.ctx;
    if (!a || !c) return;
    this.ambient = null;
    window.clearTimeout(a.timer);
    const t = c.currentTime;
    a.bus.gain.cancelScheduledValues(t);
    a.bus.gain.setValueAtTime(Math.max(0.0001, a.bus.gain.value), t);
    a.bus.gain.exponentialRampToValueAtTime(0.0001, t + 2);
    for (const n of a.nodes) n.stop(t + 2.1);
  }

  /** Fade the welcome theme out. */
  stopTheme(): void {
    const th = this.theme;
    const c = this.ctx;
    if (!th || !c) return;
    this.theme = null;
    window.clearTimeout(th.timer);
    const t = c.currentTime;
    th.bus.gain.cancelScheduledValues(t);
    th.bus.gain.setValueAtTime(Math.max(0.0001, th.bus.gain.value), t);
    th.bus.gain.exponentialRampToValueAtTime(0.0001, t + 1.2);
    for (const n of th.nodes) n.stop(t + 1.3);
  }

  /** Entering from the welcome screen: a blade swish, a deep drum, then a rising koto phrase. */
  enter(): void {
    if (!this.ready("enter")) return;
    this.entering();
  }

  /** The entering sound itself; `out` routes it past the world bus (which the portfolio mutes). */
  private entering(out?: AudioNode): void {
    this.hiss({ out, filter: "bandpass", freq: 600, to: 5200, sweep: 0.22, q: 1.6, gain: 0.12, attack: 0.08, decay: 0.16, send: 0.3 });
    this.tone({ out, at: 0.2, freq: 72, to: 38, glide: 0.5, gain: 0.2, attack: 0.004, decay: 1.3, send: 0.45 });
    this.hiss({ out, at: 0.2, filter: "lowpass", freq: 500, gain: 0.1, decay: 0.25, send: 0.3 });
    [329.63, 493.88, 659.26].forEach((f, i) => this.koto(f, 0.5 + i * 0.16, 0.11 - i * 0.02, out));
  }

  /**
   * Switching between the world and the portfolio page: the entering sound,
   * played past the world mute, and (with `pixels`) the world coming apart:
   * an airy sweep rising under a glitter of tiny high blips that thins out
   * as the pixels settle (about a second and a half, like the picture).
   */
  shift(pixels: boolean): void {
    if (!this.ready("shift")) return;
    const out = this.master;
    this.entering(out);
    if (!pixels) return;
    this.hiss({ out, filter: "bandpass", freq: 900, to: 4200, sweep: 1.3, q: 1.1, gain: 0.05, attack: 0.5, decay: 0.9, send: 0.4 });
    const n = 40;
    for (let k = 0; k < n; k++) {
      const at = 0.05 + Math.pow(k / n, 0.9) * 1.4 + rand(0, 0.04);
      const f = rand(2200, 5200);
      this.tone({ out, at, freq: f, to: f * rand(1.05, 1.3), glide: 0.02, gain: rand(0.008, 0.018) * (1 - (0.6 * k) / n), attack: 0.002, decay: rand(0.02, 0.05), send: 0.3 });
    }
  }

  /** The drop from the sky: rushing air that builds to a roar over `seconds`, until `land` cuts it. */
  drop(seconds: number): void {
    if (!this.ready("drop")) return;
    this.endFall(0.05);
    const c = this.ctx!;
    const t = c.currentTime + 0.01;
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.03, t + Math.min(0.7, seconds * 0.3));
    g.gain.exponentialRampToValueAtTime(0.3, t + seconds);
    g.connect(this.bus);
    // Air: band-passed noise whose pitch climbs with the speed.
    const air = c.createBufferSource();
    air.buffer = this.white;
    air.loop = true;
    const bp = c.createBiquadFilter();
    bp.type = "bandpass";
    bp.Q.value = 0.7;
    bp.frequency.setValueAtTime(240, t);
    bp.frequency.exponentialRampToValueAtTime(2000, t + seconds);
    chain(air, bp, g);
    // Under it, a low buffeting rumble.
    const rumble = c.createBufferSource();
    rumble.buffer = this.brown ?? this.white;
    rumble.loop = true;
    const lp = c.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.value = 170;
    const rg = c.createGain();
    rg.gain.value = 1.3;
    chain(rumble, lp, rg, g);
    air.start(t, Math.random() * air.buffer.duration);
    rumble.start(t, Math.random() * rumble.buffer.duration);
    const end = t + seconds + 0.5;
    air.stop(end);
    rumble.stop(end);
    this.fall = { g, nodes: [air, rumble] };
  }

  private endFall(fade: number): void {
    const f = this.fall;
    if (!f || !this.ctx) return;
    this.fall = null;
    const t = this.ctx.currentTime;
    const v = Math.max(0.0001, f.g.gain.value);
    f.g.gain.cancelScheduledValues(t);
    f.g.gain.setValueAtTime(v, t);
    f.g.gain.exponentialRampToValueAtTime(0.0001, t + fade);
    for (const n of f.nodes) {
      try {
        n.stop(t + fade + 0.02);
      } catch {
        /* already stopped */
      }
    }
  }

  /** Touchdown: the wind cuts, a deep boom and a crack, the ground thuds, debris patters down, a temple bell rings under the aura. */
  land(): void {
    this.endFall(0.08);
    if (!this.ready("land")) return;
    this.tone({ freq: 58, to: 28, glide: 0.9, gain: 0.4, attack: 0.004, decay: 1.4, send: 0.5 });
    this.tone({ freq: 160, to: 55, glide: 0.12, gain: 0.2, attack: 0.002, decay: 0.16 });
    this.hiss({ filter: "lowpass", freq: 2400, to: 300, sweep: 0.3, gain: 0.24, attack: 0.002, decay: 0.32, send: 0.35 });
    this.hiss({ noise: "brown", filter: "lowpass", freq: 260, gain: 0.28, attack: 0.01, decay: 1.1, send: 0.3 });
    for (let k = 0; k < 14; k++) this.hiss({ at: rand(0.25, 1.2), filter: "bandpass", freq: rand(1400, 4200), q: 1.2, gain: rand(0.03, 0.08), decay: rand(0.01, 0.03) });
    this.bell({ at: 0.18, freq: 164.81, gain: 0.07, partials: TEMPLE, send: 0.6 });
  }

  /** Walking under the torii. */
  torii(): void {
    if (!this.ready("torii")) return;
    this.bell({ freq: 1046.5, gain: 0.05, partials: FURIN, send: 0.5 });
    this.bell({ at: 0.09, freq: 1567.98, gain: 0.035, partials: FURIN, send: 0.5 });
  }

  dispose(): void {
    this.unbind();
    window.clearTimeout(this.suspendTimer);
    for (const id of this.deferred) window.clearTimeout(id);
    if (this.theme) window.clearTimeout(this.theme.timer);
    if (this.ambient) window.clearTimeout(this.ambient.timer);
    if (this.ctx instanceof AudioContext) this.ctx.close().catch(noop);
  }
}
