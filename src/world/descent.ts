/**
 * The entrance after the welcome screen: the ronin drops out of the night sky
 * onto the spot where they stand.
 *
 * The camera leaps from high above the district and hangs for a moment,
 * looking straight down while the view whips round over a red sigil that
 * marks the drop zone; then it dives straight down, the lens
 * widening with speed, and pulls its gaze up to the horizon just before the
 * ground. It lands in a crouch: the view kicks, the lens snaps back, the sigil
 * flares, shockwave rings and a ring of dust roll off the ground, debris flies
 * and red embers rise around you like an aura while you stand up.
 *
 * Everything here is emissive or additive (no lights: the point-light budget
 * is spent). The screen-edge aura frame is HTML (src/ui/aura.ts), driven by
 * `phase`, `altitude` and `speed`.
 */

import * as THREE from "three";
import { PALETTE } from "./build";

export type DescentPhase = "idle" | "fall" | "land";

export interface DescentPose {
  /** Camera position: x and z are offsets from the player, y is the height above the ground. */
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  roll: number;
  /** Lens multiplier on the base field of view. */
  fov: number;
}

/** Eye height when standing (matches scene.ts). */
const EYE = 1.62;
/** Highest point of the leap, metres above the ground. */
const APEX_Y = 40;
/** Seconds from the start to the top of the leap (the hang). */
const APEX_T = 0.25;
/** Seconds from the start to touching down. */
const LAND_T = 1.35;
/** Camera height at touchdown: already bending the knees. */
const TOUCH_Y = EYE - 0.3;
const GRAVITY = (2 * (APEX_Y - TOUCH_Y)) / ((LAND_T - APEX_T) * (LAND_T - APEX_T));
/** Speed at touchdown (m/s); `speed` is measured against it. */
const TOP_SPEED = GRAVITY * (LAND_T - APEX_T);
/** Seconds from touchdown to standing at eye height. */
const RISE = 0.6;
/** Deepest crouch below eye height, reached just after touchdown. */
const CROUCH = 0.78;
/** Seconds the crouch is held before standing. */
const HOLD = 0.12;
/** The player can walk again this long after touchdown. */
const FREE_AFTER = 0.2;
/** Effects on the ground outlive the camera move by this much. */
const FX_TAIL = 1.8;
/** Turn left on the view at the start; one quick whip brings it to the player's heading. */
const SPIN = Math.PI * 0.55;
/** Seconds the whip takes: over early in the fall, so the dive itself is dead straight. */
const SPIN_T = 0.55;
/** The leap starts this far behind the landing point and spirals in. */
const SPIRAL_R = 7;
const LOOK_DOWN = -1.48;
/** Gaze just before touchdown: the horizon swings into view. */
const LOOK_LAND = -0.5;
/** Lens at full speed (a wider field of view feels faster). */
const FOV_FALL = 1.4;
/** A skipped fall plays this many times faster to the ground. */
const SKIP_RATE = 4;

const SIGIL_R = 2.8;
const DEBRIS = 90;
const EMBERS = 70;

const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);
const smooth = (a: number, b: number, v: number): number => {
  const x = clamp01((v - a) / (b - a));
  return x * x * (3 - 2 * x);
};
const easeOut = (v: number): number => 1 - Math.pow(1 - clamp01(v), 3);
const easeInOut = (v: number): number => {
  const x = clamp01(v);
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
};

/**
 * The drop-zone sigil: a soft glow under bold rings, ticks, an eight-point
 * star and 浪 at the centre (white; tinted by the material). Strokes are
 * thick so it still reads from the top of the leap, where a buffer pixel
 * covers a third of a metre.
 */
function sigilTexture(): THREE.CanvasTexture {
  const S = 512;
  const cv = document.createElement("canvas");
  cv.width = cv.height = S;
  const g = cv.getContext("2d")!;
  const c = S / 2;
  const glow = g.createRadialGradient(c, c, 0, c, c, c);
  glow.addColorStop(0, "rgba(255,255,255,0.4)");
  glow.addColorStop(0.6, "rgba(255,255,255,0.12)");
  glow.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = glow;
  g.fillRect(0, 0, S, S);
  g.strokeStyle = g.fillStyle = "#fff";
  const ring = (r: number, w: number): void => {
    g.lineWidth = w;
    g.beginPath();
    g.arc(c, c, r, 0, Math.PI * 2);
    g.stroke();
  };
  ring(238, 20);
  ring(198, 8);
  ring(126, 12);
  for (let k = 0; k < 24; k++) {
    const a = (k / 24) * Math.PI * 2;
    const long = k % 3 === 0;
    g.lineWidth = long ? 10 : 6;
    g.beginPath();
    g.moveTo(c + Math.cos(a) * 204, c + Math.sin(a) * 204);
    g.lineTo(c + Math.cos(a) * (long ? 228 : 220), c + Math.sin(a) * (long ? 228 : 220));
    g.stroke();
  }
  // Eight-point star: two squares, one turned 45°.
  g.lineWidth = 8;
  for (const turn of [0, Math.PI / 4]) {
    g.beginPath();
    for (let k = 0; k <= 4; k++) {
      const a = turn + (k / 4) * Math.PI * 2;
      const x = c + Math.cos(a) * 186;
      const y = c + Math.sin(a) * 186;
      if (k === 0) g.moveTo(x, y);
      else g.lineTo(x, y);
    }
    g.stroke();
  }
  g.font = "500 150px 'Noto Sans JP', sans-serif";
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillText("浪", c, c + 8);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/** A soft ring of dust: clear in the middle, densest just inside the rim. */
function dustTexture(): THREE.CanvasTexture {
  const S = 128;
  const cv = document.createElement("canvas");
  cv.width = cv.height = S;
  const g = cv.getContext("2d")!;
  const grad = g.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  grad.addColorStop(0, "rgba(255,255,255,0)");
  grad.addColorStop(0.55, "rgba(255,255,255,0.05)");
  grad.addColorStop(0.82, "rgba(255,255,255,0.55)");
  grad.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = grad;
  g.fillRect(0, 0, S, S);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Points sized in metres (1-3 buffer pixels on screen), each with its own colour and alpha. */
function particleMaterial(size: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: { uSize: { value: size }, uHalfHeight: { value: 90 } },
    vertexShader: /* glsl */ `
      attribute float aAlpha;
      attribute vec3 aColor;
      uniform float uSize;
      uniform float uHalfHeight;
      varying float vAlpha;
      varying vec3 vColor;
      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        float px = uSize * projectionMatrix[1][1] * uHalfHeight / max(0.1, -mv.z);
        gl_PointSize = clamp(px, 1.0, 3.0);
        vAlpha = aAlpha * min(1.0, px);
        vColor = aColor;
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      varying float vAlpha;
      varying vec3 vColor;
      void main() {
        if (vAlpha < 0.03) discard;
        gl_FragColor = vec4(vColor * vAlpha, 1.0);
        #include <colorspace_fragment>
      }
    `,
  });
}

class Particles {
  readonly points: THREE.Points;
  readonly mat: THREE.ShaderMaterial;
  readonly pos: Float32Array;
  readonly vel: Float32Array;
  readonly life: Float32Array;
  readonly maxLife: Float32Array;
  readonly alpha: Float32Array;
  private readonly n: number;
  next = 0;

  constructor(n: number, size: number, colors: number[]) {
    this.n = n;
    this.pos = new Float32Array(n * 3).fill(-50);
    this.vel = new Float32Array(n * 3);
    this.life = new Float32Array(n);
    this.maxLife = new Float32Array(n).fill(1);
    this.alpha = new Float32Array(n);
    const col = new Float32Array(n * 3);
    const c = new THREE.Color();
    for (let i = 0; i < n; i++) {
      c.setHex(colors[i % colors.length]);
      col.set([c.r, c.g, c.b], i * 3);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(this.pos, 3));
    geo.setAttribute("aAlpha", new THREE.BufferAttribute(this.alpha, 1));
    geo.setAttribute("aColor", new THREE.BufferAttribute(col, 3));
    this.mat = particleMaterial(size);
    this.points = new THREE.Points(geo, this.mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 3;
  }

  /** Claim the next slot (oldest first). */
  spawn(x: number, y: number, z: number, vx: number, vy: number, vz: number, life: number): void {
    const i = this.next;
    this.next = (this.next + 1) % this.n;
    this.pos.set([x, y, z], i * 3);
    this.vel.set([vx, vy, vz], i * 3);
    this.life[i] = this.maxLife[i] = life;
  }

  /** Move, age and fade; returns whether any are still alive. */
  step(dt: number, gravity: number, drag: number, halfHeight: number): boolean {
    let live = false;
    const k = Math.max(0, 1 - drag * dt);
    for (let i = 0; i < this.n; i++) {
      if (this.life[i] <= 0) {
        this.alpha[i] = 0;
        continue;
      }
      live = true;
      this.life[i] -= dt;
      const o = i * 3;
      this.vel[o] *= k;
      this.vel[o + 2] *= k;
      this.vel[o + 1] = this.vel[o + 1] * k - gravity * dt;
      this.pos[o] += this.vel[o] * dt;
      this.pos[o + 1] = Math.max(0.02, this.pos[o + 1] + this.vel[o + 1] * dt);
      this.pos[o + 2] += this.vel[o + 2] * dt;
      const u = this.life[i] / this.maxLife[i];
      // Quick to light, slow to die, with a flicker.
      this.alpha[i] = this.life[i] <= 0 ? 0 : Math.min(1, (1 - u) * 8) * u * (0.75 + 0.25 * Math.sin(this.life[i] * 40 + i));
    }
    this.mat.uniforms.uHalfHeight.value = halfHeight;
    this.points.geometry.getAttribute("position").needsUpdate = true;
    this.points.geometry.getAttribute("aAlpha").needsUpdate = true;
    return live;
  }

  clear(): void {
    this.life.fill(0);
    this.alpha.fill(0);
    this.points.geometry.getAttribute("aAlpha").needsUpdate = true;
  }

  dispose(): void {
    this.points.geometry.dispose();
    this.mat.dispose();
  }
}

export class Descent {
  readonly group = new THREE.Group();
  /** Drops made this visit (diagnostics and tests). */
  count = 0;

  /** Seconds since the leap; -1 when idle. */
  private t = -1;
  private rate = 1;
  private landed = false;
  private x = 0;
  private z = 0;
  /** The player's heading when the leap started (the fall unwinds to it). */
  private heading = 0;
  private readonly sigil: THREE.Mesh;
  private readonly sigilMat: THREE.MeshBasicMaterial;
  private readonly sigilTex: THREE.CanvasTexture;
  private readonly rings: { mesh: THREE.Mesh; mat: THREE.MeshBasicMaterial; delay: number; dur: number; to: number }[] = [];
  private readonly dust: THREE.Mesh;
  private readonly dustMat: THREE.MeshBasicMaterial;
  private readonly dustTex: THREE.CanvasTexture;
  private readonly ringGeo: THREE.RingGeometry;
  private readonly planeGeo: THREE.PlaneGeometry;
  private readonly debris: Particles;
  private readonly embers: Particles;
  private emberClock = 0;

  constructor(scene: THREE.Scene) {
    this.planeGeo = new THREE.PlaneGeometry(2, 2);
    this.planeGeo.rotateX(-Math.PI / 2);
    this.ringGeo = new THREE.RingGeometry(0.9, 1, 64);
    this.ringGeo.rotateX(-Math.PI / 2);

    this.sigilTex = sigilTexture();
    this.sigilMat = new THREE.MeshBasicMaterial({ map: this.sigilTex, color: PALETTE.red, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, fog: false });
    this.sigil = new THREE.Mesh(this.planeGeo, this.sigilMat);
    this.sigil.scale.setScalar(SIGIL_R);
    this.sigil.position.y = 0.035;
    this.sigil.renderOrder = 2;

    this.dustTex = dustTexture();
    this.dustMat = new THREE.MeshBasicMaterial({ map: this.dustTex, color: PALETTE.bone, transparent: true, opacity: 0, depthWrite: false });
    this.dust = new THREE.Mesh(this.planeGeo, this.dustMat);
    this.dust.position.y = 0.05;
    this.dust.renderOrder = 2;

    // Two shockwaves: a fast red one and a slower pale one behind it.
    for (const [color, delay, dur, to] of [
      [PALETTE.red, 0, 0.75, 11],
      [PALETTE.bone, 0.12, 0.95, 7],
    ] as const) {
      const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
      const mesh = new THREE.Mesh(this.ringGeo, mat);
      mesh.position.y = 0.06;
      mesh.renderOrder = 2;
      this.rings.push({ mesh, mat, delay, dur, to });
      this.group.add(mesh);
    }

    this.debris = new Particles(DEBRIS, 0.07, [PALETTE.red, PALETTE.bone, PALETTE.crimson, PALETTE.red]);
    this.embers = new Particles(EMBERS, 0.05, [PALETTE.red, PALETTE.crimson, PALETTE.red, PALETTE.bone]);

    this.group.add(this.sigil, this.dust, this.debris.points, this.embers.points);
    this.group.visible = false;
    scene.add(this.group);
  }

  /** Leap from the sky onto (x, z), finishing facing `heading`. */
  start(x: number, z: number, heading: number): void {
    this.count++;
    this.t = 0;
    this.rate = 1;
    this.landed = false;
    this.x = x;
    this.z = z;
    this.heading = heading;
    this.emberClock = 0;
    this.group.visible = true;
    this.sigil.position.x = this.dust.position.x = x;
    this.sigil.position.z = this.dust.position.z = z;
    this.sigil.scale.setScalar(SIGIL_R);
    for (const r of this.rings) r.mesh.position.set(x, 0.06, z);
    this.debris.clear();
    this.embers.clear();
  }

  /** Still falling: the camera belongs to the descent and a key or click only speeds it up. */
  get falling(): boolean {
    return this.t >= 0 && this.t < LAND_T;
  }

  /** The descent is moving the camera (falling, or standing up from the landing). */
  get cameraActive(): boolean {
    return this.t >= 0 && this.t < LAND_T + RISE;
  }

  /** Walking and turning wait until the ronin has found their feet. */
  get locksMove(): boolean {
    return this.t >= 0 && this.t < LAND_T + FREE_AFTER;
  }

  get phase(): DescentPhase {
    if (this.t < 0 || this.t >= LAND_T + RISE) return "idle";
    return this.t < LAND_T ? "fall" : "land";
  }

  /** Camera height above the ground (metres). */
  get altitude(): number {
    return this.t < 0 ? EYE : this.heightAt(this.t);
  }

  /** Fall speed, 0 at the top of the leap to 1 at touchdown. */
  get speed(): number {
    if (this.t < APEX_T || this.t >= LAND_T) return 0;
    return (GRAVITY * (this.t - APEX_T)) / TOP_SPEED;
  }

  /** Seconds left until touchdown (0 once landed). */
  get untilLand(): number {
    return this.t < 0 ? 0 : Math.max(0, (LAND_T - this.t) / this.rate);
  }

  /** Hurry the rest of the fall (a key or click while falling). */
  skip(): void {
    if (this.falling) this.rate = SKIP_RATE;
  }

  private heightAt(t: number): number {
    if (t < LAND_T) {
      const s = t - APEX_T;
      return APEX_Y - 0.5 * GRAVITY * s * s;
    }
    return EYE - this.crouch(t - LAND_T);
  }

  /** How far below eye height the camera is, `d` seconds after touchdown. */
  private crouch(d: number): number {
    if (d < 0.09) return EYE - TOUCH_Y + (CROUCH - (EYE - TOUCH_Y)) * easeOut(d / 0.09);
    // Hold the crouch a beat, then stand.
    return CROUCH * (1 - easeInOut((d - HOLD) / (RISE - HOLD)));
  }

  /**
   * Camera pose for this frame. `lookYaw` / `lookPitch` are the player's own
   * look; the landing hands the view back to them as the ronin stands.
   */
  pose(lookYaw: number, lookPitch: number, out: DescentPose): DescentPose {
    const t = this.t;
    if (t < LAND_T) {
      const fall = clamp01((t - APEX_T) / (LAND_T - APEX_T));
      // The turn and the spiral snap round together, then hold still for the dive.
      const unwind = 1 - smooth(0, 1, t / SPIN_T);
      const yaw = this.heading + SPIN * unwind;
      // Spiral in from behind the view.
      const r = SPIRAL_R * unwind;
      out.x = Math.sin(yaw + Math.PI) * r;
      out.z = Math.cos(yaw + Math.PI) * r;
      out.y = this.heightAt(t);
      out.yaw = yaw;
      out.pitch = LOOK_DOWN + (LOOK_LAND - LOOK_DOWN) * smooth(0.45, 1, fall);
      // A slow lean into the turn, no high-frequency shake (it reads as stutter).
      out.roll = Math.sin(t * 2.4) * 0.03 * this.speed;
      out.fov = 1 + (FOV_FALL - 1) * smooth(0.1, 0.95, fall);
      return out;
    }
    const d = t - LAND_T;
    const stand = easeInOut((d - HOLD) / (RISE - HOLD));
    // Impact: a hard jolt that dies away fast.
    const shake = 0.13 * Math.exp(-d * 7);
    out.x = Math.sin(d * 90) * shake;
    out.z = Math.cos(d * 70) * shake * 0.5;
    out.y = this.heightAt(t) + Math.cos(d * 77) * shake * 0.6;
    out.yaw = lookYaw;
    const bow = LOOK_LAND - 0.12 * easeOut(d / 0.09);
    out.pitch = bow + (lookPitch - bow) * stand;
    out.roll = Math.sin(d * 50) * 0.045 * Math.exp(-d * 6);
    // The lens snaps back on impact, overshoots a little, settles.
    out.fov = d < 0.08 ? FOV_FALL + (0.9 - FOV_FALL) * (d / 0.08) : 0.9 + 0.1 * easeOut((d - 0.08) / (RISE - 0.08));
    return out;
  }

  /** Advance; returns true on the frame the ronin touches down. */
  update(dt: number, halfHeight: number): boolean {
    if (this.t < 0 || !(dt > 0)) return false;
    const was = this.t;
    this.t += dt * (this.t < LAND_T ? this.rate : 1);
    let touched = false;
    if (was < LAND_T && this.t >= LAND_T) {
      // Land exactly on the beat, whatever the frame time.
      this.t = LAND_T;
      this.landed = true;
      touched = true;
      this.impact();
    }
    const t = this.t;

    // The sigil: a slow-turning target below, wide while you are high and
    // tightening onto the landing spot as the ground comes up; it flares on impact.
    if (t < LAND_T) {
      const high = clamp01((this.heightAt(t) - 2) / 40);
      this.sigil.scale.setScalar(SIGIL_R * (1 + 0.9 * high));
      this.sigilMat.opacity = 0.75 + 0.25 * Math.sin(t * 9);
      this.sigil.rotation.y += dt * 0.6;
    } else {
      const d = t - LAND_T;
      this.sigilMat.opacity = Math.max(0, d < 0.06 ? 0.9 : Math.exp(-d * 2.2) - 0.04);
      this.sigil.scale.setScalar(SIGIL_R * (1 + 0.35 * easeOut(d / 0.6)));
      this.sigil.rotation.y += dt * (0.6 + 5 * Math.exp(-d * 3));

      for (const r of this.rings) {
        const u = (d - r.delay) / r.dur;
        r.mesh.visible = u > 0 && u < 1;
        if (!r.mesh.visible) continue;
        r.mesh.scale.setScalar(0.5 + (r.to - 0.5) * easeOut(u));
        r.mat.opacity = (1 - u) * (1 - u);
      }

      const du = d / 1.3;
      this.dust.visible = du < 1;
      this.dust.scale.setScalar(1 + 5 * easeOut(du));
      this.dustMat.opacity = 0.45 * (1 - du) * Math.min(1, d * 12);

      // Embers rise around the ronin while they stand: the aura.
      if (d < 1.5) {
        this.emberClock += dt * 46 * (1 - d / 1.5);
        while (this.emberClock >= 1) {
          this.emberClock -= 1;
          const a = Math.random() * Math.PI * 2;
          const rr = 0.65 + Math.random() * 0.9;
          const swirl = 0.6;
          this.embers.spawn(
            this.x + Math.cos(a) * rr,
            0.05 + Math.random() * 0.25,
            this.z + Math.sin(a) * rr,
            -Math.sin(a) * swirl,
            0.9 + Math.random() * 1.4,
            Math.cos(a) * swirl,
            0.8 + Math.random() * 0.8,
          );
        }
      }
    }

    const debrisLive = this.debris.step(dt, 9, 1.2, halfHeight);
    const embersLive = this.embers.step(dt, -0.4, 0.8, halfHeight);
    if (this.landed && t >= LAND_T + FX_TAIL && !debrisLive && !embersLive) {
      this.t = -1;
      this.group.visible = false;
    }
    return touched;
  }

  /** Debris thrown out of the crater, low and fast. */
  private impact(): void {
    for (let n = 0; n < DEBRIS; n++) {
      const a = Math.random() * Math.PI * 2;
      const r = 0.3 + Math.random() * 0.5;
      const out = 2 + Math.random() * 4.5;
      this.debris.spawn(this.x + Math.cos(a) * r, 0.06, this.z + Math.sin(a) * r, Math.cos(a) * out, 1.2 + Math.random() * 3.8, Math.sin(a) * out, 0.5 + Math.random() * 0.9);
    }
  }

  /** Stop at once (e.g. the page is torn down mid-fall). */
  cancel(): void {
    this.t = -1;
    this.group.visible = false;
  }

  dispose(): void {
    this.group.removeFromParent();
    this.planeGeo.dispose();
    this.ringGeo.dispose();
    this.sigilTex.dispose();
    this.sigilMat.dispose();
    this.dustTex.dispose();
    this.dustMat.dispose();
    for (const r of this.rings) r.mat.dispose();
    this.debris.dispose();
    this.embers.dispose();
  }
}
