/**
 * The operator's profile picture: a default pixel ronin (kasa hat, glowing
 * visor, katana over the shoulder) for when none is set, a loader that crops
 * any picture to a square, and the red hologram treatment the 3D ID card uses.
 * The HTML views tint the picture with CSS instead, so any web address works there.
 */

export const PORTRAIT_SIZE = 128;
/** The default ronin is drawn on a 32 × 32 grid, scaled up 4×. */
const GRID = 32;

function square(): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement("canvas");
  c.width = PORTRAIT_SIZE;
  c.height = PORTRAIT_SIZE;
  const ctx = c.getContext("2d");
  if (!ctx) throw new Error("2D canvas unavailable");
  return [c, ctx];
}

/** Grey levels only (the hologram tints by brightness); the background stays transparent. */
export function defaultPortraitCanvas(): HTMLCanvasElement {
  const [c, ctx] = square();
  const px = PORTRAIT_SIZE / GRID;
  const put = (x0: number, x1: number, y: number, lum: number): void => {
    const v = Math.round(lum * 232);
    ctx.fillStyle = `rgb(${v},${v},${v})`;
    ctx.fillRect(x0 * px, y * px, (x1 - x0 + 1) * px, px);
  };
  // Kasa: a wide woven cone, brightest at the brim.
  const hat = [
    [14, 17],
    [12, 19],
    [10, 21],
    [8, 23],
    [6, 25],
    [4, 27],
  ];
  hat.forEach(([a, b], i) => {
    put(a, b, 5 + i, 0.78);
    if (i > 1) for (let x = a + 1; x < b; x += 3) put(x, x, 5 + i, 0.6);
  });
  put(3, 28, 11, 0.95);
  put(9, 22, 12, 0.12);
  // Face in shadow, a glowing visor across the eyes.
  for (let y = 13; y <= 19; y++) put(11, 20, y, 0.42);
  put(11, 20, 15, 1);
  put(12, 19, 16, 0.7);
  put(13, 18, 20, 0.36);
  put(14, 17, 21, 0.32);
  // Shoulders and kimono, with a bright crossed collar.
  const body = [
    [9, 22],
    [7, 24],
    [5, 26],
  ];
  body.forEach(([a, b], i) => put(a, b, 22 + i, 0.5));
  for (let y = 25; y < GRID; y++) put(3, 28, y, 0.5);
  for (let y = 22; y <= 28; y++) {
    const d = Math.floor((y - 22) / 2);
    put(12 + d, 12 + d, y, 0.9);
    put(19 - d, 19 - d, y, 0.9);
  }
  // Katana hilt over the right shoulder.
  for (let i = 0; i < 7; i++) put(23 + i, 24 + i, 16 + i, 0.92);
  put(25, 26, 18, 0.6);
  return c;
}

let defaultUrl = "";

/** The default ronin as a data URL, for <img> elements. */
export function defaultPortraitUrl(): string {
  if (!defaultUrl) defaultUrl = defaultPortraitCanvas().toDataURL("image/png");
  return defaultUrl;
}

/** Point an <img> at the portrait, falling back to the default ronin if it will not load. */
export function setPortrait(img: HTMLImageElement, image: string | undefined): void {
  img.decoding = "async";
  img.alt = "";
  const useDefault = (): void => {
    img.classList.add("is-default");
    img.src = defaultPortraitUrl();
  };
  if (!image) return useDefault();
  img.addEventListener("error", useDefault, { once: true });
  img.src = image;
}

/**
 * Load a picture for the 3D card, cropped to a square (a little above centre,
 * where faces usually are). It must be same-origin or served with CORS; if not,
 * onFail runs and the card keeps the default ronin.
 */
export function loadPortrait(url: string, onLoad: (c: HTMLCanvasElement) => void, onFail: () => void): void {
  if (!url) {
    onFail();
    return;
  }
  const img = new Image();
  img.crossOrigin = "anonymous";
  img.decoding = "async";
  img.onload = () => {
    const w = img.naturalWidth;
    const h = img.naturalHeight;
    if (!w || !h) return onFail();
    try {
      const [c, ctx] = square();
      const side = Math.min(w, h);
      const sx = (w - side) / 2;
      const sy = Math.max(0, Math.min(h - side, (h - side) * 0.35));
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(img, sx, sy, side, side, 0, 0, PORTRAIT_SIZE, PORTRAIT_SIZE);
      onLoad(c);
    } catch {
      onFail();
    }
  };
  img.onerror = () => onFail();
  img.src = url;
}

/**
 * Red hologram: brightness becomes light (dark → clear, mid → signal red,
 * highlights → near bone), every other row dimmed for scanlines.
 */
export function hologram(src: HTMLCanvasElement): HTMLCanvasElement {
  const [c, ctx] = square();
  ctx.drawImage(src, 0, 0, PORTRAIT_SIZE, PORTRAIT_SIZE);
  const img = ctx.getImageData(0, 0, PORTRAIT_SIZE, PORTRAIT_SIZE);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const y = Math.floor(i / 4 / PORTRAIT_SIZE);
    const l = (0.3 * d[i] + 0.59 * d[i + 1] + 0.11 * d[i + 2]) / 255;
    const hot = Math.max(0, l - 0.6) / 0.4;
    d[i] = Math.min(255, 60 + 195 * Math.min(1, l * 1.6));
    d[i + 1] = 6 + 190 * hot;
    d[i + 2] = 180 * hot;
    const scan = y % 2 ? 0.55 : 1;
    d[i + 3] = (d[i + 3] / 255) * Math.min(1, l * 1.5) * 255 * scan;
  }
  ctx.putImageData(img, 0, 0);
  return c;
}
