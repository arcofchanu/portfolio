/**
 * The district from above, north up, as SVG: sections with their kanji (and,
 * on the full map, their English names), roads, the canal and bridge, the
 * pond, the direction board and you. Shared by the direction board's dialog
 * and the HUD minimap.
 */

import { BRIDGE, CANAL, POND, ROADS, SIGNPOST, WORLD, ZONES, type ZoneId } from "../world/map";

export interface DistrictMap {
  svg: SVGSVGElement;
  /** Move your marker (ground position and look direction). */
  setHere(x: number, z: number, yaw: number): void;
  /** Light a section's kanji once you have been there (the minimap). */
  setFound(zone: ZoneId): void;
  /** Highlight the section you are in (null: none). */
  setCurrent(zone: ZoneId | null): void;
}

interface MapOptions {
  /** Show English names under the kanji (the full map). */
  names: boolean;
  /** Click a section to walk to it. */
  travel?: (zone: ZoneId) => void;
  /** Size of your marker (bigger on the small map, so it stays visible). */
  marker?: number;
}

function svg<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number>, className?: string): SVGElementTagNameMap[K] {
  const e = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
  if (className) e.setAttribute("class", className);
  return e;
}

/** Long names break onto two lines so they fit inside their section. */
const NAME_LINES: Partial<Record<ZoneId, string[]>> = {
  shrine: ["Shrine of", "Blades"],
  archive: ["Scroll", "Archive"],
  cave: ["Hidden", "Cave"],
};

export function districtMap(opts: MapOptions): DistrictMap {
  const map = svg("svg", { viewBox: `${WORLD.minX} ${WORLD.minZ} ${WORLD.w} ${WORLD.d}`, role: "img", "aria-label": "Map of the district" }, opts.names ? "district-map full" : "district-map");
  const rect = (r: { x0: number; z0: number; x1: number; z1: number }, className: string): SVGRectElement =>
    svg("rect", { x: r.x0, y: r.z0, width: r.x1 - r.x0, height: r.z1 - r.z0 }, className);
  for (const r of ROADS) map.append(rect(r, "road"));
  map.append(rect(CANAL, "canal"), rect(BRIDGE, "road"));

  const zoneRects = new Map<ZoneId, SVGRectElement>();
  const labels: SVGElement[] = [];
  const kanjiOf = new Map<ZoneId, SVGElement>();
  for (const z of ZONES) {
    const g = svg("g", {}, opts.travel ? "zone go" : "zone");
    const title = svg("title", {});
    title.textContent = z.name;
    const r = rect(z.rect, "zone-rect");
    zoneRects.set(z.id, r);
    g.append(title, r);
    if (opts.travel) g.addEventListener("click", () => opts.travel?.(z.id));
    map.append(g);

    // The pond fills the crossroads' centre, so its label sits in the south-west corner.
    const corner = z.id === "crossroads";
    const cx = corner ? z.rect.x0 + 2 : (z.rect.x0 + z.rect.x1) / 2;
    const cy = corner ? z.rect.z1 - (opts.names ? 6.5 : 4) : (z.rect.z0 + z.rect.z1) / 2;
    const anchor = corner ? "start" : "middle";
    const lines = opts.names ? (NAME_LINES[z.id] ?? [z.name]) : [];
    const kanji = svg("text", { x: cx, y: cy - (opts.names ? 1.4 + lines.length * 1.3 : 0), "text-anchor": anchor }, "zone-kanji");
    kanji.textContent = z.kanji;
    labels.push(kanji);
    kanjiOf.set(z.id, kanji);
    lines.forEach((line, i) => {
      const name = svg("text", { x: cx, y: cy + 1.6 + i * 2.7, "text-anchor": anchor }, "zone-name");
      name.textContent = line;
      labels.push(name);
    });
  }
  map.append(svg("ellipse", { cx: POND.x, cy: POND.z, rx: POND.rx, ry: POND.rz }, "pond"), ...labels);
  map.append(svg("rect", { x: SIGNPOST.x - 0.8, y: SIGNPOST.z - 0.8, width: 1.6, height: 1.6 }, "board"));

  const you = svg("g", {}, "you");
  const heading = svg("line", { x1: 0, y1: 0, x2: 0, y2: 3.4 });
  you.append(heading, svg("circle", { r: 1.3 }));
  map.append(you);

  let current: ZoneId | null = null;
  return {
    svg: map,
    setHere(x, z, yaw) {
      you.setAttribute("transform", `translate(${x.toFixed(2)} ${z.toFixed(2)}) scale(${opts.marker ?? 1})`);
      heading.setAttribute("x2", (Math.sin(yaw) * 3.4).toFixed(2));
      heading.setAttribute("y2", (Math.cos(yaw) * 3.4).toFixed(2));
    },
    setFound(zone) {
      kanjiOf.get(zone)?.classList.add("found");
    },
    setCurrent(zone) {
      if (zone === current) return;
      if (current) zoneRects.get(current)?.classList.remove("current");
      current = zone;
      if (zone) zoneRects.get(zone)?.classList.add("current");
    },
  };
}
