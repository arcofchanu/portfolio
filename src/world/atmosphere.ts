/**
 * The air over the district: paper lanterns rising past the skyline at night
 * and a low mist crawling over the paving from dusk to dawn. One draw call
 * each, moved entirely in the shader, no lights.
 */

import * as THREE from "three";
import { WORLD, ZONE_BY_ID } from "./map";

const LANTERNS = 54;

export class Atmosphere {
  readonly lanterns: THREE.Points;
  readonly mist: THREE.Mesh;
  private readonly lanternMat: THREE.ShaderMaterial;
  private readonly mistMat: THREE.ShaderMaterial;
  private readonly still: boolean;

  constructor(scene: THREE.Scene, opts: { reducedMotion: boolean }) {
    this.still = opts.reducedMotion;

    const pos = new Float32Array(LANTERNS * 3);
    const seed = new Float32Array(LANTERNS);
    for (let i = 0; i < LANTERNS; i++) {
      const a = Math.random() * Math.PI * 2;
      const r = 26 + Math.random() * 40;
      pos.set([Math.cos(a) * r, 0, Math.sin(a) * r], i * 3);
      seed[i] = Math.random();
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    geo.setAttribute("aSeed", new THREE.BufferAttribute(seed, 1));
    this.lanternMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: { uTime: { value: 0 }, uHalfHeight: { value: 90 }, uDark: { value: 0 } },
      vertexShader: /* glsl */ `
        attribute float aSeed;
        uniform float uTime;
        uniform float uHalfHeight;
        varying float vAlpha;
        varying float vPx;
        void main() {
          // Each climbs from the rooftops and burns out high up, then starts again.
          float u = fract(aSeed * 7.31 + uTime * (0.008 + aSeed * 0.007));
          vec3 p = position + vec3(sin(uTime * 0.11 + aSeed * 40.0) * 2.0 + u * 9.0, 7.0 + u * 38.0, cos(uTime * 0.09 + aSeed * 23.0) * 2.0);
          vec4 mv = viewMatrix * vec4(p, 1.0);
          vPx = clamp(1.0 * projectionMatrix[1][1] * uHalfHeight / max(0.1, -mv.z), 2.0, 7.0);
          gl_PointSize = vPx;
          vAlpha = smoothstep(0.0, 0.08, u) * (1.0 - smoothstep(0.72, 1.0, u)) * (0.82 + 0.18 * sin(uTime * 3.0 + aSeed * 60.0));
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uDark;
        varying float vAlpha;
        varying float vPx;
        void main() {
          // A tall paper bag, brightest at the flame.
          if (vPx > 3.0 && abs(gl_PointCoord.x - 0.5) > 0.36) discard;
          float a = vAlpha * uDark;
          if (a < 0.04) discard;
          gl_FragColor = vec4(mix(vec3(0.55, 0.03, 0.01), vec3(1.0, 0.42, 0.13), gl_PointCoord.y), a);
          #include <colorspace_fragment>
        }
      `,
    });
    this.lanterns = new THREE.Points(geo, this.lanternMat);
    this.lanterns.name = "sky-lanterns";
    this.lanterns.frustumCulled = false;

    const plane = new THREE.PlaneGeometry(WORLD.w, WORLD.d);
    plane.rotateX(-Math.PI / 2);
    const d = ZONE_BY_ID.dojo.rect;
    const v = ZONE_BY_ID.cave.rect;
    this.mistMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: {
        uTime: { value: 0 },
        uDark: { value: 0 },
        uCave: { value: new THREE.Vector4(v.x0, v.z0 - 1, v.x1 + 1, v.z1 + 1) },
        uDojo: { value: new THREE.Vector4(d.x0 - 0.3, d.z0 - 0.3, d.x1 + 0.3, d.z1 + 0.3) },
      },
      vertexShader: /* glsl */ `
        varying vec2 vPos;
        varying float vDist;
        void main() {
          vec4 w = modelMatrix * vec4(position, 1.0);
          vPos = w.xz;
          vec4 mv = viewMatrix * w;
          vDist = -mv.z;
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform float uDark;
        uniform vec4 uDojo;
        uniform vec4 uCave;
        varying vec2 vPos;
        varying float vDist;
        float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float noise(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
        }
        void main() {
          // Not indoors, nor across the cave's roof and steps.
          if (vPos.x > uCave.x && vPos.x < uCave.z && vPos.y > uCave.y && vPos.y < uCave.w) discard;
          if (vPos.x > uDojo.x && vPos.x < uDojo.z && vPos.y > uDojo.y && vPos.y < uDojo.w) discard;
          vec2 p = vPos * 0.16;
          float n = 0.65 * noise(p + vec2(uTime * 0.045, uTime * 0.02)) + 0.35 * noise(p * 2.6 - vec2(uTime * 0.06, 0.0));
          float a = smoothstep(0.42, 0.85, n) * 0.34 * uDark * smoothstep(1.0, 6.0, vDist) * (1.0 - smoothstep(38.0, 70.0, vDist));
          if (a < 0.01) discard;
          gl_FragColor = vec4(0.17, 0.13, 0.145, a);
          #include <colorspace_fragment>
        }
      `,
    });
    this.mist = new THREE.Mesh(plane, this.mistMat);
    this.mist.name = "mist";
    this.mist.position.set(WORLD.minX + WORLD.w / 2, 0.3, WORLD.minZ + WORLD.d / 2);
    this.mist.renderOrder = 1;

    scene.add(this.lanterns, this.mist);
  }

  update(t: number, halfHeight: number): void {
    this.lanternMat.uniforms.uHalfHeight.value = halfHeight;
    if (this.still) return;
    this.lanternMat.uniforms.uTime.value = t;
    this.mistMat.uniforms.uTime.value = t;
  }

  /** 1 at night, 0 by day. */
  setDark(dark: number): void {
    this.lanternMat.uniforms.uDark.value = this.mistMat.uniforms.uDark.value = dark;
    this.lanterns.visible = this.mist.visible = dark > 0.02;
  }

  dispose(): void {
    this.lanterns.geometry.dispose();
    this.lanternMat.dispose();
    this.mist.geometry.dispose();
    this.mistMat.dispose();
  }
}
