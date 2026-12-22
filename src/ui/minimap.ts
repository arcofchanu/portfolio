/**
 * The minimap in the corner of the HUD: the district north up, the section
 * you are in highlighted, you as a dot with a facing line. Clicking it opens
 * the full map (the direction board's dialog) from anywhere. Sections start
 * unlit; each lights up the first time you set foot in it.
 */

import { ZONES, zoneAt, type ZoneId } from "../world/map";
import { districtMap } from "./districtMap";

export interface Minimap {
  update(x: number, z: number, yaw: number): void;
}

export function createMinimap(hud: HTMLElement, onOpen: () => void): Minimap {
  const root = document.createElement("button");
  root.type = "button";
  root.className = "minimap";
  root.title = "Open the map";
  root.setAttribute("aria-label", "Open the map");
  const caption = document.createElement("span");
  caption.className = "minimap-caption";
  const kanji = document.createElement("span");
  kanji.className = "kanji";
  kanji.textContent = "地図";
  const count = document.createElement("span");
  count.className = "minimap-count";
  count.textContent = `0 of ${ZONES.length} found`;
  caption.append(kanji, count);
  const found = new Set<ZoneId>();
  const m = districtMap({ names: false, marker: 1.9 });
  root.append(caption, m.svg);
  hud.append(root);
  root.addEventListener("click", () => {
    // Drop focus so a later Space or Enter (interact) does not press the map again.
    root.blur();
    onOpen();
  });

  let last = { x: NaN, z: NaN, yaw: NaN };
  return {
    update(x, z, yaw) {
      if (Math.abs(x - last.x) < 0.05 && Math.abs(z - last.z) < 0.05 && Math.abs(yaw - last.yaw) < 0.02) return;
      last = { x, z, yaw };
      m.setHere(x, z, yaw);
      const zone = zoneAt(x, z)?.id ?? null;
      m.setCurrent(zone);
      if (!zone || found.has(zone)) return;
      found.add(zone);
      m.setFound(zone);
      count.textContent = found.size === ZONES.length ? "All found" : `${found.size} of ${ZONES.length} found`;
    },
  };
}
