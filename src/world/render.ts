/**
 * Low-resolution render pass and quality modes.
 *
 * The scene renders into a small canvas buffer (window size / pixel size) and
 * CSS scales it up with nearest-neighbour filtering, so the world reads as
 * pixel art while the HTML interface above it stays crisp.
 *
 * Quality is chosen automatically from frame time: two consecutive slow
 * 2-second windows drop to "low" (larger pixels, no reflection pass, half the
 * rain). `?q=low` or `?q=high` in the URL pins a mode for testing.
 */

import * as THREE from "three";

export type Quality = "high" | "low";

export interface PixelRendererOptions {
  canvas: HTMLCanvasElement;
  touch: boolean;
  onQualityChange?: (quality: Quality) => void;
}

const SLOW_FRAME_MS = 30; // ~33 fps
const WINDOW_MS = 2000;

export class PixelRenderer {
  readonly renderer: THREE.WebGLRenderer;
  quality: Quality = "high";
  width = 1;
  height = 1;

  private readonly basePixel: number;
  private readonly pinned: boolean;
  private readonly onQualityChange?: (quality: Quality) => void;

  private windowStart = 0;
  private windowFrames = 0;
  private windowTime = 0;
  private slowWindows = 0;
  private warmedUp = false;

  constructor(opts: PixelRendererOptions) {
    this.onQualityChange = opts.onQualityChange;
    this.basePixel = opts.touch ? 3 : 4;

    const q = new URLSearchParams(location.search).get("q");
    this.pinned = q === "low" || q === "high";
    if (q === "low") this.quality = "low";

    this.renderer = new THREE.WebGLRenderer({
      canvas: opts.canvas,
      antialias: false,
      alpha: false,
      stencil: false,
      depth: true,
      powerPreference: "high-performance",
    });
    this.renderer.setPixelRatio(1);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.NoToneMapping;
    this.renderer.setClearColor(0x0e0e10, 1);
    this.renderer.sortObjects = true;
  }

  get pixelSize(): number {
    return this.basePixel + (this.quality === "low" ? 1 : 0);
  }

  resize(camera: THREE.PerspectiveCamera): void {
    const px = this.pixelSize;
    const w = Math.max(1, Math.floor(window.innerWidth / px));
    const h = Math.max(1, Math.floor(window.innerHeight / px));
    if (w === this.width && h === this.height) return;
    this.width = w;
    this.height = h;
    this.renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }

  setQuality(quality: Quality, camera: THREE.PerspectiveCamera): void {
    if (quality === this.quality) return;
    this.quality = quality;
    this.width = 0; // force resize
    this.resize(camera);
    this.onQualityChange?.(quality);
  }

  /**
   * Render one frame and feed the frame-time heuristic. `measure` false leaves
   * the frame out (the drop from the sky sees the whole district at once, which
   * says nothing about walking speed) and restarts the current window.
   */
  render(scene: THREE.Scene, camera: THREE.PerspectiveCamera, dtMs: number, now: number, measure = true): void {
    this.renderer.render(scene, camera);
    if (this.pinned || this.quality === "low") return;
    if (!measure) {
      this.windowStart = now;
      this.windowFrames = 0;
      this.windowTime = 0;
      return;
    }

    if (this.windowStart === 0) this.windowStart = now;
    // Ignore hitches from tab switches and the very first frames.
    if (dtMs < 250) {
      this.windowFrames++;
      this.windowTime += dtMs;
    }
    if (now - this.windowStart >= WINDOW_MS) {
      const avg = this.windowFrames > 0 ? this.windowTime / this.windowFrames : 0;
      if (!this.warmedUp) {
        this.warmedUp = true;
      } else if (avg > SLOW_FRAME_MS && this.windowFrames > 10) {
        this.slowWindows++;
        if (this.slowWindows >= 2) this.setQuality("low", camera);
      } else {
        this.slowWindows = 0;
      }
      this.windowStart = now;
      this.windowFrames = 0;
      this.windowTime = 0;
    }
  }

  dispose(): void {
    this.renderer.dispose();
  }
}
