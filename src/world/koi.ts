/**
 * Koi for the pond at the crossroads.
 *
 * Each fish is one mesh (one draw call): boxes merged with vertex colours for
 * the markings, and a vertex-shader tail wiggle driven by per-fish uniforms.
 * A small school simulation keeps them wandering the pond, steering round
 * each other and the rock in the shallows. When the player stands at the rim
 * they crowd the near edge and face up, the way real koi expect food.
 *
 * Colours stay on the palette: kohaku and tancho in bone and red, all-red,
 * showa and karasu in onyx, a platinum ogon in steel.
 */

import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { PALETTE } from "./build";
import { POND, POND_SHALLOWS_ROCK, pointInPolygon, pondAngleTo, pondOutline, pondPoint, type Pt } from "./map";

/** Gather when the player is this close to the outer rim. */
const GATHER_RANGE = 1.9;
const TURN_MAX = 1.7;
const GATHER_SPEED = 0.5;

// ---------------------------------------------------------------------------
//  Geometry (nominal length 1, +z forward, y = 0 on the body's centre line)
// ---------------------------------------------------------------------------

interface Seg {
  w: number;
  h: number;
  /** Front and back of the segment along z. */
  z0: number;
  z1: number;
}

const HEAD: Seg = { w: 0.17, h: 0.13, z0: 0.47, z1: 0.3 };
const FRONT: Seg = { w: 0.25, h: 0.18, z0: 0.32, z1: 0.02 };
const REAR: Seg = { w: 0.19, h: 0.14, z0: 0.04, z1: -0.24 };
const STEM: Seg = { w: 0.1, h: 0.08, z0: -0.22, z1: -0.36 };
const SEGS = { head: HEAD, front: FRONT, rear: REAR, stem: STEM };
type SegName = keyof typeof SEGS;

/** A marking laid over the top and upper flanks of one segment (z range inside it). */
interface Mark {
  seg: SegName;
  z0?: number;
  z1?: number;
  color: number;
  /** A small square spot on top only (tancho). */
  spot?: boolean;
}

interface Variety {
  name: string;
  body: number;
  fins: number;
  marks: Mark[];
}

const CHARCOAL = PALETTE.charcoal;

const VARIETIES: Variety[] = [
  { name: "kohaku", body: PALETTE.bone, fins: PALETTE.bone, marks: [{ seg: "head", color: PALETTE.red }, { seg: "front", z0: 0.24, z1: 0.06, color: PALETTE.red }, { seg: "rear", z0: -0.02, z1: -0.17, color: PALETTE.red }] },
  { name: "tancho", body: PALETTE.bone, fins: PALETTE.bone, marks: [{ seg: "head", spot: true, color: PALETTE.red }] },
  { name: "aka", body: PALETTE.red, fins: PALETTE.crimson, marks: [{ seg: "front", z0: 0.26, z1: 0.04, color: PALETTE.crimson }] },
  { name: "showa", body: CHARCOAL, fins: PALETTE.bone, marks: [{ seg: "head", color: PALETTE.red }, { seg: "front", z0: 0.3, z1: 0.12, color: PALETTE.red }, { seg: "rear", z0: 0.0, z1: -0.16, color: PALETTE.bone }] },
  { name: "kohaku", body: PALETTE.bone, fins: PALETTE.bone, marks: [{ seg: "front", z0: 0.3, z1: 0.14, color: PALETTE.red }, { seg: "rear", z0: 0.02, z1: -0.2, color: PALETTE.red }] },
  { name: "ogon", body: PALETTE.steel, fins: PALETTE.steel, marks: [{ seg: "head", color: PALETTE.bone }] },
  { name: "sanke", body: PALETTE.bone, fins: PALETTE.bone, marks: [{ seg: "front", z0: 0.28, z1: 0.05, color: PALETTE.red }, { seg: "rear", z0: -0.06, z1: -0.12, color: PALETTE.onyx }] },
  { name: "karasu", body: CHARCOAL, fins: PALETTE.crimson, marks: [] },
  { name: "tancho", body: PALETTE.bone, fins: PALETTE.bone, marks: [{ seg: "head", spot: true, color: PALETTE.red }, { seg: "stem", color: PALETTE.red }] },
];

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();

function part(w: number, h: number, d: number, x: number, y: number, z: number, ry: number, hex: number): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(1, 1, 1).toNonIndexed();
  g.deleteAttribute("uv");
  _e.set(0, ry, 0);
  _m.compose(_p.set(x, y, z), _q.setFromEuler(_e), _s.set(w, h, d));
  g.applyMatrix4(_m);
  const c = new THREE.Color(hex);
  const n = g.getAttribute("position").count;
  const col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    col[i * 3] = c.r;
    col[i * 3 + 1] = c.g;
    col[i * 3 + 2] = c.b;
  }
  g.setAttribute("color", new THREE.BufferAttribute(col, 3));
  return g;
}

function segPart(s: Seg, hex: number, z0 = s.z0, z1 = s.z1, widen = 0, raise = 0, hScale = 1): THREE.BufferGeometry {
  const h = s.h * hScale;
  return part(s.w + widen, h, z0 - z1, 0, s.h / 2 - h / 2 + raise, (z0 + z1) / 2, 0, hex);
}

function koiGeometry(v: Variety): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (const s of Object.values(SEGS)) parts.push(segPart(s, v.body));
  // fins: swept-back pectorals, a dorsal ridge, a two-lobed tail laid flat so it reads from above
  for (const side of [-1, 1]) {
    parts.push(part(0.15, 0.016, 0.1, side * 0.17, -0.05, 0.2, side * 0.55, v.fins));
    parts.push(part(0.13, 0.018, 0.23, side * 0.065, 0.0, -0.45, side * 0.38, v.fins));
    parts.push(part(0.02, 0.03, 0.03, side * 0.086, 0.025, 0.42, 0, PALETTE.onyx));
  }
  parts.push(part(0.024, 0.05, 0.26, 0, FRONT.h / 2 + 0.02, -0.02, 0, v.fins));
  for (const m of v.marks) {
    const s = SEGS[m.seg];
    if (m.spot) {
      parts.push(part(0.09, 0.02, 0.08, 0, s.h / 2 + 0.002, (s.z0 + s.z1) / 2 - 0.01, 0, m.color));
    } else {
      // Slightly wider and taller than the body so it wraps the top and upper flanks.
      parts.push(segPart(s, m.color, m.z0 ?? s.z0 + 0.004, m.z1 ?? s.z1 - 0.004, 0.012, 0.008, 0.6));
    }
  }
  const merged = mergeGeometries(parts, false);
  for (const p of parts) p.dispose();
  if (!merged) throw new Error("koi geometry merge failed");
  merged.computeBoundingSphere();
  return merged;
}

interface KoiUniforms {
  uPhase: { value: number };
  uAmp: { value: number };
  uBend: { value: number };
}

/** Lambert with vertex colours, plus a tail wiggle and a turn bend in the vertex shader. */
function koiMaterial(u: KoiUniforms): THREE.MeshLambertMaterial {
  const m = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, emissive: 0x2a2a2a });
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uPhase = u.uPhase;
    shader.uniforms.uAmp = u.uAmp;
    shader.uniforms.uBend = u.uBend;
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nuniform float uPhase;\nuniform float uAmp;\nuniform float uBend;")
      .replace(
        "#include <begin_vertex>",
        "#include <begin_vertex>\n" +
          "float koiTail = clamp((0.14 - position.z) / 0.7, 0.0, 1.0);\n" +
          "transformed.x += sin(uPhase + position.z * 7.0) * uAmp * koiTail * koiTail + uBend * position.z * position.z;",
      );
  };
  return m;
}

// ---------------------------------------------------------------------------
//  School simulation
// ---------------------------------------------------------------------------

interface Koi {
  mesh: THREE.Mesh;
  u: KoiUniforms;
  len: number;
  x: number;
  z: number;
  y: number;
  heading: number;
  speed: number;
  cruise: number;
  turn: number;
  tx: number;
  tz: number;
  /** Seconds left gliding before picking a new spot. */
  rest: number;
  seed: number;
  /** Place in the crowd at the rim: offset along the edge and inward. */
  crowd: [number, number];
}

function wrap(a: number): number {
  let d = a % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}

export class KoiPond {
  readonly group = new THREE.Group();
  /** True while the koi are crowding the rim where the player stands. */
  gathering = false;

  private readonly fish: Koi[] = [];
  private readonly swim: Pt[] = pondOutline(POND.rim + POND.swimInset, 40);
  private readonly bbox: { x0: number; x1: number; z0: number; z1: number };
  private readonly reducedMotion: boolean;
  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly materials: THREE.Material[] = [];

  constructor(opts: { reducedMotion: boolean }) {
    this.reducedMotion = opts.reducedMotion;
    this.group.name = "koi";
    const xs = this.swim.map((p) => p.x);
    const zs = this.swim.map((p) => p.z);
    this.bbox = { x0: Math.min(...xs), x1: Math.max(...xs), z0: Math.min(...zs), z1: Math.max(...zs) };

    VARIETIES.forEach((v, i) => {
      const geo = koiGeometry(v);
      const u: KoiUniforms = { uPhase: { value: Math.random() * 6 }, uAmp: { value: 0.05 }, uBend: { value: 0 } };
      const mat = koiMaterial(u);
      const mesh = new THREE.Mesh(geo, mat);
      mesh.name = `koi-${v.name}`;
      const len = 0.56 + ((i * 37) % 9) * 0.03;
      mesh.scale.setScalar(len);
      this.group.add(mesh);
      this.geometries.push(geo);
      this.materials.push(mat);
      const p = this.randomPoint();
      const t = this.randomPoint();
      this.fish.push({
        mesh,
        u,
        len,
        x: p.x,
        z: p.z,
        y: 0.17 + ((i * 13) % 5) * 0.01,
        heading: Math.random() * Math.PI * 2,
        speed: 0,
        cruise: 0.2 + ((i * 7) % 5) * 0.04,
        turn: 0,
        tx: t.x,
        tz: t.z,
        rest: 0,
        seed: i * 1.7,
        crowd: [((i % 5) - 2) * 0.62 + (i >= 5 ? 0.31 : 0), Math.floor(i / 5) * 0.95 + (i % 2) * 0.18],
      });
    });
    this.place();
  }

  /** Ground positions of every koi (diagnostics and tests). */
  positions(): Pt[] {
    return this.fish.map((f) => ({ x: f.x, z: f.z }));
  }

  /** True if a ground point is open water the koi can use. */
  inSwim(x: number, z: number): boolean {
    if (!pointInPolygon(this.swim, x, z)) return false;
    const r = POND_SHALLOWS_ROCK;
    return Math.hypot(x - r.x, z - r.z) > r.r + 0.18;
  }

  private randomPoint(): Pt {
    for (let k = 0; k < 40; k++) {
      const x = this.bbox.x0 + Math.random() * (this.bbox.x1 - this.bbox.x0);
      const z = this.bbox.z0 + Math.random() * (this.bbox.z1 - this.bbox.z0);
      if (this.inSwim(x, z)) return { x, z };
    }
    return { x: POND.x, z: POND.z };
  }

  update(dt: number, t: number, player: THREE.Vector3): void {
    // Is the player standing at the rim?
    const a = pondAngleTo(player.x, player.z);
    const rimPt = pondPoint(a, 0);
    const out = Math.hypot(player.x - POND.x, player.z - POND.z) - Math.hypot(rimPt.x - POND.x, rimPt.z - POND.z);
    const wasGathering = this.gathering;
    this.gathering = out < GATHER_RANGE;

    let gx = 0;
    let gz = 0;
    let tanX = 0;
    let tanZ = 0;
    if (this.gathering) {
      const g = pondPoint(a, POND.rim + POND.swimInset + 0.12);
      gx = g.x;
      gz = g.z;
      const nx = POND.x - gx;
      const nz = POND.z - gz;
      const nl = Math.hypot(nx, nz) || 1;
      tanX = -nz / nl;
      tanZ = nx / nl;
    } else if (wasGathering) {
      for (const f of this.fish) {
        const p = this.randomPoint();
        f.tx = p.x;
        f.tz = p.z;
        f.rest = 0;
      }
    }

    const slow = this.reducedMotion ? 0.5 : 1;
    for (const f of this.fish) {
      let want: number;
      if (this.gathering) {
        // A loose crowd along the near edge, a little way in.
        const nx = POND.x - gx;
        const nz = POND.z - gz;
        const nl = Math.hypot(nx, nz) || 1;
        let tx = gx + tanX * f.crowd[0] + (nx / nl) * f.crowd[1];
        let tz = gz + tanZ * f.crowd[0] + (nz / nl) * f.crowd[1];
        if (!this.inSwim(tx, tz)) {
          tx = gx + (nx / nl) * (f.crowd[1] + 0.3);
          tz = gz + (nz / nl) * (f.crowd[1] + 0.3);
        }
        f.tx = tx;
        f.tz = tz;
        const d = Math.hypot(f.tx - f.x, f.tz - f.z);
        want = d < 0.3 ? 0.05 : Math.min(GATHER_SPEED, 0.12 + d * 0.5);
      } else {
        const d = Math.hypot(f.tx - f.x, f.tz - f.z);
        if (d < 0.4) {
          f.rest -= dt;
          if (f.rest <= 0) {
            const p = this.randomPoint();
            f.tx = p.x;
            f.tz = p.z;
            f.rest = 0.6 + Math.random() * 2.5;
          }
          want = f.cruise * 0.35;
        } else want = f.cruise;
      }
      want *= slow;

      // Steering: toward the target, away from neighbours, the wall and the rock.
      let vx = f.tx - f.x;
      let vz = f.tz - f.z;
      const vl = Math.hypot(vx, vz) || 1;
      vx /= vl;
      vz /= vl;
      if (this.gathering && Math.hypot(f.tx - f.x, f.tz - f.z) < 0.3) {
        // Arrived: face the player, mouths up.
        const px = player.x - f.x;
        const pz = player.z - f.z;
        const pl = Math.hypot(px, pz) || 1;
        vx = px / pl;
        vz = pz / pl;
      }
      for (const o of this.fish) {
        if (o === f) continue;
        const dx = f.x - o.x;
        const dz = f.z - o.z;
        const d = Math.hypot(dx, dz);
        const min = (f.len + o.len) * 0.45;
        if (d > 0 && d < min) {
          const w = ((min - d) / min) * 2.2;
          vx += (dx / d) * w;
          vz += (dz / d) * w;
        }
      }
      const fx = Math.sin(f.heading);
      const fz = Math.cos(f.heading);
      const look = 0.35 + f.speed * 1.2;
      if (!this.inSwim(f.x + fx * look, f.z + fz * look)) {
        vx += (POND.x - f.x) * 0.9;
        vz += (POND.z - f.z) * 0.9;
      }
      const wantHeading = Math.atan2(vx, vz);
      const dh = wrap(wantHeading - f.heading);
      const turn = THREE.MathUtils.clamp(dh * 2.2, -TURN_MAX, TURN_MAX);
      f.turn += (turn - f.turn) * Math.min(1, 6 * dt);
      f.heading += f.turn * dt * slow;
      f.speed += (want - f.speed) * Math.min(1, 1.6 * dt);

      const nx = f.x + Math.sin(f.heading) * f.speed * dt;
      const nz = f.z + Math.cos(f.heading) * f.speed * dt;
      if (this.inSwim(nx, nz)) {
        f.x = nx;
        f.z = nz;
      } else {
        f.speed *= 0.5;
        f.heading += Math.sign(dh || 1) * 1.5 * dt;
      }

      f.u.uPhase.value += dt * (2.2 + f.speed * 16) * slow;
      f.u.uAmp.value = 0.03 + f.speed * 0.1;
      f.u.uBend.value = THREE.MathUtils.clamp(f.turn * 0.12, -0.2, 0.2);
      f.mesh.position.set(f.x, f.y + Math.sin(t * 0.8 + f.seed) * 0.012, f.z);
      f.mesh.rotation.y = f.heading;
      f.mesh.rotation.z = THREE.MathUtils.clamp(-f.turn * 0.08, -0.15, 0.15);
    }
  }

  private place(): void {
    for (const f of this.fish) {
      f.mesh.position.set(f.x, f.y, f.z);
      f.mesh.rotation.y = f.heading;
    }
  }

  dispose(): void {
    for (const g of this.geometries) g.dispose();
    for (const m of this.materials) m.dispose();
  }
}
