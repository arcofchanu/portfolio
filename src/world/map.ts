/**
 * District layout: zones, roads, slot positions, prop placement and the
 * 1 m walk grid with A* pathfinding.
 *
 * World coordinates: x runs west → east (-45 .. 45), z runs north → south
 * (-35 .. 35). North is -z. Ground is y = 0, except in the cave (groundY).
 */

export const WORLD = {
  minX: -45,
  maxX: 45,
  minZ: -35,
  maxZ: 35,
  w: 90,
  d: 70,
} as const;

export type ZoneId =
  | "dojo"
  | "crossroads"
  | "arena"
  | "shrine"
  | "archive"
  | "forge"
  | "cave";

export type GroundKind =
  | "paving"
  | "tatami"
  | "gravel"
  | "grid"
  | "scorched"
  | "cracked";

export interface Rect {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
}

export interface Zone {
  id: ZoneId;
  name: string;
  kanji: string;
  rect: Rect;
  ground: GroundKind;
}

export interface Pt {
  x: number;
  z: number;
}

export const ZONES: Zone[] = [
  { id: "crossroads", name: "Crossroads", kanji: "辻", rect: { x0: -12, z0: -12, x1: 12, z1: 12 }, ground: "paving" },
  { id: "dojo", name: "Dojo", kanji: "道場", rect: { x0: -7, z0: 14, x1: 7, z1: 24 }, ground: "tatami" },
  { id: "arena", name: "Arena Gate", kanji: "門", rect: { x0: -14, z0: -35, x1: 14, z1: -18 }, ground: "paving" },
  { id: "shrine", name: "Shrine of Blades", kanji: "刃", rect: { x0: -44, z0: -14, x1: -20, z1: 6 }, ground: "gravel" },
  { id: "archive", name: "Scroll Archive", kanji: "巻", rect: { x0: 20, z0: -14, x1: 44, z1: 6 }, ground: "grid" },
  { id: "forge", name: "Forge", kanji: "鍛", rect: { x0: -44, z0: 14, x1: -22, z1: 32 }, ground: "scorched" },
  { id: "cave", name: "Hidden Cave", kanji: "窟", rect: { x0: 22, z0: 14, x1: 44, z1: 32 }, ground: "cracked" },
];

export const ZONE_BY_ID: Record<ZoneId, Zone> = Object.fromEntries(
  ZONES.map((z) => [z.id, z]),
) as Record<ZoneId, Zone>;

/** Paved connectors between zones (all walkable). */
export const ROADS: Rect[] = [
  { x0: -3, z0: -18, x1: 3, z1: -12 }, // north road, crosses the canal on the bridge
  { x0: -2, z0: 12, x1: 2, z1: 14 }, // crossroads → dojo door
  { x0: -20, z0: -2, x1: -12, z1: 2 }, // west road → shrine
  { x0: 12, z0: -2, x1: 20, z1: 2 }, // east road → archive
  { x0: -12, z0: 12, x1: -8, z1: 24 }, // south-west corridor
  { x0: -22, z0: 19, x1: -8, z1: 23 }, // → forge
  { x0: 8, z0: 12, x1: 12, z1: 24 }, // south-east corridor
  { x0: 8, z0: 19, x1: 22, z1: 23 }, // → hidden cave
];

export const CANAL: Rect = { x0: -16, z0: -17, x1: 16, z1: -14 };
export const BRIDGE: Rect = { x0: -3, z0: -17.5, x1: 3, z1: -13.5 };

export const SPAWN = { x: 0, z: 20, heading: Math.PI };

/** Dojo door opening on the north wall (x range). */
export const DOJO_DOOR = { x0: -2, x1: 2 };

/** Physical slot positions. Panels still list everything beyond these. */
export const SLOTS = {
  racks: Array.from({ length: 7 }, (_, k) => ({ x: -42.5, z: -9 + k * 2 })),
  shelves: Array.from({ length: 7 }, (_, k) => ({ x: 42.5, z: -9 + k * 2 })),
  benches: Array.from({ length: 6 }, (_, k) => ({ x: -42 + k * 3.4, z: 16.5 })),
  chests: [
    { x: 35.4, z: 16.5 },
    { x: 38.5, z: 15.8 },
    { x: 41.5, z: 17.5 },
    { x: 42.5, z: 21.5 },
    { x: 42.2, z: 25.5 },
    { x: 39.5, z: 29.5 },
    { x: 35.6, z: 28.6 },
  ],
};

/** The cave: steps go down eastwards between z0 and z1, from x0 (street level) to x1 (the chamber floor). */
export const CAVE = {
  floorY: -4,
  x0: 22.5,
  x1: 31.5,
  z0: 18.8,
  z1: 23.2,
  /** Where the roof starts. */
  mouthX: 27.2,
  chamber: { x: 37.9, z: 23, rx: 6.6, rz: 9.1 },
} as const;

/** The crystal in the middle of the chamber, under the hole in its roof. */
export const CAVE_HEART: Pt = { x: 37.6, z: 22.8 };

/** Point at angle `a` on a rounded-square outline. */
export function caveOutline(a: number, cx: number, cz: number, rx: number, rz: number): Pt {
  const f = (v: number): number => Math.sign(v) * Math.pow(Math.abs(v), 2 / 2.6);
  return { x: cx + rx * f(Math.cos(a)), z: cz + rz * f(Math.sin(a)) };
}

/** Is the point inside the chamber, at least `inset` metres from its wall line? */
function inChamber(x: number, z: number, inset = 0): boolean {
  const c = CAVE.chamber;
  return Math.pow(Math.abs(x - c.x) / (c.rx - inset), 2.6) + Math.pow(Math.abs(z - c.z) / (c.rz - inset), 2.6) < 1;
}

/** Height of the ground: 0 in the streets, falling to CAVE.floorY down the cave steps. */
export function groundY(x: number, z: number): number {
  if (x <= CAVE.x0) return 0;
  if (z > CAVE.z0 && z < CAVE.z1 && x < CAVE.x1 + 1) return Math.max(CAVE.floorY, (CAVE.floorY * (x - CAVE.x0)) / (CAVE.x1 - CAVE.x0));
  return inChamber(x, z) ? CAVE.floorY : 0;
}

/**
 * Raised koi pond at the centre of the crossroads (and of the district).
 * A ring of coping stones holds the water above the paving, so nothing has
 * to be cut out of the ground plane.
 */
export const POND = {
  x: 0,
  z: 0,
  /** Outer half-extents of the stone rim (x west-east, z north-south). */
  rx: 3.7,
  rz: 3.0,
  /** Coping width: the water starts this far inside the outer edge. */
  rim: 0.5,
  /** Top of the coping stones. */
  rimHeight: 0.4,
  waterY: 0.28,
  bedY: 0.03,
  /** Koi keep this far from the inner wall. */
  swimInset: 0.4,
} as const;

/** A rock standing in the pond's southern shallows; the koi steer round it. */
export const POND_SHALLOWS_ROCK = { x: POND.x - 0.6, z: POND.z + 2.3, r: 0.3 } as const;

/**
 * Pond outline as a closed polygon (no repeated end point), `inset` metres
 * inside the outer edge of the rim. A gentle wobble keeps it from reading as
 * a perfect ellipse.
 */
export function pondOutline(inset = 0, segments = 28): Pt[] {
  const out: Pt[] = [];
  for (let i = 0; i < segments; i++) out.push(pondPoint((i / segments) * Math.PI * 2, inset));
  return out;
}

/** Point on the pond outline at parameter angle `a`, `inset` metres inside the outer edge. */
export function pondPoint(a: number, inset = 0): Pt {
  const w = 1 + 0.045 * Math.sin(3 * a + 0.6) + 0.03 * Math.sin(5 * a + 2.1);
  return { x: POND.x + (POND.rx * w - inset) * Math.cos(a), z: POND.z + (POND.rz * w - inset) * Math.sin(a) };
}

/** Outline parameter angle facing a ground point (inverse of the ellipse scaling). */
export function pondAngleTo(x: number, z: number): number {
  return Math.atan2((z - POND.z) / POND.rz, (x - POND.x) / POND.rx);
}

/** Even-odd point-in-polygon test on the ground plane. */
export function pointInPolygon(poly: readonly Pt[], x: number, z: number): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i];
    const b = poly[j];
    if (a.z > z !== b.z > z && x < ((b.x - a.x) * (z - a.z)) / (b.z - a.z) + a.x) inside = !inside;
  }
  return inside;
}

/** The direction board (道標) at the crossroads: on your right as you leave the dojo. */
export const SIGNPOST: Pt = { x: 3.4, z: 9.4 };

/** The sections on the direction board, top board first. */
export const SIGNPOST_ZONES: ZoneId[] = ["arena", "shrine", "archive", "forge", "cave", "dojo"];

/** Where "Walk there" takes you in each section: just inside it, on the way in. */
export const ZONE_ENTRY: Record<ZoneId, Pt> = {
  dojo: { x: 0, z: 17.5 },
  crossroads: { x: 0, z: 7 },
  arena: { x: 0, z: -21 },
  shrine: { x: -23, z: 0 },
  archive: { x: 23, z: 0 },
  forge: { x: -25, z: 21 },
  cave: { x: 33, z: 21 },
};

export const LANDMARKS = {
  // Set back from the pond so a path runs between the tree and the water.
  sakura: { x: -6.5, z: -5.5 },
  vending: { x: 9.5, z: -9.5 },
  informant: { x: 7.6, z: -8.6 },
  torii: { z: -12.5, halfWidth: 2.6 },
  scoreboard: { x: 0, z: -30 },
  braziers: [
    { x: -6, z: -25 },
    { x: 6, z: -25 },
  ],
  shrineAltar: { x: -32, z: -4 },
  terminal: { x: 32, z: -4 },
  furnace: { x: -33, z: 29.5 },
  anvil: { x: -33, z: 23 },
  dojoAltar: { x: 5.6, z: 19 },
};

export interface Building {
  rect: Rect;
  height: number;
  /** Which face carries windows and the sign (direction the facade looks). */
  face: "n" | "s" | "e" | "w";
  sign?: string;
}

export const BUILDINGS: Building[] = [
  { rect: { x0: -19, z0: -13, x1: -13, z1: -4 }, height: 8, face: "e", sign: "浪人" },
  { rect: { x0: 13, z0: -13, x1: 19, z1: -4 }, height: 9.5, face: "w", sign: "電脳" },
  { rect: { x0: -19, z0: 4, x1: -13, z1: 11 }, height: 7, face: "e", sign: "夜雨" },
  { rect: { x0: 13, z0: 4, x1: 19, z1: 11 }, height: 7.5, face: "w", sign: "刀" },
  { rect: { x0: -24, z0: -34, x1: -17, z1: -20 }, height: 11, face: "e", sign: "闘" },
  { rect: { x0: 17, z0: -34, x1: 24, z1: -20 }, height: 10, face: "w", sign: "赤" },
  { rect: { x0: -6, z0: 27, x1: 6, z1: 33 }, height: 3.5, face: "n", sign: "道" },
  { rect: { x0: -20, z0: 27, x1: -13, z1: 33 }, height: 3.5, face: "n" },
  { rect: { x0: 13, z0: 27, x1: 20, z1: 33 }, height: 3.5, face: "n" },
  { rect: { x0: -44, z0: -34, x1: -30, z1: -20 }, height: 6, face: "s" },
  { rect: { x0: 30, z0: -34, x1: 44, z1: -20 }, height: 6, face: "s" },
];

export interface LanternSpot extends Pt {
  kind: "paper" | "stone";
}

export const LANTERNS: LanternSpot[] = [
  // crossroads corners
  { x: -10.5, z: -10.5, kind: "paper" },
  { x: 10.5, z: -10.5, kind: "paper" },
  { x: -10.5, z: 10.5, kind: "paper" },
  { x: 10.5, z: 10.5, kind: "paper" },
  // road edges
  { x: -16, z: -2.6, kind: "paper" },
  { x: -16, z: 2.6, kind: "paper" },
  { x: 16, z: -2.6, kind: "paper" },
  { x: 16, z: 2.6, kind: "paper" },
  // arena
  { x: -9.5, z: -21, kind: "paper" },
  { x: 9.5, z: -21, kind: "paper" },
  { x: -9.5, z: -32, kind: "paper" },
  { x: 9.5, z: -32, kind: "paper" },
  // dojo interior
  { x: -5.5, z: 15.5, kind: "paper" },
  { x: 2.6, z: 15.5, kind: "paper" },
  // corridors
  { x: -10, z: 25.5, kind: "paper" },
  { x: 10, z: 25.5, kind: "paper" },
  { x: -23, z: 18.4, kind: "paper" },
  { x: 23, z: 18.4, kind: "paper" },
  // forge / cave forecourts
  { x: -26, z: 30.5, kind: "paper" },
  { x: 26, z: 30.5, kind: "paper" },
  // shrine stone lanterns
  { x: -40.5, z: -12.5, kind: "stone" },
  { x: -23.5, z: -12.5, kind: "stone" },
  { x: -40.5, z: 4.5, kind: "stone" },
  { x: -23.5, z: 4.5, kind: "stone" },
  { x: -26, z: -4, kind: "stone" },
  // koi pond, at the edge nearest the dojo road
  { x: 3.4, z: 2.8, kind: "stone" },
];

export function zoneAt(x: number, z: number): Zone | null {
  for (const zone of ZONES) {
    const r = zone.rect;
    if (x >= r.x0 && x < r.x1 && z >= r.z0 && z < r.z1) return zone;
  }
  return null;
}

export function inRect(r: Rect, x: number, z: number): boolean {
  return x >= r.x0 && x < r.x1 && z >= r.z0 && z < r.z1;
}

// ---------------------------------------------------------------------------
//  Walk grid
// ---------------------------------------------------------------------------

interface HeapNode {
  idx: number;
  f: number;
}

class MinHeap {
  private a: HeapNode[] = [];
  get size(): number {
    return this.a.length;
  }
  push(n: HeapNode): void {
    const a = this.a;
    a.push(n);
    let i = a.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (a[p].f <= a[i].f) break;
      [a[p], a[i]] = [a[i], a[p]];
      i = p;
    }
  }
  pop(): HeapNode | undefined {
    const a = this.a;
    if (a.length === 0) return undefined;
    const top = a[0];
    const last = a.pop()!;
    if (a.length > 0) {
      a[0] = last;
      let i = 0;
      for (;;) {
        const l = i * 2 + 1;
        const r = l + 1;
        let m = i;
        if (l < a.length && a[l].f < a[m].f) m = l;
        if (r < a.length && a[r].f < a[m].f) m = r;
        if (m === i) break;
        [a[m], a[i]] = [a[i], a[m]];
        i = m;
      }
    }
    return top;
  }
}

const DIRS: ReadonlyArray<readonly [number, number, number]> = [
  [1, 0, 1],
  [-1, 0, 1],
  [0, 1, 1],
  [0, -1, 1],
  [1, 1, Math.SQRT2],
  [1, -1, Math.SQRT2],
  [-1, 1, Math.SQRT2],
  [-1, -1, Math.SQRT2],
];

export class WalkGrid {
  readonly w = WORLD.w;
  readonly d = WORLD.d;
  /** 1 = walkable. */
  readonly cells: Uint8Array;

  constructor() {
    this.cells = new Uint8Array(this.w * this.d);
  }

  toCell(x: number, z: number): [number, number] {
    return [Math.floor(x - WORLD.minX), Math.floor(z - WORLD.minZ)];
  }

  cellCenter(i: number, j: number): Pt {
    return { x: i + WORLD.minX + 0.5, z: j + WORLD.minZ + 0.5 };
  }

  inBounds(i: number, j: number): boolean {
    return i >= 0 && j >= 0 && i < this.w && j < this.d;
  }

  isWalkableCell(i: number, j: number): boolean {
    return this.inBounds(i, j) && this.cells[j * this.w + i] === 1;
  }

  isWalkable(x: number, z: number): boolean {
    const [i, j] = this.toCell(x, z);
    return this.isWalkableCell(i, j);
  }

  /** Mark every cell intersecting the rect (world coords, [x0,x1) × [z0,z1)). */
  setRect(r: Rect, walkable: boolean): void {
    const i0 = Math.max(0, Math.floor(r.x0 - WORLD.minX));
    const i1 = Math.min(this.w - 1, Math.ceil(r.x1 - WORLD.minX) - 1);
    const j0 = Math.max(0, Math.floor(r.z0 - WORLD.minZ));
    const j1 = Math.min(this.d - 1, Math.ceil(r.z1 - WORLD.minZ) - 1);
    const v = walkable ? 1 : 0;
    for (let j = j0; j <= j1; j++) {
      for (let i = i0; i <= i1; i++) this.cells[j * this.w + i] = v;
    }
  }

  carve(r: Rect): void {
    this.setRect(r, true);
  }

  block(r: Rect): void {
    this.setRect(r, false);
  }

  /** Block every cell any part of which lies inside the polygon (sampled on a 0.2 m lattice). */
  blockPolygon(poly: readonly Pt[]): void {
    const xs = poly.map((p) => p.x);
    const zs = poly.map((p) => p.z);
    const i0 = Math.max(0, Math.floor(Math.min(...xs) - WORLD.minX));
    const i1 = Math.min(this.w - 1, Math.floor(Math.max(...xs) - WORLD.minX));
    const j0 = Math.max(0, Math.floor(Math.min(...zs) - WORLD.minZ));
    const j1 = Math.min(this.d - 1, Math.floor(Math.max(...zs) - WORLD.minZ));
    const S = 6;
    for (let j = j0; j <= j1; j++) {
      for (let i = i0; i <= i1; i++) {
        const x0 = i + WORLD.minX;
        const z0 = j + WORLD.minZ;
        let hit = false;
        for (let a = 0; a < S && !hit; a++) {
          for (let b = 0; b < S && !hit; b++) {
            hit = pointInPolygon(poly, x0 + 0.01 + (a / (S - 1)) * 0.98, z0 + 0.01 + (b / (S - 1)) * 0.98);
          }
        }
        if (hit) this.cells[j * this.w + i] = 0;
      }
    }
  }

  /** Block a footprint centred on (x, z) with size (sx, sz). */
  blockBox(x: number, z: number, sx: number, sz: number): void {
    this.block({ x0: x - sx / 2, z0: z - sz / 2, x1: x + sx / 2, z1: z + sz / 2 });
  }

  /** True if a circle of radius r at (x, z) touches no blocked cell. */
  circleFree(x: number, z: number, r: number): boolean {
    const i0 = Math.floor(x - r - WORLD.minX);
    const i1 = Math.floor(x + r - WORLD.minX);
    const j0 = Math.floor(z - r - WORLD.minZ);
    const j1 = Math.floor(z + r - WORLD.minZ);
    for (let j = j0; j <= j1; j++) {
      for (let i = i0; i <= i1; i++) {
        if (this.isWalkableCell(i, j)) continue;
        const cx0 = i + WORLD.minX;
        const cz0 = j + WORLD.minZ;
        const px = Math.max(cx0, Math.min(x, cx0 + 1));
        const pz = Math.max(cz0, Math.min(z, cz0 + 1));
        const dx = px - x;
        const dz = pz - z;
        if (dx * dx + dz * dz < r * r) return false;
      }
    }
    return true;
  }

  /** Nearest walkable cell to (i, j), searching outward in rings. */
  nearestWalkable(i: number, j: number, maxR = 8): [number, number] | null {
    if (this.isWalkableCell(i, j)) return [i, j];
    for (let r = 1; r <= maxR; r++) {
      let best: [number, number] | null = null;
      let bestD = Infinity;
      for (let dj = -r; dj <= r; dj++) {
        for (let di = -r; di <= r; di++) {
          if (Math.max(Math.abs(di), Math.abs(dj)) !== r) continue;
          const ii = i + di;
          const jj = j + dj;
          if (!this.isWalkableCell(ii, jj)) continue;
          const d = di * di + dj * dj;
          if (d < bestD) {
            bestD = d;
            best = [ii, jj];
          }
        }
      }
      if (best) return best;
    }
    return null;
  }

  /** Straight segment test with a swept circle. */
  lineOfSight(a: Pt, b: Pt, radius = 0.32): boolean {
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const len = Math.hypot(dx, dz);
    const steps = Math.max(1, Math.ceil(len / 0.2));
    for (let s = 0; s <= steps; s++) {
      const t = s / steps;
      if (!this.circleFree(a.x + dx * t, a.z + dz * t, radius)) return false;
    }
    return true;
  }

  /**
   * A* over the grid, 8-connected, no corner cutting. Returns smoothed world
   * waypoints (excluding the start), or null if unreachable.
   */
  findPath(from: Pt, to: Pt): Pt[] | null {
    const [si, sj] = this.toCell(from.x, from.z);
    const [ti, tj] = this.toCell(to.x, to.z);
    const start = this.nearestWalkable(si, sj, 3);
    const goal = this.nearestWalkable(ti, tj, 8);
    if (!start || !goal) return null;
    const [gi, gj] = goal;
    const w = this.w;
    const n = w * this.d;
    const startIdx = start[1] * w + start[0];
    const goalIdx = gj * w + gi;

    if (startIdx === goalIdx) {
      const c = this.cellCenter(gi, gj);
      return [{ x: c.x, z: c.z }];
    }

    const g = new Float32Array(n).fill(Infinity);
    const came = new Int32Array(n).fill(-1);
    const closed = new Uint8Array(n);
    const heap = new MinHeap();
    g[startIdx] = 0;
    heap.push({ idx: startIdx, f: 0 });

    const h = (i: number, j: number): number => {
      const dx = Math.abs(i - gi);
      const dz = Math.abs(j - gj);
      return Math.max(dx, dz) + (Math.SQRT2 - 1) * Math.min(dx, dz);
    };

    let found = false;
    while (heap.size > 0) {
      const cur = heap.pop()!;
      const ci = cur.idx % w;
      const cj = (cur.idx - ci) / w;
      if (cur.idx === goalIdx) {
        found = true;
        break;
      }
      if (closed[cur.idx]) continue;
      closed[cur.idx] = 1;
      for (const [di, dj, cost] of DIRS) {
        const ni = ci + di;
        const nj = cj + dj;
        if (!this.isWalkableCell(ni, nj)) continue;
        if (di !== 0 && dj !== 0) {
          if (!this.isWalkableCell(ci + di, cj) || !this.isWalkableCell(ci, cj + dj)) continue;
        }
        const nIdx = nj * w + ni;
        if (closed[nIdx]) continue;
        const ng = g[cur.idx] + cost;
        if (ng < g[nIdx]) {
          g[nIdx] = ng;
          came[nIdx] = cur.idx;
          heap.push({ idx: nIdx, f: ng + h(ni, nj) });
        }
      }
    }
    if (!found) return null;

    const cells: Pt[] = [];
    let idx = goalIdx;
    while (idx !== -1 && idx !== startIdx) {
      const i = idx % w;
      const j = (idx - i) / w;
      cells.push(this.cellCenter(i, j));
      idx = came[idx];
    }
    cells.reverse();

    // If the requested target sits inside the goal cell and is itself free,
    // finish exactly there rather than at the cell centre.
    if (this.circleFree(to.x, to.z, 0.32) && this.toCell(to.x, to.z)[0] === gi && this.toCell(to.x, to.z)[1] === gj) {
      cells[cells.length - 1] = { x: to.x, z: to.z };
    }

    // Greedy string pulling.
    const out: Pt[] = [];
    let anchor: Pt = from;
    let k = 0;
    while (k < cells.length) {
      let far = k;
      for (let m = cells.length - 1; m > k; m--) {
        if (this.lineOfSight(anchor, cells[m])) {
          far = m;
          break;
        }
      }
      out.push(cells[far]);
      anchor = cells[far];
      k = far + 1;
    }
    return out;
  }
}

/** Base grid: zones and roads walkable, canal blocked except for the bridge. */
export function createBaseGrid(): WalkGrid {
  const grid = new WalkGrid();
  for (const z of ZONES) grid.carve(z.rect);
  for (const r of ROADS) grid.carve(r);
  // The cave: only the steps and the chamber floor can be walked on.
  grid.block({ ...ZONE_BY_ID.cave.rect, x1: WORLD.maxX });
  grid.carve({ x0: 22, z0: 19, x1: 33, z1: 23 });
  for (let x = 31; x < WORLD.maxX; x++) {
    for (let z = 13; z < 33; z++) {
      if ([0, 1].every((i) => [0, 1].every((j) => inChamber(x + i, z + j, 0.5)))) grid.carve({ x0: x, z0: z, x1: x + 1, z1: z + 1 });
    }
  }
  grid.block(CANAL);
  grid.carve({ x0: BRIDGE.x0, z0: CANAL.z0, x1: BRIDGE.x1, z1: CANAL.z1 });
  return grid;
}
