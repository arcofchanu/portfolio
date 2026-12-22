/**
 * The Three.js scene in first person: WASD / joystick movement with
 * collision, drag or pointer-lock mouse look, tap-to-move with pathfinding,
 * crosshair targeting, inspect focus (look at the item, narrow the lens),
 * zone detection and interaction.
 *
 * The ronin model is kept and animated but hidden from the camera (it lives on
 * layer 1); its mirrored reflection still shows in the wet ground.
 */

import * as THREE from "three";
import type { Progress } from "../types";
import { createMaterials, buildHumanoid, buildWorld, type Humanoid, type Interactable, type InteractKind, type WorldBuild, type Materials } from "./build";
import { Descent, type DescentPhase, type DescentPose } from "./descent";
import { Fx, shortestAngle } from "./fx";
import { groundY, SPAWN, WORLD, createBaseGrid, zoneAt, type Pt, type WalkGrid, type Zone } from "./map";
import type { Quality } from "./render";

export interface WorldCallbacks {
  onZoneEnter(zone: Zone): void;
  /** Crosshair target (or nearby object) changed. */
  onPrompt(target: Interactable | null): void;
  onInteract(target: Interactable): void;
  /** Fired when the player starts moving under their own input. */
  onMove(): void;
  onLockChange(locked: boolean): void;
  /** A foot lands while walking. */
  onStep(): void;
  /** The drop from the sky touched down. */
  onLand?(): void;
}

export interface WorldOptions {
  reducedMotion: boolean;
  touch: boolean;
  /** True when lastActive is more than 14 days ago: lanterns dim. */
  dimmed: boolean;
}

const PLAYER_RADIUS = 0.32;
const WALK_SPEED = 4.8;
/** Stride phase per second while walking (two footfalls per cycle). */
const STRIDE_RATE = 11;
const EYE_HEIGHT = 1.62;
/** Crosshair interaction distance. */
const REACH = 3.6;
/** Fallback: objects this close count even without aiming at them. */
const NEAR_RANGE = 1.5;
const LOOK_SENS_MOUSE = 0.0024;
const LOOK_SENS_DRAG = 0.0042;
const LOOK_SENS_TOUCH = 0.005;
const PITCH_MIN = -1.15;
const PITCH_MAX = 1.05;
const TURN_SPEED = 2.2;
const BASE_FOV_LANDSCAPE = 62;
const BASE_FOV_PORTRAIT = 82;
const FOCUS_FOV_SCALE = 0.86;
/** While inspecting on a wide screen, keep the item left of the centred dialog. */
const FOCUS_SIDE_OFFSET = 0.5;
/** On phones, keep the item above the bottom card. */
const FOCUS_UP_OFFSET = 0.32;

const KEY_FORWARD = new Set(["KeyW", "ArrowUp"]);
const KEY_BACK = new Set(["KeyS", "ArrowDown"]);
const KEY_LEFT = new Set(["KeyA"]);
const KEY_RIGHT = new Set(["KeyD"]);
const KEY_TURN_LEFT = new Set(["ArrowLeft"]);
const KEY_TURN_RIGHT = new Set(["ArrowRight"]);
const KEY_INTERACT = new Set(["KeyE", "Enter", "Space"]);

/** Animated-prop id for an action, matching the interactable ids in build.ts. */
function rigIdFor(action: InteractKind): string | null {
  if (action.kind === "blades" && action.index !== undefined) return `rack-${action.index}`;
  if (action.kind === "scrolls" && action.index !== undefined) return `shelf-${action.index}`;
  if (action.kind === "chests" && action.index !== undefined) return `chest-${action.index}`;
  if (action.kind === "path") return `path-${action.index}`;
  if (action.kind === "operator") return "holo-card";
  if (action.kind === "category") return `banner-${action.index}`;
  return null;
}

interface PointerState {
  id: number;
  type: string;
  startX: number;
  startY: number;
  lastX: number;
  lastY: number;
  t: number;
  moved: boolean;
}

export class World {
  readonly scene: THREE.Scene;
  readonly camera: THREE.PerspectiveCamera;
  readonly grid: WalkGrid;
  readonly build: WorldBuild;
  readonly fx: Fx;
  readonly materials: Materials;
  readonly player: Humanoid;
  /** The entrance: a drop from the sky onto where the player stands. */
  readonly descent: Descent;

  readonly position = new THREE.Vector3(SPAWN.x, 0, SPAWN.z);
  /** Look direction on the ground: (sin yaw, cos yaw). π faces north. */
  yaw = SPAWN.heading;
  pitch = -0.06;
  /** Body facing of the (reflected) ronin model. */
  heading = SPAWN.heading;
  moving = false;
  locked = false;
  /** Ground point of the last tap, for diagnostics. */
  lastTap: Pt | null = null;

  private walkPhase = 0;
  private bob = 0;
  private idleTime = 0;
  private keys = new Set<string>();
  private stick = { x: 0, y: 0 };
  private path: Pt[] | null = null;
  private pathStuck = 0;
  private pendingInteract: Interactable | null = null;
  private targeted: Interactable | null = null;
  private lastZone: Zone | null = null;
  private pointer: PointerState | null = null;
  private lookedThisFrame = false;
  private focus: THREE.Vector3 | null = null;
  private dialogLeft: number | null = null;
  private zoom = 1;
  private appliedFov = 0;
  private readonly raycaster = new THREE.Raycaster();
  private readonly groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  private readonly callbacks: WorldCallbacks;
  private readonly canvas: HTMLCanvasElement;
  private readonly opts: WorldOptions;
  private disposed = false;
  private paused = false;
  private readonly pose: DescentPose = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0, fov: 1 };

  constructor(progress: Progress, canvas: HTMLCanvasElement, renderer: THREE.WebGLRenderer, callbacks: WorldCallbacks, opts: WorldOptions) {
    this.callbacks = callbacks;
    this.canvas = canvas;
    this.opts = opts;

    // Debug aid: ?at=x,z[,heading] spawns elsewhere so each zone can be screenshotted.
    const at = new URLSearchParams(location.search).get("at");
    if (at) {
      const [ax, az, ah] = at.split(",").map(Number);
      if (Number.isFinite(ax) && Number.isFinite(az)) {
        this.position.set(ax, 0, az);
        if (Number.isFinite(ah)) {
          this.yaw = ah;
          this.heading = ah;
        }
      }
    }

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(BASE_FOV_LANDSCAPE, 16 / 9, 0.08, 140);
    this.camera.rotation.order = "YXZ";

    this.grid = createBaseGrid();
    this.build = buildWorld(progress, this.grid, opts.dimmed);
    this.scene.add(this.build.ground, this.build.props, this.build.mirror, this.build.lights, this.build.dynamic);

    this.materials = createMaterials();
    this.player = buildHumanoid(this.materials, { hat: true, katana: true });
    this.player.root.position.copy(this.position);
    this.player.root.rotation.y = this.heading;
    this.scene.add(this.player.root);

    this.fx = new Fx(this.scene, renderer, this.build, this.materials, this.grid, { reducedMotion: opts.reducedMotion });
    // Mirror first (clone keeps layer 0), then hide the original from the camera.
    this.fx.registerMirror(this.player.root);
    this.player.root.traverse((o) => o.layers.set(1));
    this.descent = new Descent(this.scene);

    this.applyCamera();
    this.bindInput();
    this.lastZone = zoneAt(this.position.x, this.position.z);
  }

  setQuality(q: Quality): void {
    this.fx.setQuality(q);
  }

  /**
   * Drop in from the sky onto where the player stands, ending facing the way
   * they face now. Skipped under reduced motion (returns false).
   */
  descend(): boolean {
    if (this.opts.reducedMotion) return false;
    this.cancelPath();
    this.keys.clear();
    this.stick.x = this.stick.y = 0;
    this.focus = null;
    this.zoom = 1;
    this.pitch = -0.06;
    this.descent.start(this.position.x, this.position.z, this.yaw);
    return true;
  }

  /**
   * Draw everything once, behind the boot screen, so the drop never stalls:
   * three.js checks a shader (and uploads its textures) the first time an
   * object is actually drawn, and the drop shows the whole district from
   * above. For this one frame nothing is frustum-culled and hidden things
   * (shooting stars, the drop's own effects, the sun at night) are shown.
   */
  prewarmDrop(render: (camera: THREE.PerspectiveCamera) => void): void {
    if (this.opts.reducedMotion) return;
    const cam = this.camera.clone();
    cam.position.set(this.position.x, 30, this.position.z + 4);
    cam.rotation.set(-1.4, this.yaw + Math.PI, 0);
    cam.fov = BASE_FOV_LANDSCAPE * 1.4;
    cam.updateProjectionMatrix();
    const culled: THREE.Object3D[] = [];
    const hidden: THREE.Object3D[] = [];
    this.scene.traverse((o) => {
      if (o.frustumCulled) {
        o.frustumCulled = false;
        culled.push(o);
      }
      if (!o.visible) {
        o.visible = true;
        hidden.push(o);
      }
    });
    render(cam);
    for (const o of culled) o.frustumCulled = true;
    for (const o of hidden) o.visible = false;
  }

  /**
   * Distance (metres along the view) of what each pixel of the current view
   * shows, at `w` × `h` with row 0 at the top; the sky reads as far (150).
   * Rendered off-screen, so the canvas is not touched.
   */
  depthSnapshot(renderer: THREE.WebGLRenderer, w: number, h: number): Float32Array {
    const FAR = 150;
    const target = new THREE.WebGLRenderTarget(w, h);
    const material = new THREE.ShaderMaterial({
      vertexShader: /* glsl */ `
        varying float vDepth;
        void main() {
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          vDepth = -mv.z;
          gl_PointSize = 1.0;
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */ `
        varying float vDepth;
        void main() {
          float d = clamp(vDepth / ${FAR.toFixed(1)}, 0.0, 1.0) * 255.0;
          gl_FragColor = vec4(floor(d) / 255.0, fract(d), 0.0, 1.0);
        }`,
    });
    const clear = new THREE.Color();
    renderer.getClearColor(clear);
    const clearAlpha = renderer.getClearAlpha();
    const before = renderer.getRenderTarget();
    const override = this.scene.overrideMaterial;
    this.scene.overrideMaterial = material;
    renderer.setRenderTarget(target);
    renderer.setClearColor(0xffffff, 1);
    renderer.clear();
    renderer.render(this.scene, this.camera);
    const raw = new Uint8Array(w * h * 4);
    renderer.readRenderTargetPixels(target, 0, 0, w, h, raw);
    renderer.setRenderTarget(before);
    renderer.setClearColor(clear, clearAlpha);
    this.scene.overrideMaterial = override;
    target.dispose();
    material.dispose();
    const out = new Float32Array(w * h);
    for (let y = 0; y < h; y++) {
      // Render targets read bottom row first.
      const src = (h - 1 - y) * w;
      for (let x = 0; x < w; x++) {
        const o = (src + x) * 4;
        out[y * w + x] = Math.min(FAR, ((raw[o] + raw[o + 1] / 255) / 255) * FAR);
      }
    }
    return out;
  }

  /** Where the drop is (for the aura frame and tests). */
  get descentState(): { phase: DescentPhase; altitude: number; speed: number; untilLand: number; count: number } {
    const d = this.descent;
    return { phase: d.phase, altitude: d.altitude, speed: d.speed, untilLand: d.untilLand, count: d.count };
  }

  /** Virtual joystick input, -1..1 (x right, y forward). */
  setStick(x: number, y: number): void {
    const was = this.stick.x !== 0 || this.stick.y !== 0;
    this.stick.x = x;
    this.stick.y = y;
    if (!was && (x !== 0 || y !== 0)) {
      this.cancelPath();
      this.callbacks.onMove();
    }
  }

  /** Project a world point to CSS pixels. */
  project(x: number, y: number, z: number): { x: number; y: number; inFront: boolean; distance: number } {
    const v = new THREE.Vector3(x, y, z);
    const distance = v.distanceTo(this.camera.position);
    v.project(this.camera);
    return { x: ((v.x + 1) / 2) * window.innerWidth, y: ((1 - v.y) / 2) * window.innerHeight, inFront: v.z < 1 && v.z > -1, distance };
  }

  // ---------------------------------------------------------------------
  //  Input
  // ---------------------------------------------------------------------

  private bindInput(): void {
    window.addEventListener("keydown", this.onKeyDown);
    window.addEventListener("keyup", this.onKeyUp);
    window.addEventListener("blur", this.onBlur);
    this.canvas.addEventListener("pointerdown", this.onPointerDown);
    this.canvas.addEventListener("pointermove", this.onPointerMove);
    this.canvas.addEventListener("pointerup", this.onPointerUp);
    this.canvas.addEventListener("pointercancel", this.onPointerCancel);
    this.canvas.addEventListener("dblclick", this.onDblClick);
    this.canvas.addEventListener("contextmenu", (e) => e.preventDefault());
    document.addEventListener("pointerlockchange", this.onLockChange);
  }

  /** While something covers the world (the portfolio page), its keys belong to that. */
  setPaused(paused: boolean): void {
    this.paused = paused;
    this.keys.clear();
  }

  private isTypingTarget(e: KeyboardEvent): boolean {
    const t = e.target as HTMLElement | null;
    if (!t) return false;
    const tag = t.tagName;
    return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || t.isContentEditable;
  }

  private onKeyDown = (e: KeyboardEvent): void => {
    if (this.paused || this.isTypingTarget(e)) return;
    if (this.descent.falling && !e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey && e.code !== "KeyM" && e.code !== "KeyN") this.descent.skip();
    if (KEY_INTERACT.has(e.code)) {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if ((e.code === "Enter" || e.code === "Space") && (tag === "BUTTON" || tag === "A")) return;
      e.preventDefault();
      if (!e.repeat) this.interact();
      return;
    }
    const isMove = KEY_FORWARD.has(e.code) || KEY_BACK.has(e.code) || KEY_LEFT.has(e.code) || KEY_RIGHT.has(e.code);
    const isTurn = KEY_TURN_LEFT.has(e.code) || KEY_TURN_RIGHT.has(e.code);
    if (isMove || isTurn) {
      e.preventDefault();
      if (!this.keys.has(e.code)) {
        this.keys.add(e.code);
        if (isMove) {
          this.cancelPath();
          this.callbacks.onMove();
        } else {
          this.focus = null;
        }
      }
    }
  };

  private onKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.code);
  };

  private onBlur = (): void => {
    this.keys.clear();
    this.pointer = null;
  };

  private onPointerDown = (e: PointerEvent): void => {
    if (this.descent.falling) {
      this.descent.skip();
      return;
    }
    if (e.pointerType === "mouse" && e.button !== 0 && e.button !== 2) return;
    if (this.pointer && this.pointer.id !== e.pointerId) return; // one look finger
    this.pointer = { id: e.pointerId, type: e.pointerType, startX: e.clientX, startY: e.clientY, lastX: e.clientX, lastY: e.clientY, t: performance.now(), moved: false };
    try {
      this.canvas.setPointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }
  };

  private onPointerMove = (e: PointerEvent): void => {
    if (this.locked) {
      this.look(-e.movementX * LOOK_SENS_MOUSE, -e.movementY * LOOK_SENS_MOUSE);
      return;
    }
    const p = this.pointer;
    if (!p || p.id !== e.pointerId) return;
    const dx = e.clientX - p.lastX;
    const dy = e.clientY - p.lastY;
    p.lastX = e.clientX;
    p.lastY = e.clientY;
    if (!p.moved) {
      const sx = e.clientX - p.startX;
      const sy = e.clientY - p.startY;
      if (sx * sx + sy * sy > 8 * 8) p.moved = true;
      else return;
    }
    const sens = p.type === "touch" ? LOOK_SENS_TOUCH : LOOK_SENS_DRAG;
    this.look(-dx * sens, -dy * sens);
  };

  private onPointerUp = (e: PointerEvent): void => {
    const p = this.pointer;
    if (!p || p.id !== e.pointerId) return;
    this.pointer = null;
    if (p.moved) return;
    if (performance.now() - p.t > 700) return;
    if (this.locked) {
      this.interact();
      return;
    }
    this.handleTap(e.clientX, e.clientY);
  };

  private onPointerCancel = (): void => {
    this.pointer = null;
  };

  private onDblClick = (e: MouseEvent): void => {
    if (this.opts.touch) return;
    e.preventDefault();
    if (!this.locked) {
      const r = this.canvas.requestPointerLock?.({ unadjustedMovement: true } as PointerLockOptions) as unknown;
      if (r instanceof Promise) r.catch(() => this.canvas.requestPointerLock());
    }
  };

  private onLockChange = (): void => {
    this.locked = document.pointerLockElement === this.canvas;
    this.pointer = null;
    this.callbacks.onLockChange(this.locked);
  };

  /** Release pointer lock (e.g. when a panel opens so links can be clicked). */
  unlock(): void {
    if (this.locked && document.exitPointerLock) document.exitPointerLock();
  }

  private look(dyaw: number, dpitch: number): void {
    if (this.descent.falling) return; // the fall owns the view
    this.yaw += dyaw;
    this.pitch = THREE.MathUtils.clamp(this.pitch + dpitch, PITCH_MIN, PITCH_MAX);
    this.lookedThisFrame = true;
    this.focus = null;
  }

  /** Tap on an interactable: open it if in reach, else walk next to it. Tap on ground: walk there. */
  handleTap(clientX: number, clientY: number): void {
    if (this.descent.locksMove) return;
    const rect = this.canvas.getBoundingClientRect();
    const ndc = new THREE.Vector2(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
    this.raycaster.setFromCamera(ndc, this.camera);
    const ray = this.raycaster.ray;

    const ground = this.groundHit(ray);
    const groundDist = ground ? ground.distanceTo(ray.origin) : Infinity;
    const below = ray.origin.y < 0;

    let best: Interactable | null = null;
    let bestDist = Infinity;
    const hit = new THREE.Vector3();
    for (const it of this.build.interactables) {
      // The street hides the cave from above, and its roof hides the street from below.
      const buried = it.box.max.y <= 0;
      if (buried ? !below && it.box.distanceToPoint(ray.origin) > groundDist : below) continue;
      if (ray.intersectBox(it.tapBox ?? it.box, hit)) {
        const d = hit.distanceTo(ray.origin);
        if (d < bestDist) {
          bestDist = d;
          best = it;
        }
      }
    }

    if (best) {
      this.lastTap = { x: best.approach.x, z: best.approach.z };
      if (bestDist <= REACH || best.box.distanceToPoint(this.eye()) <= NEAR_RANGE) {
        this.callbacks.onInteract(best);
        return;
      }
      this.callbacks.onMove();
      this.walkTo(best.approach, best);
      return;
    }

    if (ground) {
      const x = THREE.MathUtils.clamp(ground.x, WORLD.minX + 0.5, WORLD.maxX - 0.5);
      const z = THREE.MathUtils.clamp(ground.z, WORLD.minZ + 0.5, WORLD.maxZ - 0.5);
      this.lastTap = { x, z };
      this.callbacks.onMove();
      this.walkTo({ x, z }, null);
    }
  }

  /** Where a ray meets the ground, following the cave steps down; null if it never does. */
  private groundHit(ray: THREE.Ray): THREE.Vector3 | null {
    const p = new THREE.Vector3();
    const STEP = 0.25;
    let prev = ray.origin.y - groundY(ray.origin.x, ray.origin.z);
    for (let d = STEP; d < 90; d += STEP) {
      ray.at(d, p);
      const h = p.y - groundY(p.x, p.z);
      if (h <= 0) return ray.at(d - STEP + (STEP * prev) / (prev - h), p);
      prev = h;
    }
    return ray.origin.y > 0 ? ray.intersectPlane(this.groundPlane, p) : null;
  }

  walkTo(target: Pt, then: Interactable | null): void {
    const path = this.grid.findPath({ x: this.position.x, z: this.position.z }, target);
    this.keys.clear();
    this.pendingInteract = then;
    this.pathStuck = 0;
    this.focus = null;
    this.path = path && path.length ? path : null;
    if (!this.path && then && then.box.distanceToPoint(this.eye()) <= NEAR_RANGE + 1) {
      this.callbacks.onInteract(then);
      this.pendingInteract = null;
    }
  }

  private cancelPath(): void {
    this.path = null;
    this.pendingInteract = null;
  }

  interact(): void {
    if (this.descent.locksMove) return;
    if (this.targeted) this.callbacks.onInteract(this.targeted);
  }

  /** Strike the arena gong (swing, shockwave, braziers flare). */
  strikeGong(): void {
    this.fx.strikeGong();
  }

  /** Stoke one of the arena braziers (flare and sparks). */
  stoke(index: number): void {
    this.fx.stoke(index);
  }

  /** Cut the tatami at the dojo stand (slash, falling half, camera kick). */
  cut(): void {
    this.fx.cut();
  }

  /** Look at an object while its panel is open and narrow the lens a little. */
  focusOn(it: Interactable): void {
    if (it.focus) {
      this.focus = it.focus.clone();
      return;
    }
    const c = new THREE.Vector3();
    it.box.getCenter(c);
    c.y = THREE.MathUtils.clamp(c.y, 0.7, 5.5);
    this.focus = c;
  }

  unfocus(): void {
    this.focus = null;
  }

  /**
   * Left edge (CSS px) of the centred dialog on wide screens, so the inspected
   * item is framed in the middle of the free space beside it. null keeps the
   * fixed offset (phone layouts, where the dialog is a low card).
   */
  setDialogLeft(px: number | null): void {
    this.dialogLeft = px;
  }

  /** Yaw offset that puts the focused item left of the dialog. */
  private focusSideOffset(): number {
    if (this.dialogLeft === null) return FOCUS_SIDE_OFFSET;
    const w = window.innerWidth;
    // Aim at the middle of the strip left of the dialog, as an angle off the view axis.
    const ndcX = this.dialogLeft / w - 1;
    const tanHalfH = Math.tan(THREE.MathUtils.degToRad(this.camera.fov) / 2) * this.camera.aspect;
    return THREE.MathUtils.clamp(Math.atan(-ndcX * tanHalfH), 0.25, 0.8);
  }

  /** Play the open animation of the prop behind an action (katana draw, scroll unroll); null closes. */
  setOpenItem(action: InteractKind | null): void {
    this.fx.setOpenRig(action ? rigIdFor(action) : null);
  }

  /** The interactable that opens a given action (same kind and index), if any. */
  findInteractable(action: InteractKind): Interactable | null {
    for (const it of this.build.interactables) {
      if (it.action.kind !== action.kind) continue;
      const a = it.action as { index?: number };
      const b = action as { index?: number };
      if ((a.index ?? -1) === (b.index ?? -1)) return it;
    }
    return null;
  }

  private eye(): THREE.Vector3 {
    return new THREE.Vector3(this.position.x, this.position.y + EYE_HEIGHT, this.position.z);
  }

  // ---------------------------------------------------------------------
  //  Movement
  // ---------------------------------------------------------------------

  private tryMove(dx: number, dz: number): boolean {
    const x = this.position.x;
    const z = this.position.z;
    if (this.grid.circleFree(x + dx, z + dz, PLAYER_RADIUS)) {
      this.position.x += dx;
      this.position.z += dz;
      return true;
    }
    let moved = false;
    if (dx !== 0 && this.grid.circleFree(x + dx, z, PLAYER_RADIUS)) {
      this.position.x += dx;
      moved = true;
    }
    if (dz !== 0 && this.grid.circleFree(this.position.x, z + dz, PLAYER_RADIUS)) {
      this.position.z += dz;
      moved = true;
    }
    return moved;
  }

  private inputVector(): [number, number] {
    let f = this.stick.y;
    let r = this.stick.x;
    for (const k of this.keys) {
      if (KEY_FORWARD.has(k)) f += 1;
      else if (KEY_BACK.has(k)) f -= 1;
      else if (KEY_RIGHT.has(k)) r += 1;
      else if (KEY_LEFT.has(k)) r -= 1;
    }
    const len = Math.hypot(f, r);
    if (len < 0.05) return [0, 0];
    if (len > 1) {
      f /= len;
      r /= len;
    }
    const fx = Math.sin(this.yaw);
    const fz = Math.cos(this.yaw);
    const rx = -fz;
    const rz = fx;
    return [fx * f + rx * r, fz * f + rz * r];
  }

  update(dt: number, t: number): void {
    if (this.disposed) return;
    let moved = false;
    if (this.descent.update(dt, this.canvas.height / 2)) {
      this.fx.landed();
      this.callbacks.onLand?.();
    }
    const held = this.descent.locksMove; // still finding their feet after the drop

    // Keyboard turning
    let turn = 0;
    for (const k of this.keys) {
      if (KEY_TURN_LEFT.has(k)) turn += 1;
      else if (KEY_TURN_RIGHT.has(k)) turn -= 1;
    }
    if (turn !== 0 && !held) this.look(turn * TURN_SPEED * dt, 0);

    const [ix, iz] = held ? [0, 0] : this.inputVector();
    if (ix !== 0 || iz !== 0) {
      const speed = WALK_SPEED * Math.min(1, Math.hypot(ix, iz));
      moved = this.tryMove(ix * speed * dt, iz * speed * dt);
      this.heading += shortestAngle(this.heading, Math.atan2(ix, iz)) * Math.min(1, 12 * dt);
    } else if (this.path && this.path.length && !held) {
      const target = this.path[0];
      const dx = target.x - this.position.x;
      const dz = target.z - this.position.z;
      const d = Math.hypot(dx, dz);
      if (d < 0.12) {
        this.path.shift();
      } else {
        const step = Math.min(d, WALK_SPEED * dt);
        const ok = this.tryMove((dx / d) * step, (dz / d) * step);
        const want = Math.atan2(dx, dz);
        this.heading += shortestAngle(this.heading, want) * Math.min(1, 12 * dt);
        // Turn the view to follow the route unless the player is looking around.
        if (!this.lookedThisFrame && !this.pointer) {
          this.yaw += shortestAngle(this.yaw, want) * Math.min(1, 3 * dt);
          this.pitch += (-0.08 - this.pitch) * Math.min(1, 2 * dt);
        }
        moved = ok;
        this.pathStuck = ok ? 0 : this.pathStuck + dt;
        if (this.pathStuck > 0.8) this.path = null;
      }
      if (!this.path || !this.path.length) {
        this.path = null;
        if (this.pendingInteract) {
          const it = this.pendingInteract;
          this.pendingInteract = null;
          this.focusOn(it);
          if (it.box.distanceToPoint(this.eye()) <= REACH + 0.6) this.callbacks.onInteract(it);
        }
      }
    } else {
      // Idle: the body turns to face where you look.
      this.heading += shortestAngle(this.heading, this.yaw) * Math.min(1, 4 * dt);
    }

    this.moving = moved;
    this.idleTime = moved ? 0 : this.idleTime + dt;

    // Inspect focus: ease the view onto the item, framed beside the centred
    // dialog (to the left on wide screens, above the bottom card on phones).
    if (this.focus && !this.lookedThisFrame) {
      const dx = this.focus.x - this.position.x;
      const dz = this.focus.z - this.position.z;
      const dy = this.focus.y - EYE_HEIGHT - this.position.y;
      const horiz = Math.hypot(dx, dz);
      const portrait = this.camera.aspect < 1;
      const wantYaw = Math.atan2(dx, dz) - (portrait ? 0 : this.focusSideOffset());
      const wantPitch = THREE.MathUtils.clamp(Math.atan2(dy, Math.max(0.4, horiz)) - (portrait ? FOCUS_UP_OFFSET : 0), PITCH_MIN, PITCH_MAX);
      const k = this.opts.reducedMotion ? 1 : Math.min(1, 5 * dt);
      this.yaw += shortestAngle(this.yaw, wantYaw) * k;
      this.pitch += (wantPitch - this.pitch) * k;
    }
    this.position.y = groundY(this.position.x, this.position.z);
    const wantZoom = this.focus ? FOCUS_FOV_SCALE : 1;
    this.zoom += (wantZoom - this.zoom) * (this.opts.reducedMotion ? 1 : Math.min(1, 6 * dt));

    this.player.root.position.copy(this.position);
    if (this.descent.cameraActive) this.player.root.position.y += Math.max(0, this.descent.altitude - EYE_HEIGHT);
    this.player.root.rotation.y = this.heading;
    this.animatePlayer(dt, t);

    this.applyCamera();
    this.updateZone();
    this.updateTarget();

    this.fx.update(dt, t, { position: this.position, heading: this.heading, moving: this.moving, yaw: this.yaw });
    this.lookedThisFrame = false;
  }

  private animatePlayer(dt: number, t: number): void {
    const p = this.player;
    if (this.moving) {
      // A foot lands at each full stride (|sin| = 1), twice per cycle.
      const stride = Math.floor(this.walkPhase / Math.PI + 0.5);
      this.walkPhase += dt * STRIDE_RATE;
      if (Math.floor(this.walkPhase / Math.PI + 0.5) !== stride) this.callbacks.onStep();
      const s = Math.sin(this.walkPhase);
      p.legL.rotation.x = s * 0.7;
      p.legR.rotation.x = -s * 0.7;
      p.armL.rotation.x = -s * 0.45;
      p.armR.rotation.x = s * 0.45;
      p.body.position.y = Math.abs(Math.cos(this.walkPhase)) * 0.06;
      const wantBob = this.opts.reducedMotion ? 0 : Math.abs(Math.sin(this.walkPhase)) * 0.045;
      this.bob += (wantBob - this.bob) * Math.min(1, 14 * dt);
    } else {
      const k = Math.min(1, 10 * dt);
      p.legL.rotation.x += (0 - p.legL.rotation.x) * k;
      p.legR.rotation.x += (0 - p.legR.rotation.x) * k;
      p.armL.rotation.x += (0 - p.armL.rotation.x) * k;
      p.armR.rotation.x += (0 - p.armR.rotation.x) * k;
      p.body.position.y += (0 - p.body.position.y) * k;
      const breathe = this.opts.reducedMotion ? 0 : Math.sin(t * 1.4) * 0.008;
      this.bob += (breathe - this.bob) * k;
    }
  }

  private applyCamera(): void {
    const base = this.camera.aspect < 1 ? BASE_FOV_PORTRAIT : BASE_FOV_LANDSCAPE;
    let fov = base * this.zoom;
    if (this.descent.cameraActive) {
      // The drop owns the camera until the ronin stands up.
      const p = this.descent.pose(this.yaw, this.pitch, this.pose);
      this.camera.position.set(this.position.x + p.x, this.position.y + p.y, this.position.z + p.z);
      this.camera.rotation.set(p.pitch, p.yaw + Math.PI, p.roll);
      fov = Math.min(150, base * p.fov) * this.zoom;
    } else {
      const kick = this.fx.shakeOffset(); // a small jolt after a cut at the dojo stand
      this.camera.position.set(this.position.x + kick.x, this.position.y + EYE_HEIGHT + this.bob + kick.y, this.position.z);
      this.camera.rotation.set(this.pitch, this.yaw + Math.PI, 0);
    }
    if (Math.abs(fov - this.appliedFov) > 0.01) {
      this.appliedFov = fov;
      this.camera.fov = fov;
      this.camera.updateProjectionMatrix();
    }
  }

  private updateZone(): void {
    const z = zoneAt(this.position.x, this.position.z);
    if (z && z !== this.lastZone) {
      this.lastZone = z;
      this.callbacks.onZoneEnter(z);
    }
  }

  /** Crosshair target: nearest interactable hit by the centre ray within reach, else something right next to us. */
  private updateTarget(): void {
    const eye = this.camera.position;
    const dir = new THREE.Vector3();
    this.camera.getWorldDirection(dir);
    const ray = new THREE.Ray(eye, dir);
    const hit = new THREE.Vector3();
    let best: Interactable | null = null;
    let bestDist = Infinity;
    for (const it of this.build.interactables) {
      if (ray.intersectBox(it.box, hit)) {
        const d = hit.distanceTo(eye);
        if (d <= REACH && d < bestDist) {
          bestDist = d;
          best = it;
        }
      }
    }
    if (!best) {
      let nearD = NEAR_RANGE;
      for (const it of this.build.interactables) {
        const d = it.box.distanceToPoint(eye);
        if (d < nearD) {
          nearD = d;
          best = it;
        }
      }
    }
    if (best !== this.targeted) {
      this.targeted = best;
      this.fx.setHoverRig(best ? best.id : null);
      this.callbacks.onPrompt(best);
    }
  }

  dispose(): void {
    this.disposed = true;
    window.removeEventListener("keydown", this.onKeyDown);
    window.removeEventListener("keyup", this.onKeyUp);
    window.removeEventListener("blur", this.onBlur);
    this.canvas.removeEventListener("pointerdown", this.onPointerDown);
    this.canvas.removeEventListener("pointermove", this.onPointerMove);
    this.canvas.removeEventListener("pointerup", this.onPointerUp);
    this.canvas.removeEventListener("pointercancel", this.onPointerCancel);
    this.canvas.removeEventListener("dblclick", this.onDblClick);
    document.removeEventListener("pointerlockchange", this.onLockChange);
    this.descent.dispose();
    this.fx.dispose();
    this.build.dispose();
    for (const m of Object.values(this.materials)) m.dispose();
  }
}
