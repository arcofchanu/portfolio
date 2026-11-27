/**
 * Tool pictures: the default picture (pixel art in the palette, used when a
 * tool has no image or its image will not load) and a loader that fits any
 * picture into the 4:3 bench screen. Shared by the forge dialog and the 3D
 * bench screens so both show the same thing.
 */

export const TOOL_IMAGE_W = 128;
export const TOOL_IMAGE_H = 96;

function canvas(): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement("canvas");
  c.width = TOOL_IMAGE_W;
  c.height = TOOL_IMAGE_H;
  const ctx = c.getContext("2d");
  if (!ctx) throw new Error("2D canvas unavailable");
  return [c, ctx];
}

/** A dark plate with a grid, red corner brackets and the kanji for "tool". */
export function defaultToolCanvas(): HTMLCanvasElement {
  const [c, ctx] = canvas();
  const W = TOOL_IMAGE_W;
  const H = TOOL_IMAGE_H;
  ctx.imageSmoothingEnabled = false;
  ctx.fillStyle = "#0e0e10";
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = "#141417";
  ctx.fillRect(4, 4, W - 8, H - 8);
  ctx.fillStyle = "#1d1d21";
  for (let x = 12; x < W - 4; x += 8) ctx.fillRect(x, 4, 1, H - 8);
  for (let y = 12; y < H - 4; y += 8) ctx.fillRect(4, y, W - 8, 1);
  // viewfinder brackets
  ctx.fillStyle = "#e10600";
  const L = 12;
  const I = 9;
  for (const [x, y, dx, dy] of [
    [I, I, 1, 1],
    [W - I, I, -1, 1],
    [I, H - I, 1, -1],
    [W - I, H - I, -1, -1],
  ]) {
    ctx.fillRect(dx > 0 ? x : x - L, dy > 0 ? y : y - 2, L, 2);
    ctx.fillRect(dx > 0 ? x : x - 2, dy > 0 ? y : y - L, 2, L);
  }
  ctx.font = "500 40px 'Noto Sans JP', sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText("具", W / 2, H / 2 - 4);
  ctx.fillStyle = "#8a8f98";
  ctx.fillRect(W / 2 - 18, H / 2 + 24, 36, 1);
  ctx.fillStyle = "#e8e6e3";
  for (let i = 0; i < 3; i++) ctx.fillRect(W / 2 - 6 + i * 5, H / 2 + 29, 2, 2);
  return c;
}

let defaultUrl = "";

/** The default picture as a data URL, for <img> elements. */
export function defaultToolImageUrl(): string {
  if (!defaultUrl) defaultUrl = defaultToolCanvas().toDataURL("image/png");
  return defaultUrl;
}

/** Fit a loaded picture into a 4:3 canvas, letterboxed on onyx. */
function fit(img: HTMLImageElement): HTMLCanvasElement {
  const [c, ctx] = canvas();
  ctx.fillStyle = "#0e0e10";
  ctx.fillRect(0, 0, TOOL_IMAGE_W, TOOL_IMAGE_H);
  const s = Math.min(TOOL_IMAGE_W / img.naturalWidth, TOOL_IMAGE_H / img.naturalHeight);
  const w = Math.max(1, Math.round(img.naturalWidth * s));
  const h = Math.max(1, Math.round(img.naturalHeight * s));
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(img, Math.floor((TOOL_IMAGE_W - w) / 2), Math.floor((TOOL_IMAGE_H - h) / 2), w, h);
  return c;
}

/**
 * Load a picture for a WebGL texture. It must be same-origin or served with
 * CORS, otherwise the browser will not let WebGL read it: then onFail runs
 * and the caller keeps the default picture.
 */
export function loadToolImage(url: string, onLoad: (c: HTMLCanvasElement) => void, onFail: () => void): void {
  if (!url) {
    onFail();
    return;
  }
  const img = new Image();
  img.crossOrigin = "anonymous";
  img.decoding = "async";
  img.onload = () => {
    if (!img.naturalWidth || !img.naturalHeight) return onFail();
    try {
      onLoad(fit(img));
    } catch {
      onFail();
    }
  };
  img.onerror = () => onFail();
  img.src = url;
}
