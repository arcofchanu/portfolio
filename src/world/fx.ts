/**
 * Things that make the district feel alive: global lights and fog, a clear
 * night sky (twinkling stars, a crescent moon, shooting stars), drifting petals
 * (which float a while when they land on the koi pond), the koi themselves
 * (koi.ts), pond ripples, neon flicker, pulsing fires, the drone, the cat,
 * mirrored reflections of moving actors, and day and night (a hazy day with
 * a red sun, or the night sky), following the clock in Asia/Kolkata or pinned.
 */

import * as THREE from "three";
import { Atmosphere } from "./atmosphere";
import { PALETTE, buildCat, buildDrone, type Cat, type Drone, type Materials, type WorldBuild } from "./build";
import { KoiPond } from "./koi";
import { groundY, LANDMARKS, POND, ZONE_BY_ID, pointInPolygon, pondOutline, type Pt, type WalkGrid } from "./map";
import type { Quality } from "./render";

/** Open water of the koi pond, where falling petals come to rest and float. */
const POND_WATER = pondOutline(POND.rim + 0.08);

export interface ActorState {
  position: THREE.Vector3;
  /** Body facing. */
  heading: number;
  moving: boolean;
  /** View direction (first person). */
  yaw: number;
}

interface MirrorPair {
  src: THREE.Object3D;
  dst: THREE.Object3D;
}

const PETAL_COUNT = 140;
/** Petal size in metres; on screen it shrinks with distance. */
const PETAL_SIZE = 0.045;
const STAR_COUNT = 520;
/** Sky dome radius; inside the camera far plane (140). */
const SKY_RADIUS = 110;
const SHOOTING_POOL = 3;
const SHOOT_MIN_GAP = 3.5;
const SHOOT_GAP_JITTER = 5;
/** Moon sits low in the north-north-west, so it is in view walking out of the dojo. */
const MOON_DIR = new THREE.Vector3(Math.sin(Math.PI + 0.38) * Math.cos(0.55), Math.sin(0.55), Math.cos(Math.PI + 0.38) * Math.cos(0.55)).normalize();
/** The red sun hangs low in the north-north-east, also in view from the dojo door. */
const SUN_DIR = new THREE.Vector3(Math.sin(Math.PI - 0.45) * Math.cos(0.42), Math.sin(0.42), Math.cos(Math.PI - 0.45) * Math.cos(0.42)).normalize();

/** Light, fog and sky at deepest night (daylight 0) and in full day (daylight 1); everything between is a blend. */
const NIGHT = { ambient: 1.05, hemi: 0.9, key: 0.85, fogNear: 28, fogFar: 82 };
const DAY = { ambient: 2.2, hemi: 1.6, key: 2.6, fogNear: 34, fogFar: 100 };
const SKY_COLORS = {
  fog: [new THREE.Color(0x0e0e10), new THREE.Color(0xa9acb1)],
  zenith: [new THREE.Color(0x08080a), new THREE.Color(0x7d828b)],
  hemiSky: [new THREE.Color(0x33343a), new THREE.Color(PALETTE.steel)],
  hemiGround: [new THREE.Color(0x0e0e10), new THREE.Color(PALETTE.stone2)],
  key: [new THREE.Color(PALETTE.steel), new THREE.Color(PALETTE.bone)],
};
/** Daylight changes this much per second when the mode is switched. */
const SKY_FADE = 0.8;

/** Auto follows the clock in Asia/Kolkata; day and night are pinned. */
export type SkyMode = "auto" | "day" | "night";

interface ShootingStar {
  line: THREE.Line;
  t: number;
  dur: number;
  start: THREE.Vector3;
  dir: THREE.Vector3;
  len: number;
  active: boolean;
}

/** Pixel crescent: a bone disc with an offset disc cut out, plus a few craters. */
function crescentTexture(): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = 32;
  c.height = 32;
  const ctx = c.getContext("2d")!;
  ctx.imageSmoothingEnabled = false;
  ctx.fillStyle = "#e8e6e3";
  ctx.beginPath();
  ctx.arc(16, 16, 12, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#c9c6c1";
  ctx.fillRect(9, 12, 3, 2);
  ctx.fillRect(8, 19, 2, 2);
  ctx.globalCompositeOperation = "destination-out";
  ctx.beginPath();
  ctx.arc(22, 12, 11.5, 0, Math.PI * 2);
  ctx.fill();
  const t = new THREE.CanvasTexture(c);
  t.magFilter = THREE.NearestFilter;
  t.minFilter = THREE.NearestFilter;
  t.generateMipmaps = false;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Pixel sun: a red disc with a crimson rim. */
function sunTexture(): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = 32;
  c.height = 32;
  const ctx = c.getContext("2d")!;
  ctx.imageSmoothingEnabled = false;
  ctx.fillStyle = "#8b0000";
  ctx.beginPath();
  ctx.arc(16, 16, 12, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#e10600";
  ctx.beginPath();
  ctx.arc(16, 16, 10.5, 0, Math.PI * 2);
  ctx.fill();
  const t = new THREE.CanvasTexture(c);
  t.magFilter = THREE.NearestFilter;
  t.minFilter = THREE.NearestFilter;
  t.generateMipmaps = false;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Red haze around the sun. */
function sunHaloTexture(): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext("2d")!;
  const g = ctx.createRadialGradient(32, 32, 2, 32, 32, 32);
  g.addColorStop(0, "rgba(225,6,0,0.5)");
  g.addColorStop(0.4, "rgba(225,6,0,0.14)");
  g.addColorStop(1, "rgba(225,6,0,0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Soft radial glow behind the moon. */
function haloTexture(): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext("2d")!;
  const g = ctx.createRadialGradient(32, 32, 2, 32, 32, 32);
  g.addColorStop(0, "rgba(232,230,227,0.55)");
  g.addColorStop(0.35, "rgba(138,143,152,0.18)");
  g.addColorStop(1, "rgba(14,14,16,0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/**
 * Points with a real size in metres, used for petals and dust motes. On
 * screen they shrink with distance (instead of every point being the same
 * square, which from afar merges into a block of pixels); a point smaller
 * than a pixel fades by how much of it it would cover; all fade out between
 * fadeNear and fadeFar. `flutter` turns them edge-on and back, `drift` sways
 * them in the shader (for points the CPU does not move).
 */
function sizedPoints(o: { size: number; colorA: number; colorB: number; split: number; alpha: number; fadeNear: number; fadeFar: number; flutter: number; drift: number }): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: {
      uTime: { value: 0 },
      uHalfHeight: { value: 90 },
      uSize: { value: o.size },
      uFlutter: { value: o.flutter },
      uDrift: { value: o.drift },
      uAlpha: { value: o.alpha },
      uFade: { value: new THREE.Vector2(o.fadeNear, o.fadeFar) },
      uSplit: { value: o.split },
      uColorA: { value: new THREE.Color(o.colorA) },
      uColorB: { value: new THREE.Color(o.colorB) },
    },
    vertexShader: /* glsl */ `
      attribute float aSeed;
      uniform float uTime;
      uniform float uHalfHeight;
      uniform float uSize;
      uniform float uFlutter;
      uniform float uDrift;
      uniform float uAlpha;
      uniform vec2 uFade;
      varying float vAlpha;
      varying float vSeed;
      void main() {
        vec3 p = position + uDrift * vec3(
          sin(uTime * 0.21 + aSeed * 31.0) * 0.35,
          sin(uTime * 0.13 + aSeed * 17.0) * 0.22,
          cos(uTime * 0.17 + aSeed * 23.0) * 0.35);
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        float dist = max(0.1, -mv.z);
        // Turning in the air: the face shows, then the edge.
        float turn = mix(1.0, 0.45 + 0.55 * abs(sin(uTime * (2.0 + aSeed * 3.0) + aSeed * 40.0)), uFlutter);
        // On-screen size in buffer pixels (projection[1][1] = 1 / tan(fov / 2)).
        float px = uSize * turn * projectionMatrix[1][1] * uHalfHeight / dist;
        gl_PointSize = clamp(px, 1.0, 3.0);
        vAlpha = uAlpha * min(1.0, px) * (1.0 - smoothstep(uFade.x, uFade.y, dist));
        vSeed = aSeed;
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColorA;
      uniform vec3 uColorB;
      uniform float uSplit;
      varying float vAlpha;
      varying float vSeed;
      void main() {
        if (vAlpha < 0.04) discard;
        gl_FragColor = vec4(vSeed < uSplit ? uColorA : uColorB, vAlpha);
        #include <colorspace_fragment>
      }
    `,
  });
}

/** Dust motes hanging in the dojo's lamplight. */
const MOTE_COUNT = 70;
/** Embers thrown up when a brazier is stoked or the gong is struck. */
const SPARK_COUNT = 72;

function hash(n: number): number {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
}

/** Hour (0-23, fractional) in Asia/Kolkata regardless of the device zone. */
export function kolkataHour(now = new Date()): number {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Kolkata",
    hour: "numeric",
    minute: "numeric",
    hour12: false,
  }).formatToParts(now);
  const h = Number(parts.find((p) => p.type === "hour")?.value ?? 0) % 24;
  const m = Number(parts.find((p) => p.type === "minute")?.value ?? 0);
  return h + m / 60;
}

/** Daylight at an hour in Asia/Kolkata: 1 from 07:00 to 17:00, 0 from 19:30 to 05:00, dawn and dusk between. */
export function daylightAt(hour: number): number {
  if (hour >= 7 && hour < 17) return 1;
  if (hour >= 5 && hour < 7) return (hour - 5) / 2;
  if (hour >= 17 && hour < 19.5) return 1 - (hour - 17) / 2.5;
  return 0;
}

export class Fx {
  readonly ambient: THREE.AmbientLight;
  readonly hemi: THREE.HemisphereLight;
  /** Moonlight at night, sunlight by day. */
  readonly keyLight: THREE.DirectionalLight;
  readonly fog: THREE.Fog;
  readonly dynMirror: THREE.Group;
  readonly drone: Drone;
  readonly cat: Cat;
  readonly koi: KoiPond;
  readonly atmosphere: Atmosphere;
  /** Cuts made at the dojo stand this visit (diagnostics and tests). */
  cutCount = 0;
  /** Seconds into the current cut, or -1 when the roll stands whole. */
  cutT = -1;

  private readonly scene: THREE.Scene;
  private readonly build: WorldBuild;
  private readonly grid: WalkGrid;
  private readonly reducedMotion: boolean;
  private readonly renderer: THREE.WebGLRenderer;

  private sky!: THREE.Group;
  private stars!: THREE.Points;
  private starMat!: THREE.ShaderMaterial;
  private moonSprite!: THREE.Sprite;
  private halo!: THREE.Sprite;
  private moonTex!: THREE.Texture;
  private haloTex!: THREE.Texture;
  private dome!: THREE.Mesh;
  private domeMat!: THREE.ShaderMaterial;
  private sunSprite!: THREE.Sprite;
  private sunHalo!: THREE.Sprite;
  private sunTex!: THREE.Texture;
  private sunHaloTex!: THREE.Texture;
  private mode: SkyMode = "auto";
  private light = 0;
  private lightTarget = 0;
  private readonly keyDir = new THREE.Vector3();
  private shooting: ShootingStar[] = [];
  private nextShoot = 0;
  /** Shooting stars launched so far (diagnostics and tests). */
  shootingCount = 0;
  private readonly cameraRef = new THREE.Vector3();
  private petals!: THREE.Points;
  private petalMat!: THREE.ShaderMaterial;
  private motes!: THREE.Points;
  private moteMat!: THREE.ShaderMaterial;
  private fireflies!: THREE.Points;
  private fireflyMat!: THREE.ShaderMaterial;
  private fireflyPos!: Float32Array;
  private fireflyVel!: Float32Array;
  private birdGroup!: THREE.Group;
  private birds: { root: THREE.Group; wingL: THREE.Mesh; wingR: THREE.Mesh; cx: number; cz: number; radius: number; angle: number; speed: number; y: number; flapSpeed: number; phase: number }[] = [];
  private slashT = -1;
  // Arena Gate
  private gongAngle = 0;
  private gongVel = 0;
  private ringT = -1;
  private toriiFlare = 0;
  private scoreFlare = 0;
  private lastPlayerZ = Number.NaN;
  private sparks!: THREE.Points;
  private sparkMat!: THREE.ShaderMaterial;
  private sparkPos!: Float32Array;
  private sparkVel!: Float32Array;
  private sparkLife!: Float32Array;
  private sparkNext = 0;
  /** Gong strikes this visit (diagnostics and tests). */
  gongCount = 0;
  /** Times the player has walked under the torii (sound hooks on this). */
  toriiCount = 0;
  private shakeT = 0;
  private readonly shakeVec = new THREE.Vector3();
  private petalPos!: Float32Array;
  private petalVel!: Float32Array;
  private petalLife!: Float32Array;
  /** Seconds a petal has left floating on the pond (0 = in the air). */
  private petalFloat!: Float32Array;

  private pairs: MirrorPair[] = [];
  private pulseScales = new Map<THREE.Object3D, THREE.Vector3>();
  private rigState = new Map<string, { t: number; target: number; hover: number; hoverTarget: number }>();
  private openRigId: string | null = null;
  private hoverRigId: string | null = null;

  private dronePos = new THREE.Vector3();
  private droneYaw = 0;
  private catPath: Pt[] | null = null;
  private catWait = 2;
  private catHeading = 0;
  private catPhase = 0;

  private lastClockCheck = -1;
  private quality: Quality = "high";

  constructor(scene: THREE.Scene, renderer: THREE.WebGLRenderer, build: WorldBuild, M: Materials, grid: WalkGrid, opts: { reducedMotion: boolean }) {
    this.scene = scene;
    this.renderer = renderer;
    this.build = build;
    this.grid = grid;
    this.reducedMotion = opts.reducedMotion;

    this.ambient = new THREE.AmbientLight(0xffffff, 0.5);
    this.hemi = new THREE.HemisphereLight(0x33343a, 0x0e0e10, 0.4);
    this.keyLight = new THREE.DirectionalLight(PALETTE.steel, 0.7);
    this.fog = new THREE.Fog(0x0e0e10, 28, 82);
    scene.fog = this.fog;
    scene.add(this.ambient, this.hemi, this.keyLight);

    this.dynMirror = new THREE.Group();
    this.dynMirror.scale.y = -1;
    this.dynMirror.position.y = -0.02;
    scene.add(this.dynMirror);

    for (const p of build.pulses) {
      if (p.scaleTarget) this.pulseScales.set(p.scaleTarget, p.scaleTarget.scale.clone());
    }

    this.drone = buildDrone(M);
    scene.add(this.drone.root);
    this.cat = buildCat(M);
    const cz = ZONE_BY_ID.crossroads.rect;
    this.cat.root.position.set(cz.x0 + 6, 0, cz.z1 - 5);
    scene.add(this.cat.root);
    this.registerMirror(this.drone.root);
    this.registerMirror(this.cat.root);
    // Koi sit inside the raised pond, so they get no ground reflection.
    this.koi = new KoiPond({ reducedMotion: this.reducedMotion });
    scene.add(this.koi.group);
    this.atmosphere = new Atmosphere(scene, { reducedMotion: this.reducedMotion });
    for (const rig of build.rigs) {
      rig.apply(0, 0);
      if (!rig.noMirror) this.registerMirror(rig.root);
      this.rigState.set(rig.id, { t: 0, target: 0, hover: 0, hoverTarget: 0 });
    }

    this.createSky();
    this.createPetals();
    this.createMotes();
    this.createFireflies();
    this.createBirds();
    this.createSparks();
    this.setSkyMode("auto", true);
  }

  /** How light it is now: 0 deepest night, 1 full day (eases after a mode change). */
  get daylight(): number {
    return this.light;
  }

  /** Where daylight is heading for the current mode and clock. */
  get daylightTarget(): number {
    return this.lightTarget;
  }

  get skyMode(): SkyMode {
    return this.mode;
  }

  /** Switch between following the clock and pinned day or night; `instant` skips the fade. */
  setSkyMode(mode: SkyMode, instant = false): void {
    this.mode = mode;
    this.refreshDaylight();
    if (instant || this.reducedMotion) {
      this.light = this.lightTarget;
      this.applyLight();
    }
  }

  private refreshDaylight(now = new Date()): void {
    this.lightTarget = this.mode === "day" ? 1 : this.mode === "night" ? 0 : daylightAt(kolkataHour(now));
  }

  /** Add a mirrored copy of a moving actor; it is kept in sync every frame. */
  registerMirror(src: THREE.Object3D): void {
    const dst = src.clone(true);
    const lights: THREE.Object3D[] = [];
    dst.traverse((o) => {
      if ((o as THREE.Light).isLight) lights.push(o);
    });
    for (const l of lights) l.removeFromParent();
    this.dynMirror.add(dst);
    this.pairs.push({ src, dst });
  }

  /** False under prefers-reduced-motion: no shooting stars, no twinkle. */
  get skyAnimated(): boolean {
    return !this.reducedMotion;
  }

  /** Open one animated prop (katana draw, scroll unroll) and close the others. */
  setOpenRig(id: string | null): void {
    this.openRigId = id;
    for (const [rigId, s] of this.rigState) s.target = rigId === id ? 1 : 0;
  }

  /** Crosshair hover glow on an animated prop. */
  setHoverRig(id: string | null): void {
    this.hoverRigId = id;
    for (const [rigId, s] of this.rigState) s.hoverTarget = rigId === id ? 1 : 0;
  }

  /** Current eased open amount of a rig (for tests and diagnostics). */
  rigOpen(id: string): number | null {
    const s = this.rigState.get(id);
    return s ? s.t : null;
  }

  get openRig(): string | null {
    return this.openRigId;
  }

  get hoverRig(): string | null {
    return this.hoverRigId;
  }

  private updateRigs(dt: number, t: number): void {
    const DURATION = 0.6;
    const pulse = 0.65 + 0.35 * Math.sin(t * 6);
    for (const rig of this.build.rigs) {
      const s = this.rigState.get(rig.id);
      if (!s) continue;
      if (this.reducedMotion) {
        s.t = s.target;
        s.hover = s.hoverTarget;
      } else {
        const dir = Math.sign(s.target - s.t);
        if (dir !== 0) s.t = THREE.MathUtils.clamp(s.t + (dir * dt) / DURATION, 0, 1);
        s.hover += (s.hoverTarget - s.hover) * Math.min(1, 8 * dt);
      }
      const eased = s.t < 0.5 ? 4 * s.t * s.t * s.t : 1 - Math.pow(-2 * s.t + 2, 3) / 2;
      if (!this.reducedMotion) rig.tick?.(dt, t);
      rig.apply(eased, s.hover * (this.reducedMotion ? 1 : pulse));
    }
  }

  setQuality(q: Quality): void {
    this.quality = q;
    const high = q === "high";
    this.build.mirror.visible = high;
    this.dynMirror.visible = high;
    this.stars.geometry.setDrawRange(0, high ? STAR_COUNT : STAR_COUNT >> 1);
  }

  // ---------------------------------------------------------------------
  //  Night sky: stars, crescent moon, shooting stars
  // ---------------------------------------------------------------------

  private createSky(): void {
    this.sky = new THREE.Group();
    this.sky.name = "sky";
    this.sky.renderOrder = -10;
    this.scene.add(this.sky);

    // Sky dome: haze at the horizon (the fog colour, so the far edge melts into
    // it), darker overhead. Mirrored below the horizon so the wet ground
    // reflects the sky.
    this.domeMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: { uHorizon: { value: new THREE.Color() }, uZenith: { value: new THREE.Color() }, uTime: { value: 0 }, uDark: { value: 1 } },
      vertexShader: /* glsl */ `
        varying vec3 vDir;
        void main() {
          vDir = position;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uHorizon;
        uniform vec3 uZenith;
        uniform float uTime;
        uniform float uDark;
        varying vec3 vDir;
        float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float noise(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
        }
        void main() {
          vec3 dir = normalize(vDir);
          float up = abs(dir.y);
          vec3 col = mix(uHorizon, uZenith, smoothstep(0.0, 0.7, up));
          // At night the city's neon stains the haze behind the skyline.
          col += vec3(0.16, 0.008, 0.012) * pow(1.0 - up, 5.0) * uDark;
          // Slow bands of cloud, in flat steps like the rest of the pixel art.
          vec2 p = dir.xz / (up + 0.22) * vec2(0.9, 1.7) + vec2(uTime * 0.012, 0.0);
          float n = 0.6 * noise(p) + 0.28 * noise(p * 2.3 + 7.0) + 0.12 * noise(p * 5.1 + 3.0);
          float cloud = floor(smoothstep(0.5, 0.78, n) * 4.0 + 0.5) / 4.0 * smoothstep(0.04, 0.22, up);
          col += mix(vec3(0.11, 0.11, 0.105), vec3(0.030, 0.007, 0.010), uDark) * cloud;
          gl_FragColor = vec4(col, 1.0);
          #include <colorspace_fragment>
        }
      `,
    });
    this.dome = new THREE.Mesh(new THREE.SphereGeometry(SKY_RADIUS + 12, 24, 12), this.domeMat);
    this.dome.frustumCulled = false;
    this.dome.renderOrder = -11;
    this.sky.add(this.dome);

    // Stars on the upper hemisphere, denser toward the zenith.
    const geo = new THREE.BufferGeometry();
    const pos = new Float32Array(STAR_COUNT * 3);
    const seed = new Float32Array(STAR_COUNT);
    const size = new Float32Array(STAR_COUNT);
    for (let i = 0; i < STAR_COUNT; i++) {
      const az = Math.random() * Math.PI * 2;
      const el = Math.asin(0.12 + Math.random() * 0.88);
      pos[i * 3] = Math.sin(az) * Math.cos(el) * SKY_RADIUS;
      pos[i * 3 + 1] = Math.sin(el) * SKY_RADIUS;
      pos[i * 3 + 2] = Math.cos(az) * Math.cos(el) * SKY_RADIUS;
      seed[i] = Math.random() * 100;
      size[i] = Math.random() < 0.12 ? 2 : 1;
    }
    geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    geo.setAttribute("aSeed", new THREE.BufferAttribute(seed, 1));
    geo.setAttribute("aSize", new THREE.BufferAttribute(size, 1));
    this.starMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      fog: false,
      uniforms: {
        uTime: { value: 0 },
        uTwinkle: { value: this.reducedMotion ? 0 : 1 },
        uDark: { value: 1 },
        uColor: { value: new THREE.Color(PALETTE.bone) },
      },
      vertexShader: /* glsl */ `
        attribute float aSeed;
        attribute float aSize;
        uniform float uTime;
        uniform float uTwinkle;
        uniform float uDark;
        varying float vA;
        void main() {
          float tw = 0.65 + 0.35 * sin(uTime * (1.3 + fract(aSeed) * 2.2) + aSeed);
          vA = mix(1.0, tw, uTwinkle) * uDark * (aSize > 1.5 ? 1.0 : 0.7);
          gl_PointSize = aSize;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uColor;
        varying float vA;
        void main() {
          gl_FragColor = vec4(uColor, vA);
        }
      `,
    });
    this.stars = new THREE.Points(geo, this.starMat);
    this.stars.frustumCulled = false;
    this.stars.renderOrder = -10;
    this.sky.add(this.stars);

    // Crescent moon: pixel texture on a sprite, with a soft halo behind it.
    this.moonTex = crescentTexture();
    const moonMat = new THREE.SpriteMaterial({ map: this.moonTex, fog: false, depthWrite: false, transparent: true });
    this.moonSprite = new THREE.Sprite(moonMat);
    this.moonSprite.scale.set(19, 19, 1);
    this.moonSprite.position.copy(MOON_DIR).multiplyScalar(SKY_RADIUS * 0.96);
    this.moonSprite.renderOrder = -9;
    this.haloTex = haloTexture();
    const haloMat = new THREE.SpriteMaterial({
      map: this.haloTex,
      fog: false,
      depthWrite: false,
      transparent: true,
      blending: THREE.AdditiveBlending,
      opacity: 0.32,
    });
    this.halo = new THREE.Sprite(haloMat);
    this.halo.scale.set(60, 60, 1);
    this.halo.position.copy(MOON_DIR).multiplyScalar(SKY_RADIUS * 0.98);
    this.halo.renderOrder = -10;
    this.sky.add(this.halo, this.moonSprite);

    // The sun: a red pixel disc in a red haze, shown by day.
    this.sunTex = sunTexture();
    this.sunSprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.sunTex, fog: false, depthWrite: false, transparent: true }));
    this.sunSprite.scale.set(17, 17, 1);
    this.sunSprite.position.copy(SUN_DIR).multiplyScalar(SKY_RADIUS * 0.96);
    this.sunSprite.renderOrder = -9;
    this.sunHaloTex = sunHaloTexture();
    this.sunHalo = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.sunHaloTex, fog: false, depthWrite: false, transparent: true }));
    this.sunHalo.scale.set(70, 70, 1);
    this.sunHalo.position.copy(SUN_DIR).multiplyScalar(SKY_RADIUS * 0.98);
    this.sunHalo.renderOrder = -10;
    this.sky.add(this.sunHalo, this.sunSprite);

    // Shooting stars: a small pool of two-vertex lines with a fading tail.
    for (let i = 0; i < SHOOTING_POOL; i++) {
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(6), 3));
      const col = new Float32Array([1, 1, 1, 1, 1, 1, 1, 0]);
      g.setAttribute("color", new THREE.BufferAttribute(col, 4));
      const m = new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, fog: false, color: PALETTE.bone });
      const line = new THREE.Line(g, m);
      line.frustumCulled = false;
      line.visible = false;
      line.renderOrder = -8;
      this.sky.add(line);
      this.shooting.push({ line, t: 0, dur: 1, start: new THREE.Vector3(), dir: new THREE.Vector3(), len: 0, active: false });
    }
    this.nextShoot = 2.5;
  }

  private spawnShootingStar(): void {
    const s = this.shooting.find((x) => !x.active);
    if (!s) return;
    const az = Math.random() * Math.PI * 2;
    const el = 0.45 + Math.random() * 0.6;
    s.start.set(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el)).multiplyScalar(SKY_RADIUS * 0.9);
    // Travel mostly sideways and a little downward along the dome.
    const side = new THREE.Vector3(Math.cos(az), 0, -Math.sin(az)).multiplyScalar(Math.random() < 0.5 ? 1 : -1);
    s.dir.copy(side).addScaledVector(new THREE.Vector3(0, -1, 0), 0.35 + Math.random() * 0.3).normalize();
    s.len = 26 + Math.random() * 22;
    s.dur = 0.7 + Math.random() * 0.5;
    s.t = 0;
    s.active = true;
    s.line.visible = true;
    this.shootingCount++;
  }

  private updateSky(dt: number, t: number): void {
    this.sky.position.copy(this.cameraRef);
    this.starMat.uniforms.uTime.value = t;
    this.atmosphere.update(t, this.renderer.domElement.height / 2);
    if (this.reducedMotion) return;
    this.domeMat.uniforms.uTime.value = t;

    this.nextShoot -= dt;
    if (this.nextShoot <= 0) {
      if (this.light < 0.3) this.spawnShootingStar();
      this.nextShoot = SHOOT_MIN_GAP + Math.random() * SHOOT_GAP_JITTER;
    }
    for (const s of this.shooting) {
      if (!s.active) continue;
      s.t += dt / s.dur;
      if (s.t >= 1) {
        s.active = false;
        s.line.visible = false;
        continue;
      }
      const head = s.t * s.len;
      const tail = Math.max(0, head - 9);
      const p = s.line.geometry.getAttribute("position") as THREE.BufferAttribute;
      p.setXYZ(0, s.start.x + s.dir.x * head, s.start.y + s.dir.y * head, s.start.z + s.dir.z * head);
      p.setXYZ(1, s.start.x + s.dir.x * tail, s.start.y + s.dir.y * tail, s.start.z + s.dir.z * tail);
      p.needsUpdate = true;
      (s.line.material as THREE.LineBasicMaterial).opacity = Math.sin(Math.PI * s.t) * (1 - this.light);
    }
  }

  // ---------------------------------------------------------------------
  //  Petals
  // ---------------------------------------------------------------------

  private createPetals(): void {
    this.petalPos = new Float32Array(PETAL_COUNT * 3);
    this.petalVel = new Float32Array(PETAL_COUNT * 3);
    this.petalLife = new Float32Array(PETAL_COUNT);
    this.petalFloat = new Float32Array(PETAL_COUNT);
    for (let i = 0; i < PETAL_COUNT; i++) this.resetPetal(i, true);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(this.petalPos, 3));
    const seed = new Float32Array(PETAL_COUNT);
    for (let i = 0; i < PETAL_COUNT; i++) seed[i] = Math.random();
    geo.setAttribute("aSeed", new THREE.BufferAttribute(seed, 1));
    // Petals have a real size, so they shrink with distance instead of every
    // one being the same 2-pixel square (which, seen from afar, merged into a
    // solid block of red). A petal smaller than a pixel fades by how much of
    // the pixel it would cover, and they fade out entirely past ~25 m. Each
    // flutters, turning edge-on and back, in red or crimson.
    this.petalMat = sizedPoints({ size: PETAL_SIZE, colorA: PALETTE.red, colorB: PALETTE.crimson, split: 0.7, alpha: 1, fadeNear: 14, fadeFar: 26, flutter: this.reducedMotion ? 0 : 1, drift: 0 });
    this.petals = new THREE.Points(geo, this.petalMat);
    this.petals.frustumCulled = false;
    this.scene.add(this.petals);
  }

  private resetPetal(i: number, scatter: boolean): void {
    const s = this.build.sakura;
    const a = Math.random() * Math.PI * 2;
    const r = Math.random() * 2.6;
    this.petalPos[i * 3] = s.x + Math.cos(a) * r;
    this.petalPos[i * 3 + 1] = scatter ? Math.random() * s.y : s.y - 0.6 + Math.random() * 1.8;
    this.petalPos[i * 3 + 2] = s.z + Math.sin(a) * r;
    this.petalVel[i * 3] = 0.3 + Math.random() * 0.5;
    this.petalVel[i * 3 + 1] = -(0.35 + Math.random() * 0.4);
    this.petalVel[i * 3 + 2] = (Math.random() - 0.5) * 0.4;
    this.petalLife[i] = Math.random() * Math.PI * 2;
    this.petalFloat[i] = 0;
  }

  /** Petals in the air drift down from the sakura; those that reach the pond float a while, then go. */
  private updatePetals(dt: number, t: number): void {
    if (this.reducedMotion) return;
    const p = this.petalPos;
    const v = this.petalVel;
    const surface = POND.waterY + 0.012;
    for (let i = 0; i < PETAL_COUNT; i++) {
      const o = i * 3;
      const life = this.petalLife[i];
      if (this.petalFloat[i] > 0) {
        this.petalFloat[i] -= dt;
        p[o] += (0.035 + Math.sin(t * 0.7 + life) * 0.05) * dt;
        p[o + 2] += Math.cos(t * 0.6 + life) * 0.05 * dt;
        if (this.petalFloat[i] <= 0 || !pointInPolygon(POND_WATER, p[o], p[o + 2])) this.resetPetal(i, false);
        continue;
      }
      const sway = Math.sin(t * 1.7 + life) * 0.6;
      p[o] += (v[o] + sway * 0.4) * dt;
      p[o + 1] += v[o + 1] * dt;
      p[o + 2] += (v[o + 2] + Math.cos(t * 1.3 + life) * 0.3) * dt;
      if (p[o + 1] < surface && pointInPolygon(POND_WATER, p[o], p[o + 2])) {
        p[o + 1] = surface;
        this.petalFloat[i] = 6 + Math.random() * 8;
        continue;
      }
      if (p[o + 1] < 0.05 || p[o] > this.build.sakura.x + 14) this.resetPetal(i, false);
    }
    (this.petals.geometry.getAttribute("position") as THREE.BufferAttribute).needsUpdate = true;
  }

  // ---------------------------------------------------------------------
  //  Dojo: dust motes and the cutting stand
  // ---------------------------------------------------------------------

  private createMotes(): void {
    const r = ZONE_BY_ID.dojo.rect;
    const pos = new Float32Array(MOTE_COUNT * 3);
    const seed = new Float32Array(MOTE_COUNT);
    for (let i = 0; i < MOTE_COUNT; i++) {
      pos[i * 3] = r.x0 + 1 + Math.random() * (r.x1 - r.x0 - 2);
      pos[i * 3 + 1] = 0.3 + Math.random() * 2.1;
      pos[i * 3 + 2] = r.z0 + 1 + Math.random() * (r.z1 - r.z0 - 2);
      seed[i] = Math.random();
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    geo.setAttribute("aSeed", new THREE.BufferAttribute(seed, 1));
    // Bone and steel specks; only seen up close, so they never read as a cloud from outside.
    this.moteMat = sizedPoints({ size: 0.02, colorA: PALETTE.bone, colorB: PALETTE.steel, split: 0.5, alpha: 0.55, fadeNear: 5, fadeFar: 11, flutter: this.reducedMotion ? 0 : 1, drift: this.reducedMotion ? 0 : 1 });
    this.motes = new THREE.Points(geo, this.moteMat);
    this.motes.frustumCulled = false;
    this.scene.add(this.motes);
  }

  private createFireflies(): void {
    const COUNT = 90;
    const pos = new Float32Array(COUNT * 3);
    const vel = new Float32Array(COUNT * 3);
    const seed = new Float32Array(COUNT);
    for (let i = 0; i < COUNT; i++) {
      pos[i * 3] = (Math.random() - 0.5) * 100;
      pos[i * 3 + 1] = 3 + Math.random() * 18;
      pos[i * 3 + 2] = (Math.random() - 0.5) * 80;
      vel[i * 3] = (Math.random() - 0.5) * 0.6;
      vel[i * 3 + 1] = (Math.random() - 0.5) * 0.2;
      vel[i * 3 + 2] = (Math.random() - 0.5) * 0.6;
      seed[i] = Math.random();
    }
    this.fireflyPos = pos;
    this.fireflyVel = vel;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    geo.setAttribute("aSeed", new THREE.BufferAttribute(seed, 1));
    this.fireflyMat = sizedPoints({
      size: 0.06,
      colorA: 0xffe4a0,
      colorB: 0xff9060,
      split: 0.6,
      alpha: 0,
      fadeNear: 15,
      fadeFar: 60,
      flutter: 0,
      drift: this.reducedMotion ? 0 : 1,
    });
    this.fireflies = new THREE.Points(geo, this.fireflyMat);
    this.fireflies.frustumCulled = false;
    this.scene.add(this.fireflies);
  }

  private updateFireflies(dt: number): void {
    if (this.reducedMotion) return;
    const p = this.fireflyPos;
    const v = this.fireflyVel;
    const count = p.length / 3;
    for (let i = 0; i < count; i++) {
      const o = i * 3;
      p[o] += v[o] * dt;
      p[o + 1] += v[o + 1] * dt;
      p[o + 2] += v[o + 2] * dt;
      // Gentle drift change
      v[o] += (Math.random() - 0.5) * 0.3 * dt;
      v[o + 1] += (Math.random() - 0.5) * 0.15 * dt;
      v[o + 2] += (Math.random() - 0.5) * 0.3 * dt;
      // Clamp velocity
      v[o] *= 0.995;
      v[o + 1] *= 0.995;
      v[o + 2] *= 0.995;
      // Keep in bounds
      if (p[o] > 55) v[o] = -Math.abs(v[o]);
      if (p[o] < -55) v[o] = Math.abs(v[o]);
      if (p[o + 1] < 2) v[o + 1] = Math.abs(v[o + 1]);
      if (p[o + 1] > 22) v[o + 1] = -Math.abs(v[o + 1]);
      if (p[o + 2] > 45) v[o + 2] = -Math.abs(v[o + 2]);
      if (p[o + 2] < -45) v[o + 2] = Math.abs(v[o + 2]);
    }
    (this.fireflies.geometry.getAttribute("position") as THREE.BufferAttribute).needsUpdate = true;
    // Visible in day, fade out at night
    this.fireflyMat.uniforms.uAlpha.value = this.light * 0.6;
  }

  private createBirds(): void {
    const BIRD_COUNT = 8;
    this.birdGroup = new THREE.Group();
    this.birdGroup.name = "birds";
    const wingGeo = new THREE.BufferGeometry();
    wingGeo.setAttribute("position", new THREE.BufferAttribute(new Float32Array([0, 0, 0, 0.5, 0.15, -0.1]), 3));
    const wingMat = new THREE.LineBasicMaterial({ color: 0x1a1a1d });

    for (let i = 0; i < BIRD_COUNT; i++) {
      const root = new THREE.Group();
      const wingL = new THREE.Mesh();
      const wingR = new THREE.Mesh();
      // Each wing is a simple line
      const lineL = new THREE.Line(wingGeo, wingMat);
      const lineR = new THREE.Line(wingGeo.clone(), wingMat);
      lineR.scale.x = -1;
      root.add(lineL, lineR);
      // Store mesh refs as the line objects for flapping
      (wingL as unknown as { ref: THREE.Line }).ref = lineL;
      (wingR as unknown as { ref: THREE.Line }).ref = lineR;

      const cx = (Math.random() - 0.5) * 60;
      const cz = (Math.random() - 0.5) * 50;
      const radius = 8 + Math.random() * 20;
      const y = 14 + Math.random() * 12;

      root.position.set(cx + radius, y, cz);
      this.birdGroup.add(root);

      this.birds.push({
        root,
        wingL: lineL as unknown as THREE.Mesh,
        wingR: lineR as unknown as THREE.Mesh,
        cx, cz, radius,
        angle: Math.random() * Math.PI * 2,
        speed: 0.15 + Math.random() * 0.2,
        y,
        flapSpeed: 3 + Math.random() * 2,
        phase: Math.random() * Math.PI * 2,
      });
    }
    this.scene.add(this.birdGroup);
  }

  private updateBirds(dt: number, t: number): void {
    const alpha = this.light;
    this.birdGroup.visible = alpha > 0.15;
    if (!this.birdGroup.visible) return;

    for (const b of this.birds) {
      b.angle += b.speed * dt;
      const x = b.cx + Math.cos(b.angle) * b.radius;
      const z = b.cz + Math.sin(b.angle) * b.radius;
      const y = b.y + Math.sin(t * 0.3 + b.phase) * 1.5;
      b.root.position.set(x, y, z);
      // Face direction of travel
      b.root.rotation.y = -b.angle + Math.PI / 2;
      // Flap wings
      const flap = Math.sin(t * b.flapSpeed + b.phase) * 0.4;
      (b.wingL as unknown as THREE.Line).rotation.z = flap;
      (b.wingR as unknown as THREE.Line).rotation.z = -flap;
    }
  }

  /**
   * Cut the tatami at the dojo stand: a red slash flashes across it and, if the
   * roll is whole, its top half slides off along the cut and falls; a fresh
   * roll sets back after a moment. Cuts while it is down only flash.
   */
  cut(): void {
    this.cutCount++;
    this.slashT = 0;
    if (this.cutT < 0) this.cutT = 0;
    if (!this.reducedMotion) this.shakeT = 0.18;
  }

  /** Small camera kick after a cut (zero under reduced motion). */
  shakeOffset(): THREE.Vector3 {
    if (this.shakeT <= 0) return this.shakeVec.set(0, 0, 0);
    const k = (this.shakeT / 0.18) * 0.035;
    return this.shakeVec.set(Math.sin(this.shakeT * 160) * k, Math.cos(this.shakeT * 130) * k * 0.6, 0);
  }

  private updateCut(dt: number): void {
    const stand = this.build.cutStand;
    if (!stand) return;
    this.shakeT = Math.max(0, this.shakeT - dt);

    // Slash: sweeps in, flares, fades (0.32 s).
    if (this.slashT >= 0) {
      this.slashT += dt;
      const u = this.slashT / 0.32;
      stand.slashMat.opacity = u >= 1 ? 0 : Math.sin(Math.PI * Math.min(1, u)) * 0.95;
      stand.slash.scale.x = 0.3 + 1.1 * Math.min(1, u * 2.5);
      if (u >= 1) this.slashT = -1;
    }

    const top = stand.top;
    const rest = stand.rest;
    if (this.cutT < 0) return;
    this.cutT += dt;
    const t = this.cutT;
    const SLIDE = 0.22;
    const FALL = 0.7;
    const LIE = 1.9;
    const BACK = 2.25;
    if (this.reducedMotion) {
      // No tumble: the top simply lies beside the stand, then returns.
      const down = t < LIE;
      top.position.set(rest.x, down ? 0.1 : rest.y, rest.z + (down ? 0.6 : 0));
      top.rotation.set(down ? Math.PI / 2 : 0, 0, 0);
      top.scale.setScalar(1);
      if (!down) this.cutT = -1;
    } else if (t < SLIDE) {
      // Slides along the diagonal cut, away from the striker (who stands east).
      const u = t / SLIDE;
      top.position.set(rest.x - 0.04 * u, rest.y - 0.05 * u, rest.z + 0.16 * u);
      top.rotation.set(0.18 * u, 0, 0);
    } else if (t < FALL) {
      // Falls and tips over onto its side.
      const u = (t - SLIDE) / (FALL - SLIDE);
      const ease = u * u;
      top.position.set(rest.x - 0.04 - 0.08 * u, rest.y - 0.05 - (rest.y - 0.05 - 0.1) * ease, rest.z + 0.16 + 0.42 * u);
      top.rotation.set(0.18 + (Math.PI / 2 - 0.18) * Math.min(1, u * 1.3), 0.6 * u, 0);
    } else if (t < LIE) {
      // Rests on the floor, settling with a small bounce.
      const u = (t - FALL) / (LIE - FALL);
      top.position.set(rest.x - 0.12, 0.1 + Math.max(0, Math.sin(u * Math.PI * 3) * 0.03 * (1 - u)), rest.z + 0.58);
      top.rotation.set(Math.PI / 2, 0.6, 0);
      top.scale.setScalar(1);
    } else if (t < BACK) {
      // A fresh roll sets back on the spike.
      const u = (t - LIE) / (BACK - LIE);
      top.position.copy(rest);
      top.rotation.set(0, 0, 0);
      top.scale.set(1, Math.max(0.01, u), 1);
    } else {
      top.position.copy(rest);
      top.rotation.set(0, 0, 0);
      top.scale.setScalar(1);
      this.cutT = -1;
    }
  }

  // ---------------------------------------------------------------------
  //  Arena Gate: gong, braziers, torii, scoreboard
  // ---------------------------------------------------------------------

  private createSparks(): void {
    this.sparkPos = new Float32Array(SPARK_COUNT * 3).fill(-50);
    this.sparkVel = new Float32Array(SPARK_COUNT * 3);
    this.sparkLife = new Float32Array(SPARK_COUNT);
    const seed = new Float32Array(SPARK_COUNT);
    for (let i = 0; i < SPARK_COUNT; i++) seed[i] = Math.random();
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(this.sparkPos, 3));
    geo.setAttribute("aSeed", new THREE.BufferAttribute(seed, 1));
    this.sparkMat = sizedPoints({ size: 0.05, colorA: PALETTE.red, colorB: PALETTE.bone, split: 0.75, alpha: 1, fadeNear: 22, fadeFar: 36, flutter: 1, drift: 0 });
    this.sparks = new THREE.Points(geo, this.sparkMat);
    this.sparks.frustumCulled = false;
    this.scene.add(this.sparks);
  }

  /** Throw embers up out of a fire. */
  private burst(at: THREE.Vector3, count: number): void {
    if (this.reducedMotion) return;
    for (let n = 0; n < count; n++) {
      const i = this.sparkNext;
      this.sparkNext = (this.sparkNext + 1) % SPARK_COUNT;
      const a = Math.random() * Math.PI * 2;
      const r = Math.random() * 0.25;
      this.sparkPos[i * 3] = at.x + Math.cos(a) * r;
      this.sparkPos[i * 3 + 1] = at.y + 0.1;
      this.sparkPos[i * 3 + 2] = at.z + Math.sin(a) * r;
      const out = 0.3 + Math.random() * 0.9;
      this.sparkVel[i * 3] = Math.cos(a) * out;
      this.sparkVel[i * 3 + 1] = 2.2 + Math.random() * 2.4;
      this.sparkVel[i * 3 + 2] = Math.sin(a) * out;
      this.sparkLife[i] = 0.9 + Math.random() * 0.9;
    }
  }

  /** Stoke an arena brazier: it flares and throws up sparks. */
  stoke(index: number): void {
    const b = this.build.arena?.braziers[index];
    if (!b) return;
    b.pulse.boost = 1;
    this.burst(b.at, 26);
  }

  /**
   * Strike the arena gong: the disc swings, shockwave rings roll off its face,
   * both braziers flare and spark, the scoreboard light pulses, the view kicks.
   */
  strikeGong(): void {
    const arena = this.build.arena;
    if (!arena) return;
    this.gongCount++;
    this.scoreFlare = 1;
    for (const b of arena.braziers) {
      b.pulse.boost = 1;
      this.burst(b.at, 14);
    }
    if (this.reducedMotion) return;
    this.gongVel += 1.6;
    this.ringT = 0;
    this.shakeT = 0.22;
  }

  /** The drop from the sky touches down: every fire in the district flares with the shockwave, the arena braziers spark. */
  landed(): void {
    for (const p of this.build.pulses) p.boost = Math.max(p.boost ?? 0, 0.8);
    this.scoreFlare = 1;
    for (const b of this.build.arena?.braziers ?? []) this.burst(b.at, 10);
  }

  /** Current gong swing (radians); for tests. */
  get gongSwing(): number {
    return this.gongAngle;
  }

  private updateArena(dt: number, player: THREE.Vector3): void {
    const arena = this.build.arena;
    if (!arena) return;

    // Gong: a damped pendulum.
    this.gongVel += (-18 * this.gongAngle - 1.6 * this.gongVel) * dt;
    this.gongAngle += this.gongVel * dt;
    arena.gong.rotation.z = this.gongAngle;

    // Shockwave rings, one after another off the gong face.
    if (this.ringT >= 0) {
      this.ringT += dt;
      let alive = false;
      arena.rings.forEach((r, i) => {
        const u = (this.ringT - i * 0.14) / 0.9;
        r.mesh.visible = u > 0 && u < 1;
        if (!r.mesh.visible) return;
        alive = true;
        r.mesh.scale.setScalar(0.55 + 3.4 * u);
        r.mat.opacity = (1 - u) * (1 - u) * 0.9;
      });
      if (!alive && this.ringT > 0.2) this.ringT = -1;
    }

    // Walking under the torii flares its lamp.
    const toriiZ = LANDMARKS.torii.z;
    if (!Number.isNaN(this.lastPlayerZ) && Math.abs(player.x) < LANDMARKS.torii.halfWidth && Math.sign(this.lastPlayerZ - toriiZ) !== Math.sign(player.z - toriiZ)) {
      this.toriiFlare = 1;
      this.toriiCount++;
    }
    this.lastPlayerZ = player.z;
    this.toriiFlare = Math.max(0, this.toriiFlare - dt * 0.7);
    this.scoreFlare = Math.max(0, this.scoreFlare - dt * 0.6);
    arena.toriiLight.intensity = arena.toriiBase * (1 + 2.6 * this.toriiFlare);
    arena.scoreLight.intensity = arena.scoreBase * (1 + 1.8 * this.scoreFlare * (0.6 + 0.4 * Math.sin(this.scoreFlare * 30)));

    // Embers: rise, drift, slow, die (parked far below).
    let live = false;
    for (let i = 0; i < SPARK_COUNT; i++) {
      if (this.sparkLife[i] <= 0) continue;
      live = true;
      this.sparkLife[i] -= dt;
      const o = i * 3;
      this.sparkVel[o + 1] -= 2.4 * dt;
      this.sparkVel[o] *= 1 - 0.8 * dt;
      this.sparkVel[o + 2] *= 1 - 0.8 * dt;
      this.sparkPos[o] += this.sparkVel[o] * dt;
      this.sparkPos[o + 1] += this.sparkVel[o + 1] * dt;
      this.sparkPos[o + 2] += this.sparkVel[o + 2] * dt;
      if (this.sparkLife[i] <= 0) this.sparkPos[o + 1] = -50;
    }
    if (live) (this.sparks.geometry.getAttribute("position") as THREE.BufferAttribute).needsUpdate = true;
  }

  // ---------------------------------------------------------------------
  //  Day / night
  // ---------------------------------------------------------------------

  /** Set lights, fog, sky dome, stars, moon and sun for the current daylight. */
  private applyLight(): void {
    const d = this.light;
    const lerp = THREE.MathUtils.lerp;
    const C = SKY_COLORS;
    this.ambient.intensity = lerp(NIGHT.ambient, DAY.ambient, d);
    this.hemi.intensity = lerp(NIGHT.hemi, DAY.hemi, d);
    this.hemi.color.lerpColors(C.hemiSky[0], C.hemiSky[1], d);
    this.hemi.groundColor.lerpColors(C.hemiGround[0], C.hemiGround[1], d);
    this.keyLight.intensity = lerp(NIGHT.key, DAY.key, d);
    this.keyLight.color.lerpColors(C.key[0], C.key[1], d);
    this.keyLight.position.copy(this.keyDir.copy(MOON_DIR).lerp(SUN_DIR, d).normalize()).multiplyScalar(40);

    this.fog.color.lerpColors(C.fog[0], C.fog[1], d);
    this.fog.near = lerp(NIGHT.fogNear, DAY.fogNear, d);
    this.fog.far = lerp(NIGHT.fogFar, DAY.fogFar, d);
    this.renderer.setClearColor(this.fog.color, 1);
    (this.domeMat.uniforms.uHorizon.value as THREE.Color).copy(this.fog.color);
    (this.domeMat.uniforms.uZenith.value as THREE.Color).lerpColors(C.zenith[0], C.zenith[1], d);

    const dark = 1 - d;
    for (const g of this.build.glows) g.material.opacity = g.base * (1 - 0.85 * d);
    this.starMat.uniforms.uDark.value = dark * dark;
    this.domeMat.uniforms.uDark.value = dark;
    this.atmosphere.setDark(dark);
    this.stars.visible = d < 0.99;
    this.moonSprite.material.opacity = dark;
    this.halo.material.opacity = 0.32 * dark;
    this.moonSprite.visible = this.halo.visible = d < 0.99;
    this.sunSprite.material.opacity = d;
    this.sunHalo.material.opacity = d;
    this.sunSprite.visible = this.sunHalo.visible = d > 0.01;
  }

  // ---------------------------------------------------------------------
  //  Per-frame update
  // ---------------------------------------------------------------------

  update(dt: number, t: number, player: ActorState): void {
    // Daylight follows the clock (checked once a minute) or the pinned mode, easing after a switch.
    const minute = Math.floor(t / 60);
    if (minute !== this.lastClockCheck) {
      this.lastClockCheck = minute;
      this.refreshDaylight();
    }
    if (this.light !== this.lightTarget) {
      const step = this.reducedMotion ? 1 : SKY_FADE * dt;
      this.light = this.light < this.lightTarget ? Math.min(this.lightTarget, this.light + step) : Math.max(this.lightTarget, this.light - step);
      this.applyLight();
    }

    this.cameraRef.set(player.position.x, 1.6, player.position.z);
    this.updateSky(dt, t);
    this.updatePetals(dt, t);
    // Petal size follows the low-resolution buffer (it changes with quality and window size).
    this.petalMat.uniforms.uTime.value = t;
    this.petalMat.uniforms.uHalfHeight.value = this.renderer.domElement.height / 2;
    this.moteMat.uniforms.uTime.value = t;
    this.moteMat.uniforms.uHalfHeight.value = this.renderer.domElement.height / 2;
    this.fireflyMat.uniforms.uTime.value = t;
    this.fireflyMat.uniforms.uHalfHeight.value = this.renderer.domElement.height / 2;
    this.updateFireflies(dt);
    this.updateBirds(dt, t);
    this.updateCut(dt);
    this.sparkMat.uniforms.uTime.value = t;
    this.sparkMat.uniforms.uHalfHeight.value = this.renderer.domElement.height / 2;
    this.updateArena(dt, player.position);

    // Water ripples drift
    this.build.water.texture.offset.x = (t * 0.02) % 1;
    this.build.water.texture.offset.y = (t * 0.005) % 1;
    this.build.pondRipple.offset.x = (t * 0.012) % 1;
    this.build.pondRipple.offset.y = (-t * 0.008) % 1;

    // Neon flicker
    if (!this.reducedMotion) {
      for (const n of this.build.neons) {
        const slot = Math.floor((t + n.seed) * 14);
        const r = hash(slot + n.seed);
        let f = 0.94 + 0.06 * Math.sin(t * 9 + n.seed);
        if (r < 0.05 * n.amount) f = 0.25;
        else if (r < 0.1 * n.amount) f = 0.6;
        n.material.color.copy(n.base).multiplyScalar(f);
      }
    }

    // Pulses (fires, furnace)
    for (const p of this.build.pulses) {
      const s = this.reducedMotion
        ? 1
        : 0.82 + 0.18 * Math.sin(t * p.speed + p.phase) + 0.07 * Math.sin(t * p.speed * 2.3 + p.phase * 3.1);
      // A gong strike or stoking flares a fire for a moment (boost decays).
      const b = p.boost ?? 0;
      if (b > 0) p.boost = Math.max(0, b - dt * 0.6);
      p.materials.forEach((m, i) => m.color.copy(p.baseColors[i]).multiplyScalar(0.7 + 0.3 * s + 0.5 * b));
      if (p.light) p.light.intensity = p.baseIntensity * s * (1 + 1.8 * b);
      if (p.scaleTarget) {
        const base = this.pulseScales.get(p.scaleTarget);
        const g = 1 + 0.25 * b;
        if (base) p.scaleTarget.scale.set(base.x * (0.9 + 0.2 * s) * g, base.y * (0.75 + 0.45 * s) * (1 + 0.55 * b), base.z * (0.9 + 0.2 * s) * g);
      }
    }

    this.updateDrone(dt, t, player);
    this.updateCat(dt, t);
    this.koi.update(dt, t, player.position);
    this.updateRigs(dt, t);

    if (this.quality === "high") {
      for (const pair of this.pairs) syncTree(pair.src, pair.dst);
    }
  }

  private updateDrone(dt: number, t: number, player: ActorState): void {
    const h = player.yaw;
    const fx = Math.sin(h);
    const fz = Math.cos(h);
    // Ahead and to the right of the view, above eye level, trailing with lag
    // so it drifts in and out of frame as you turn.
    const tx = player.position.x + fx * 2.8 - fz * 1.6;
    const tz = player.position.z + fz * 2.8 + fx * 1.6;
    const below = groundY(player.position.x, player.position.z);
    // Nothing reflects underground: the mirrored street would hang inside the cave.
    this.dynMirror.visible = this.quality === "high" && below === 0;
    const ty = below + 2.7 + (this.reducedMotion ? 0 : Math.sin(t * 2.1) * 0.12);
    if (this.dronePos.lengthSq() === 0) this.dronePos.set(tx, ty, tz);
    const k = 1 - Math.exp(-1.6 * dt);
    this.dronePos.x += (tx - this.dronePos.x) * k;
    this.dronePos.y += (ty - this.dronePos.y) * k;
    this.dronePos.z += (tz - this.dronePos.z) * k;
    this.drone.root.position.copy(this.dronePos);
    // The eye looks back at the ronin.
    const faceYaw = Math.atan2(player.position.x - this.dronePos.x, player.position.z - this.dronePos.z);
    this.droneYaw += shortestAngle(this.droneYaw, faceYaw) * Math.min(1, 3 * dt);
    this.drone.root.rotation.y = this.droneYaw;
    this.drone.root.rotation.z = Math.sin(t * 1.3) * 0.05;
    const blink = this.reducedMotion ? 1 : hash(Math.floor(t * 3)) < 0.1 ? 0.2 : 1;
    (this.drone.eye.material as THREE.MeshBasicMaterial).color.setHex(PALETTE.red).multiplyScalar(blink);
    this.drone.light.intensity = 4 * blink;
  }

  private updateCat(dt: number, t: number): void {
    const root = this.cat.root;
    if (this.catPath && this.catPath.length) {
      const target = this.catPath[0];
      const dx = target.x - root.position.x;
      const dz = target.z - root.position.z;
      const d = Math.hypot(dx, dz);
      const step = 1.6 * dt;
      if (d < 0.1) {
        this.catPath.shift();
      } else {
        const m = Math.min(step, d);
        root.position.x += (dx / d) * m;
        root.position.z += (dz / d) * m;
        const want = Math.atan2(dx, dz);
        this.catHeading += shortestAngle(this.catHeading, want) * Math.min(1, 8 * dt);
        root.rotation.y = this.catHeading;
        this.catPhase += dt * 12;
        this.cat.legs.forEach((l, i) => {
          l.rotation.x = Math.sin(this.catPhase + (i % 2) * Math.PI) * 0.5;
        });
      }
      if (!this.catPath.length) {
        this.catWait = 1.5 + Math.random() * 4;
        this.cat.legs.forEach((l) => (l.rotation.x = 0));
      }
    } else {
      this.catWait -= dt;
      if (this.catWait <= 0) {
        const r = ZONE_BY_ID.crossroads.rect;
        const tx = r.x0 + 2 + Math.random() * (r.x1 - r.x0 - 4);
        const tz = r.z0 + 2 + Math.random() * (r.z1 - r.z0 - 4);
        this.catPath = this.grid.findPath({ x: root.position.x, z: root.position.z }, { x: tx, z: tz });
        if (!this.catPath) this.catWait = 2;
      }
    }
    this.cat.tail.rotation.x = 0.5 + Math.sin(t * 2.2) * 0.25;
    this.cat.tail.rotation.z = Math.sin(t * 1.4) * 0.3;
  }

  dispose(): void {
    this.stars.geometry.dispose();
    this.starMat.dispose();
    this.moonTex.dispose();
    this.haloTex.dispose();
    this.moonSprite.material.dispose();
    this.halo.material.dispose();
    this.dome.geometry.dispose();
    this.domeMat.dispose();
    this.sunTex.dispose();
    this.sunHaloTex.dispose();
    this.sunSprite.material.dispose();
    this.sunHalo.material.dispose();
    for (const s of this.shooting) {
      s.line.geometry.dispose();
      (s.line.material as THREE.Material).dispose();
    }
    this.petals.geometry.dispose();
    (this.petals.material as THREE.Material).dispose();
    this.koi.dispose();
    this.atmosphere.dispose();
    this.motes.geometry.dispose();
    this.moteMat.dispose();
    this.fireflies.geometry.dispose();
    this.fireflyMat.dispose();
    for (const b of this.birds) {
      b.root.traverse((o) => { if ((o as THREE.Line).geometry) (o as THREE.Line).geometry.dispose(); });
    }
    this.sparks.geometry.dispose();
    this.sparkMat.dispose();
  }
}

export function shortestAngle(from: number, to: number): number {
  let d = (to - from) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}

/** Copy local transforms from one hierarchy to a structurally identical clone. */
export function syncTree(src: THREE.Object3D, dst: THREE.Object3D): void {
  dst.position.copy(src.position);
  dst.rotation.copy(src.rotation);
  dst.scale.copy(src.scale);
  dst.visible = src.visible;
  const n = Math.min(src.children.length, dst.children.length);
  for (let i = 0; i < n; i++) syncTree(src.children[i], dst.children[i]);
}
