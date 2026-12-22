/**
 * HTML dialogs for each zone, plus the Index view.
 *
 * The central stands (shrine altar, archive terminal, forge furnace and
 * anvil) open a catalogue: every entry as a tile, logo and title only. A
 * blade, scroll or tool opens as one entry with previous / next; a strip of
 * small icons for every entry sits outside the dialog (right of it, or above
 * the card on phones) to jump to any other. A blade shows its rank, a scroll
 * the whole write-up (Markdown), a tool its picture. The Index keeps full
 * lists; clicking an entry there opens it.
 *
 * Dialogs sit in the centre of the screen; the Index
 * is a side panel (bottom sheet on phones). Every value comes from
 * the content/ folder; null and empty strings render as a dash.
 */

import { writeupImage } from "../content";
import { DASH, daysSince, fmtDate, fmtNum, fmtText, plural } from "../format";
import { defaultToolImageUrl } from "../toolImage";
import { setPortrait } from "../portrait";
import type { Progress, Win } from "../types";
import type { InteractKind } from "../world/build";
import { SIGNPOST, SIGNPOST_ZONES, ZONE_BY_ID, ZONE_ENTRY, zoneAt, type Pt, type ZoneId } from "../world/map";
import { districtMap } from "./districtMap";
import { renderMarkdown } from "./markdown";

export interface Panels {
  /** Open a dialog. Returns the action actually shown (item dialogs opened without an index show their first entry). */
  open(action: InteractKind): InteractKind;
  openIndex(): void;
  close(): void;
  isOpen(): boolean;
}

interface PanelOptions {
  reducedMotion: boolean;
  /** Called after the panel closes (focus returns to the world). */
  onClose?: () => void;
  /** Previous / next inside an item dialog. */
  onNavigate?: (action: InteractKind) => void;
  /** Where the player stands and looks (the direction board's map and bearings). */
  here?: () => { x: number; z: number; yaw: number };
  /** Walking distance in metres to a section's entrance, or null if there is no way there. */
  routeLength?: (zone: ZoneId) => number | null;
  /** "Walk there" on the direction board. */
  onTravel?: (zone: ZoneId) => void;
}

type ItemKind = "blades" | "scrolls" | "forge" | "chests";

// ---------------------------------------------------------------------------
//  Tiny DOM helpers (textContent only, never innerHTML with data)
// ---------------------------------------------------------------------------

type Child = Node | string | null | undefined | false;

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, ...children: Child[]): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (className) e.className = className;
  for (const c of children) {
    if (c === null || c === undefined || c === false) continue;
    e.append(typeof c === "string" ? document.createTextNode(c) : c);
  }
  return e;
}

function isValidHttpUrl(url: string): boolean {
  try {
    const u = new URL(url);
    return u.protocol === "https:" || u.protocol === "http:";
  } catch {
    return false;
  }
}

function link(label: string, url: string): HTMLElement {
  const text = fmtText(label);
  if (!isValidHttpUrl(url)) return el("span", "muted", text);
  const a = el("a", undefined, text);
  a.href = url;
  a.target = "_blank";
  a.rel = "noopener noreferrer";
  return a;
}

function linkButton(label: string, url: string): HTMLElement | null {
  if (!isValidHttpUrl(url)) return null;
  const a = el("a", "btn-ghost primary", label);
  a.href = url;
  a.target = "_blank";
  a.rel = "noopener noreferrer";
  return a;
}

function button(label: string, className: string, onClick: () => void): HTMLButtonElement {
  const b = el("button", className, label);
  b.type = "button";
  b.addEventListener("click", onClick);
  return b;
}

function valueOrDash(s: string): HTMLElement {
  const t = fmtText(s);
  return el("span", t === DASH ? "dash" : "value", t);
}

function label(text: string): HTMLElement {
  return el("div", "label", text);
}

function sectionTitle(kanji: string, title: string, count?: number): HTMLElement {
  return el(
    "h3",
    "section-title",
    el("span", "kanji", kanji),
    title,
    count !== undefined ? el("span", "count", String(count)) : null,
  );
}

function emptyNote(text: string): HTMLElement {
  return el("p", "empty", text);
}

function tagList(tags: string[]): HTMLElement | null {
  if (!tags.length) return null;
  const t = el("div", "tags");
  for (const tag of tags) t.append(el("span", "tag", tag));
  return t;
}

// ---------------------------------------------------------------------------
//  Count-up numbers
// ---------------------------------------------------------------------------

function bigNumber(value: number | null, animate: boolean): HTMLElement {
  const e = el("div", "big");
  if (value === null || Number.isNaN(value)) {
    e.append(el("span", "dash", DASH));
    return e;
  }
  if (!animate || value === 0) {
    e.textContent = String(value);
    return e;
  }
  e.textContent = "0";
  const start = performance.now();
  const dur = 700;
  const step = (now: number): void => {
    const t = Math.min(1, (now - start) / dur);
    const eased = 1 - Math.pow(1 - t, 3);
    e.textContent = String(Math.round(value * eased));
    if (t < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
  return e;
}

// ---------------------------------------------------------------------------
//  Content builders
// ---------------------------------------------------------------------------

/** The operator's portrait as a small red hologram (the default ronin when none is set). */
function portraitMark(image: string | undefined): HTMLElement {
  const img = el("img");
  setPortrait(img, image);
  return el("div", "card-mark holo-mini", img);
}

function operatorCard(p: Progress): HTMLElement {
  const o = p.operator;
  const card = el("div", "card");
  card.append(
    el(
      "div",
      "card-top",
      portraitMark(o.image),
      el("div", "card-id", el("div", "handle", fmtText(o.handle)), el("div", "title", fmtText(o.title))),
    ),
  );
  const grid = el("div", "card-grid");
  grid.append(
    el("div", "field", label("Focus"), valueOrDash(o.focus)),
    el("div", "field", label("Since"), valueOrDash(o.since)),
  );
  const platforms = el("div", "field wide", label("Platforms"));
  platforms.append(tagList(o.platforms) ?? el("span", "dash", DASH));
  grid.append(platforms);

  const path = el("div", "field wide", label("Path so far"));
  if (o.path.length) {
    const row = el("div", "path");
    o.path.forEach((step, i) => {
      if (i > 0) row.append(el("span", "sep", "›"));
      row.append(el("span", undefined, step));
    });
    path.append(row);
  } else path.append(el("span", "dash", DASH));
  grid.append(path);

  // Arena standing at a glance (from content/arena/stats.ts).
  const g = p.gsa;
  const mini = (name: string, v: number | null, hash = false): HTMLElement =>
    el("div", "mini", el("span", "mini-label", name), el("span", v === null ? "mini-value dash" : "mini-value", v === null ? DASH : `${hash ? "#" : ""}${v}`));
  grid.append(el("div", "field wide", label("Gray Swan Arena"), el("div", "arena-mini", mini("Rank", g.rank, true), mini("Best", g.bestRank, true), mini("Breaks", g.totalBreaks), mini("Payouts", g.payouts))));

  const links = el("div", "field wide", label("Links"));
  if (o.links.length) {
    const row = el("div", "links");
    for (const l of o.links) row.append(link(l.label, l.url));
    links.append(row);
  } else links.append(el("span", "dash", DASH));
  grid.append(links);
  card.append(grid);
  return card;
}

// ---------------------------------------------------------------------------
//  Dojo: the path wall and the cutting stand
// ---------------------------------------------------------------------------

const NUMERALS = ["一", "二", "三", "四", "五", "六", "七", "八", "九", "十"];

/** One step of the path, with a timeline of every step to jump between them. */
function pathDialog(p: Progress, index: number, navigate?: Navigate): HTMLElement[] {
  const steps = p.operator.path;
  const n = steps.length;
  if (!n) return [emptyNote("No path written yet. Add steps under path in content/dojo/operator.ts.")];
  const i = Math.min(Math.max(index, 0), n - 1);
  const detail = el("div", "detail");
  const where = i === n - 1 ? "Where you stand now" : i === 0 ? "Where it began" : "Cleared";
  detail.append(
    el("div", "label", `Step ${i + 1} of ${n}`),
    el("h3", "detail-title", fmtText(steps[i])),
    el("div", "path-state", el("span", i === n - 1 ? "pill open" : "pill", where)),
  );
  const line = el("ol", "timeline");
  steps.forEach((s, k) => {
    const item = el("li", k < i ? "tl done" : k === i ? "tl current" : "tl ahead");
    const b = el("button", "tl-step");
    b.type = "button";
    if (k === i) b.setAttribute("aria-current", "true");
    b.append(el("span", "tl-num", NUMERALS[k] ?? String(k + 1)), el("span", "tl-name", fmtText(s)));
    if (navigate) b.addEventListener("click", () => navigate({ kind: "path", index: k }));
    item.append(b);
    line.append(item);
  });
  detail.append(line);
  if (n > 1 && navigate) {
    detail.append(
      el(
        "div",
        "nav",
        button("← Previous", "btn-ghost prev", () => navigate({ kind: "path", index: (i - 1 + n) % n })),
        button("Next →", "btn-ghost next", () => navigate({ kind: "path", index: (i + 1) % n })),
      ),
    );
  }
  return [detail];
}

/** One GSA category's banner in the arena: its breaks, its share of the total, broken or still standing. */
function categoryDialog(p: Progress, index: number, navigate?: Navigate): HTMLElement[] {
  const cats = p.gsa.categories;
  const n = cats.length;
  if (!n) return [emptyNote("No categories listed in content/arena/stats.ts.")];
  const i = Math.min(Math.max(index, 0), n - 1);
  const c = cats[i];
  const total = p.gsa.totalBreaks;
  const state = c.breaks === null ? "Unknown" : c.breaks > 0 ? "Broken" : "Still standing";
  const detail = el("div", "detail");
  detail.append(
    el("div", "label", `Banner ${i + 1} of ${n}`),
    el("h3", "detail-title", fmtText(c.name)),
    el("div", "path-state", el("span", c.breaks !== null && c.breaks > 0 ? "pill open" : "pill", state)),
  );
  const share = c.breaks !== null && total ? `${Math.round((c.breaks / total) * 100)}%` : DASH;
  detail.append(
    el(
      "div",
      "stat-grid",
      el("div", "stat", label("Breaks"), bigNumber(c.breaks, false)),
      el("div", "stat", label("Share of all breaks"), el("div", share === DASH ? "big dash" : "big", share)),
    ),
  );
  detail.append(
    el(
      "p",
      "hint",
      c.breaks === null
        ? "No count written yet. Set it in content/arena/stats.ts."
        : c.breaks > 0
          ? "Flies red, one tally on the banner for each break."
          : "Hangs dark at half-mast until the first break lands.",
    ),
  );
  if (n > 1 && navigate) {
    detail.append(
      el(
        "div",
        "nav",
        button("← Previous", "btn-ghost prev", () => navigate({ kind: "category", index: (i - 1 + n) % n })),
        button("Next →", "btn-ghost next", () => navigate({ kind: "category", index: (i + 1) % n })),
      ),
    );
  }
  return [detail];
}

/** The cutting stand: breaks by technique as bars, and the cuts made this visit. */
function cutDialog(p: Progress, cuts: number): HTMLElement[] {
  const g = p.gsa;
  const detail = el("div", "detail");
  detail.append(el("div", "label", "Tameshigiri"), el("h3", "detail-title", "Breaks by technique"));
  detail.append(
    el(
      "div",
      "stat-grid",
      el("div", "stat", label("Total breaks"), bigNumber(g.totalBreaks, false)),
      el("div", "stat", label("Cuts this visit"), el("div", "big cut-count", String(cuts))),
    ),
  );
  const known = g.categories.map((c) => c.breaks).filter((b): b is number => b !== null);
  const max = Math.max(1, ...known);
  if (g.categories.length) {
    const bars = el("ul", "bars");
    g.categories.forEach((c, k) => {
      const fill = el("span", "bar-fill");
      fill.style.setProperty("--w", c.breaks === null ? "0" : String(c.breaks / max));
      fill.style.setProperty("--i", String(k));
      bars.append(el("li", "bar", el("span", "bar-name", fmtText(c.name)), el("span", "bar-track", fill), el("span", c.breaks === null ? "bar-n dash" : "bar-n", fmtNum(c.breaks))));
    });
    detail.append(bars);
  } else detail.append(emptyNote("No categories listed in content/arena/stats.ts."));
  detail.append(el("p", "hint", "Press E again to make another cut."));
  return [detail];
}

function scoreboard(p: Progress, animate: boolean): HTMLElement[] {
  const g = p.gsa;
  const grid = el("div", "stat-grid");
  grid.append(
    el("div", "stat", label("Rank"), bigNumber(g.rank, animate)),
    el("div", "stat", label("Best rank"), bigNumber(g.bestRank, animate), g.bestRankNote ? el("div", "sub", g.bestRankNote) : null),
    el("div", "stat", label("Total breaks"), bigNumber(g.totalBreaks, animate)),
    el("div", "stat", label("Payouts"), bigNumber(g.payouts, animate)),
  );
  const section = el("div", "section", sectionTitle("類", "Categories", g.categories.length));
  if (g.categories.length) {
    const rows = el("ul", "rows");
    for (const c of g.categories) {
      rows.append(el("li", "row", el("span", "t", c.name), el("span", c.breaks === null ? "n dash" : "n", fmtNum(c.breaks))));
    }
    section.append(rows);
  } else section.append(emptyNote("No categories listed."));
  return [grid, section];
}

function markSelected(row: HTMLElement, i: number, selected: number | undefined): HTMLElement {
  if (selected === i) {
    row.classList.add("selected");
    row.setAttribute("aria-current", "true");
  }
  return row;
}

type Navigate = (action: InteractKind) => void;

/** An entry's title: a button that opens it in its dialog when navigation is available. */
function entryTitle(text: string, open?: () => void): HTMLElement {
  if (!open) return el("span", undefined, fmtText(text));
  return button(fmtText(text), "row-link", open);
}

/** A tool's picture, or the default picture when it has none or it fails to load. */
function toolPicture(image: string | undefined, alt: string, className: string): HTMLImageElement {
  const img = el("img", className);
  img.alt = alt;
  img.decoding = "async";
  const useDefault = (): void => {
    img.src = defaultToolImageUrl();
    img.classList.add("is-default");
  };
  if (image) {
    img.src = image;
    img.addEventListener("error", useDefault, { once: true });
  } else useDefault();
  return img;
}

function bladesList(p: Progress, selected?: number, navigate?: Navigate): HTMLElement {
  if (!p.wins.length) return emptyNote("No blades yet. Add a file to content/shrine and the first stand holds a katana.");
  const rows = el("ul", "rows");
  p.wins.forEach((w, i) => {
    const title = entryTitle(w.title, navigate && (() => navigate({ kind: "blades", index: i })));
    rows.append(markSelected(el("li", "row", el("span", "t", title), el("span", "date", fmtDate(w.date)), w.detail ? el("span", "d", w.detail) : null), i, selected));
  });
  return rows;
}

function scrollsList(p: Progress, selected?: number, navigate?: Navigate): HTMLElement {
  if (!p.writeups.length) return emptyNote("The shelves are dark. Add a write-up to content/archive and it lights one.");
  const rows = el("ul", "rows");
  p.writeups.forEach((w, i) => {
    const title = entryTitle(w.title, navigate && (() => navigate({ kind: "scrolls", index: i })));
    const row = el("li", "row", el("span", "t", title), el("span", "date", fmtDate(w.date)));
    const tags = tagList(w.tags);
    if (tags) row.append(tags);
    rows.append(markSelected(row, i, selected));
  });
  return rows;
}

function toolsList(p: Progress, selected?: number, navigate?: Navigate): HTMLElement {
  if (!p.tools.length) return emptyNote("Every bench is empty. Build something.");
  const rows = el("ul", "rows");
  p.tools.forEach((t, i) => {
    const name = navigate ? entryTitle(t.name, () => navigate({ kind: "forge", index: i })) : isValidHttpUrl(t.url) ? link(t.name, t.url) : entryTitle(t.name);
    const thumb = toolPicture(t.image, "", "thumb");
    thumb.loading = "lazy";
    rows.append(markSelected(el("li", "row has-thumb", thumb, el("span", "t", name), t.detail ? el("span", "d", t.detail) : null), i, selected));
  });
  return rows;
}

function chestsList(p: Progress, navigate?: Navigate): HTMLElement {
  if (!p.chests.length) return emptyNote(ITEM_META.chests.empty);
  const rows = el("ul", "rows");
  p.chests.forEach((c, i) => {
    const title = entryTitle(c.title, navigate && (() => navigate({ kind: "chests", index: i })));
    const row = el("li", "row", el("span", "t", title), el("span", "date", c.date ? fmtDate(c.date) : ""), c.by ? el("span", "d", `by ${c.by}`) : null);
    const tags = tagList(c.tags);
    if (tags) row.append(tags);
    rows.append(row);
  });
  return rows;
}

const ITEM_META: Record<ItemKind, { noun: string; all: string; empty: string }> = {
  blades: { noun: "Blade", all: "All wins", empty: "No blades yet. Add a file to content/shrine and the first stand holds a katana." },
  scrolls: { noun: "Scroll", all: "All write-ups", empty: "The shelves are dark. Add a write-up to content/archive and it lights one." },
  forge: { noun: "Tool", all: "All tools", empty: "Every bench is empty. Add a tool to content/forge." },
  chests: { noun: "Chest", all: "All chests", empty: "No chests yet. Paste a link or a write-up into a file in content/cave and one floats up here." },
};

function itemCount(kind: ItemKind, p: Progress): number {
  return entryTitles(kind, p).length;
}

// ---------------------------------------------------------------------------
//  Selection rail: one small icon per entry down the side of an item dialog
// ---------------------------------------------------------------------------

type Pixel = [number, number, string];
const PX = { bone: "#e8e6e3", steel: "#8a8f98", red: "#e10600", crimson: "#8b0000", wrap: "#4a4d53" };

/** 16×16 pixel katana, blade rising to the top right. */
const KATANA: Pixel[] = (() => {
  const px: Pixel[] = [];
  for (let y = 0; y <= 8; y++) {
    px.push([15 - y, y, PX.bone]); // edge
    if (16 - y <= 15) px.push([16 - y, y, PX.steel]); // back of the blade
  }
  for (const [x, y] of [
    [4, 7],
    [5, 8],
    [6, 9],
    [7, 9],
    [7, 10],
    [8, 11],
  ]) {
    px.push([x, y, PX.red]); // guard
  }
  for (let y = 10; y <= 13; y++) {
    px.push([15 - y, y, y % 2 ? PX.crimson : PX.wrap]); // wrapped hilt
    px.push([16 - y, y, y % 2 ? PX.wrap : PX.crimson]);
  }
  px.push([1, 14, PX.steel], [2, 14, PX.steel]); // pommel
  return px;
})();

/** 16×16 pixel hand scroll, partly unrolled, with a red seal. */
const SCROLL: Pixel[] = (() => {
  const px: Pixel[] = [];
  for (let y = 4; y <= 11; y++) for (let x = 4; x <= 11; x++) px.push([x, y, PX.bone]);
  for (const x of [2, 3, 12, 13]) {
    for (let y = 3; y <= 12; y++) px.push([x, y, PX.steel]);
    px.push([x, 2, PX.red], [x, 13, PX.red]);
  }
  for (const [x, y0, y1] of [
    [6, 5, 9],
    [8, 5, 8],
    [10, 5, 6],
  ]) {
    for (let y = y0; y <= y1; y++) px.push([x, y, PX.wrap]); // columns of writing
  }
  px.push([9, 9, PX.red], [10, 9, PX.red], [9, 10, PX.red], [10, 10, PX.red]); // seal
  return px;
})();

/** 16×16 pixel chest, lid ajar with light in the gap. */
const CHEST: Pixel[] = (() => {
  const px: Pixel[] = [];
  const wood = "#7a3322";
  const gold = "#d8a040";
  for (let x = 2; x <= 13; x++) {
    const band = x === 2 || x === 3 || x === 12 || x === 13;
    if (x > 2 && x < 13) px.push([x, 3, band ? gold : wood]);
    for (let y = 4; y <= 6; y++) px.push([x, y, band ? gold : wood]);
    px.push([x, 7, "#ffd9a0"]);
    for (let y = 8; y <= 12; y++) px.push([x, y, band || y === 8 || y === 12 ? gold : wood]);
  }
  px.push([7, 6, PX.red], [8, 6, PX.red], [7, 9, PX.red], [8, 9, PX.red]);
  px.push([1, 1, gold], [14, 2, gold], [8, 1, PX.red], [4, 15, gold], [11, 15, gold]); // sparks: it floats
  return px;
})();

function pixelIcon(pixels: Pixel[]): SVGSVGElement {
  const NS = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(NS, "svg");
  svg.setAttribute("viewBox", "0 0 16 16");
  svg.setAttribute("shape-rendering", "crispEdges");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("class", "pick-icon");
  for (const [x, y, fill] of pixels) {
    const r = document.createElementNS(NS, "rect");
    r.setAttribute("x", String(x));
    r.setAttribute("y", String(y));
    r.setAttribute("width", "1");
    r.setAttribute("height", "1");
    r.setAttribute("fill", fill);
    svg.append(r);
  }
  return svg;
}

function entryTitles(kind: ItemKind, p: Progress): string[] {
  if (kind === "forge") return p.tools.map((t) => t.name);
  return (kind === "blades" ? p.wins : kind === "scrolls" ? p.writeups : p.chests).map((e) => e.title);
}

/** An entry's logo: a pixel katana, scroll or chest, or the tool's own picture. */
function entryLogo(kind: ItemKind, p: Progress, i: number): Element {
  if (kind !== "forge") return pixelIcon(kind === "blades" ? KATANA : kind === "scrolls" ? SCROLL : CHEST);
  const thumb = toolPicture(p.tools[i].image, "", "thumb");
  thumb.loading = "lazy";
  return thumb;
}

/**
 * Icons for every entry, shown in the strip outside the dialog while one
 * entry is open. Click one to open it instead.
 */
function railPicks(kind: ItemKind, p: Progress, selected: number, navigate?: Navigate): HTMLButtonElement[] {
  return entryTitles(kind, p).map((title, i) => {
    const b = el("button", kind === "forge" ? "pick pick-thumb" : "pick");
    b.type = "button";
    b.title = fmtText(title);
    b.setAttribute("aria-label", fmtText(title));
    if (i === selected) b.setAttribute("aria-current", "true");
    b.style.setProperty("--i", String(Math.min(i, 14)));
    b.append(entryLogo(kind, p, i), el("span", "pick-n", String(i + 1)));
    if (navigate) b.addEventListener("click", () => navigate({ kind, index: i }));
    return b;
  });
}

/**
 * What the central stands open (shrine altar, archive terminal, forge
 * furnace and anvil): every entry as a tile with its logo and title only.
 * Clicking a tile opens that entry.
 */
function catalogue(kind: ItemKind, p: Progress, navigate?: Navigate): HTMLElement[] {
  const titles = entryTitles(kind, p);
  if (!titles.length) return [emptyNote(ITEM_META[kind].empty)];
  const grid = el("div", `catalogue catalogue-${kind}`);
  titles.forEach((title, i) => {
    const t = el("button", "tile");
    t.type = "button";
    t.style.setProperty("--i", String(Math.min(i, 14)));
    t.append(entryLogo(kind, p, i), el("span", "tile-title", fmtText(title)));
    if (navigate) t.addEventListener("click", () => navigate({ kind, index: i }));
    grid.append(t);
  });
  return [el("p", "hint catalogue-hint", `Choose a ${ITEM_META[kind].noun.toLowerCase()} to open it.`), grid];
}

/** A win's rank as shown: numbers get a #, anything else as written, unknown as a dash. */
function rankText(rank: Win["rank"]): string {
  if (rank === null || rank === undefined || String(rank).trim() === "") return DASH;
  const r = String(rank).trim();
  return /^\d+$/.test(r) ? `#${r}` : r;
}

/**
 * One entry with previous / next. A blade shows its rank, a scroll the whole
 * write-up, a tool its picture. The icons for the other entries sit outside
 * the dialog (see railPicks).
 */
function itemDialog(kind: ItemKind, index: number, p: Progress, navigate?: Navigate): HTMLElement[] {
  const meta = ITEM_META[kind];
  const count = itemCount(kind, p);
  if (!count) return [emptyNote(meta.empty)];
  const detail = el("div", "detail");
  let title = "";
  let text = "";
  let date = "";
  let url = "";
  let tags: string[] = [];
  let body: HTMLElement | null = null;
  let rank: HTMLElement | null = null;
  let by = "";
  if (kind === "blades") {
    const w = p.wins[index];
    title = w.title;
    text = w.detail;
    date = w.date;
    const r = rankText(w.rank);
    rank = el("div", "rank-block", el("span", "label", "Rank"), el("span", r === DASH ? "rank-value dash" : "rank-value", r));
  } else if (kind === "scrolls") {
    const w = p.writeups[index];
    title = w.title;
    date = w.date;
    tags = w.tags;
    body = w.body.trim()
      ? renderMarkdown(w.body, writeupImage)
      : emptyNote("Nothing written yet. Write the scroll below the --- block in its file in content/archive.");
  } else if (kind === "chests") {
    const c = p.chests[index];
    title = c.title;
    date = c.date;
    url = c.url;
    tags = c.tags;
    by = c.by;
    body = c.body.trim() ? renderMarkdown(c.body, writeupImage) : c.url ? null : emptyNote("This chest is empty. Paste a link or a write-up into its file in content/cave.");
  } else {
    const t = p.tools[index];
    title = t.name;
    text = t.detail;
    url = t.url;
    detail.append(toolPicture(t.image, t.name, "tool-image"));
  }
  detail.append(el("div", "label", `${meta.noun} ${index + 1} of ${count}`));
  detail.append(el("h3", "detail-title", fmtText(title)));
  if (by) detail.append(el("p", "detail-text", `by ${by}`));
  if (rank) detail.append(rank);
  if (text) detail.append(el("p", "detail-text", text));
  const metaRow = el("div", "detail-meta");
  if (date) metaRow.append(el("span", "date", fmtDate(date)));
  const tagEl = tagList(tags);
  if (tagEl) metaRow.append(tagEl);
  if (metaRow.childElementCount) detail.append(metaRow);

  const nav = el("div", "nav");
  if (count > 1 && navigate) {
    nav.append(
      button("← Previous", "btn-ghost prev", () => navigate({ kind, index: (index - 1 + count) % count })),
      button("Next →", "btn-ghost next", () => navigate({ kind, index: (index + 1) % count })),
    );
  }
  const lb = kind === "forge" ? linkButton("Open tool", url) : kind === "chests" && isValidHttpUrl(url) ? linkButton(`Open ${new URL(url).hostname.replace(/^www\./, "")}`, url) : null;
  if (lb) nav.append(lb);
  if (nav.childElementCount) detail.append(nav);
  if (body) detail.append(body);
  return [detail];
}

// ---------------------------------------------------------------------------
//  Direction board: a map of the district and the way to every section
// ---------------------------------------------------------------------------

const COMPASS = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];

/** Eight-point compass bearing from one ground point to another (north is -z). */
function bearing(from: Pt, to: Pt): string {
  const a = Math.atan2(to.x - from.x, -(to.z - from.z));
  return COMPASS[(Math.round(a / (Math.PI / 4)) + 8) % 8];
}

/** What waits in a section, from the content folder. */
function sectionNote(zone: ZoneId, p: Progress): string {
  switch (zone) {
    case "dojo":
      return "Operator card, the path, the cutting stand";
    case "arena":
      return `Rank ${p.gsa.rank === null ? DASH : `#${p.gsa.rank}`} · ${p.gsa.totalBreaks === null ? DASH : p.gsa.totalBreaks} breaks`;
    case "shrine":
      return plural(p.wins.length, "blade");
    case "archive":
      return plural(p.writeups.length, "scroll");
    case "forge":
      return plural(p.tools.length, "tool");
    case "cave":
      return plural(p.chests.length, "floating chest");
    default:
      return "Koi pond, the informant, the cat";
  }
}

function directionsDialog(p: Progress, opts: PanelOptions): HTMLElement[] {
  const here = opts.here?.() ?? null;
  const from: Pt = here ?? SIGNPOST;
  const m = districtMap({ names: true, travel: opts.onTravel });
  if (here) {
    m.setHere(here.x, here.z, here.yaw);
    m.setCurrent(zoneAt(here.x, here.z)?.id ?? null);
  }
  const map = el("div", "dir-map-wrap", m.svg);
  const rows = el("ul", "rows dir-rows");
  for (const zone of SIGNPOST_ZONES) {
    const z = ZONE_BY_ID[zone];
    const len = opts.routeLength ? opts.routeLength(zone) : null;
    const way = `${bearing(from, ZONE_ENTRY[zone])} · ${len === null ? DASH : `${Math.max(1, Math.round(len))} m`}`;
    const row = el("li", "row dir-row", el("span", "kanji dir-kanji", z.kanji), el("span", "t", z.name), el("span", "dir-way", way), el("span", "d", sectionNote(zone, p)));
    if (opts.onTravel && len !== null) row.append(button("Walk there", "btn-ghost dir-go", () => opts.onTravel?.(zone)));
    rows.append(row);
  }
  return [map, rows, el("p", "hint", "Click a section on the map, or Walk there, and you will walk to it. Move to stop.")];
}

function informantLines(p: Progress): string[] {
  const lines: string[] = [];
  const days = daysSince(p.lastActive);
  if (days === null) lines.push("Nobody has seen you around. When was your last op?");
  else if (days === 0) lines.push("You were out there today. Good. Keep the blade wet.");
  else lines.push(`Last op was ${plural(days, "day")} ago.${days > 14 ? " The lanterns noticed." : ""}`);

  if (p.gsa.bestRank !== null) lines.push(`Best rank so far: ${p.gsa.bestRank}${p.gsa.bestRankNote ? ` · ${p.gsa.bestRankNote}` : ""}.`);
  else lines.push("No rank on the board yet. The arena is waiting.");

  lines.push(`${plural(p.wins.length, "blade")} in the shrine. ${plural(p.writeups.length, "scroll")} in the archive.`);

  if (p.chests.length) lines.push(`${plural(p.chests.length, "chest")} floating in the cave, south-east. Latest: ${p.chests[p.chests.length - 1].title}.`);
  else lines.push("There is a cave under the south-east corner. Nothing in it yet.");

  lines.push(`${plural(p.tools.length, "tool")} on the forge benches.`);

  const zero = p.gsa.categories.find((c) => c.breaks === 0);
  if (zero) lines.push(`${zero.name}: zero breaks. That wall is still standing.`);
  return lines;
}

function indexView(p: Progress, animate: boolean, navigate?: Navigate): HTMLElement[] {
  const out: HTMLElement[] = [];
  out.push(el("div", "section", sectionTitle("道", "Operator"), operatorCard(p)));
  const sb = el("div", "section", sectionTitle("門", "Arena scoreboard"));
  sb.append(...scoreboard(p, animate));
  out.push(sb);
  out.push(el("div", "section", sectionTitle("刃", "Blades", p.wins.length), bladesList(p, undefined, navigate)));
  out.push(el("div", "section", sectionTitle("巻", "Scrolls", p.writeups.length), scrollsList(p, undefined, navigate)));
  out.push(el("div", "section", sectionTitle("鍛", "Forge", p.tools.length), toolsList(p, undefined, navigate)));
  out.push(el("div", "section", sectionTitle("窟", "Hidden cave", p.chests.length), chestsList(p, navigate)));
  const days = daysSince(p.lastActive);
  out.push(el("div", "section", label("Last active"), el("div", "value", `${fmtDate(p.lastActive)}${days !== null ? ` · ${plural(days, "day")} ago` : ""}`)));
  return out;
}

// ---------------------------------------------------------------------------
//  Panel shell
// ---------------------------------------------------------------------------

export function createPanels(progress: Progress, opts: PanelOptions): Panels {
  const panel = document.getElementById("panel") as HTMLElement;
  const kanjiEl = document.getElementById("panel-kanji") as HTMLElement;
  const titleEl = document.getElementById("panel-title") as HTMLElement;
  const body = document.getElementById("panel-body") as HTMLElement;
  const closeBtn = document.getElementById("panel-close") as HTMLButtonElement;
  const animate = !opts.reducedMotion;
  let open = false;
  let hideTimer = 0;
  let informantIndex = 0;
  let cuts = 0;

  // Strip of entry icons that sits outside the dialog (right of it on wide
  // screens, above the card on phones) while a blade, scroll or tool is open.
  const rail = el("nav", "panel-rail");
  rail.id = "panel-rail";
  rail.hidden = true;
  panel.append(rail);

  const show = (kanji: string, title: string, content: HTMLElement[], extra: { index?: boolean; rail?: { label: string; picks: HTMLElement[] } } = {}): void => {
    window.clearTimeout(hideTimer);
    kanjiEl.textContent = kanji;
    titleEl.textContent = title;
    body.replaceChildren(...content);
    body.scrollTop = 0;
    // A write-up being read gets a wider, taller dialog. Dialogs that show the
    // selected entry up top start at the top rather than jumping to its row.
    const reading = !!body.querySelector(".md");
    const hasDetail = !!body.querySelector(".detail");
    // Moving between entries of the same kind keeps the strip (only the
    // highlight moves), so it does not replay its slide-in on every step.
    const railKey = extra.rail ? `${extra.rail.label}:${extra.rail.picks.length}` : "";
    if (extra.rail && open && railKey === rail.dataset.key) {
      const cur = extra.rail.picks.findIndex((p) => p.getAttribute("aria-current") === "true");
      Array.from(rail.children).forEach((c, k) => (k === cur ? c.setAttribute("aria-current", "true") : c.removeAttribute("aria-current")));
    } else rail.replaceChildren(...(extra.rail?.picks ?? []));
    rail.dataset.key = railKey;
    rail.hidden = !extra.rail;
    // Stagger the contents rising in (CSS reads --i).
    let step = 0;
    for (const e of body.querySelectorAll<HTMLElement>(":scope > :not(.detail), :scope > .detail > *")) e.style.setProperty("--i", String(Math.min(++step, 10)));
    if (extra.rail) rail.setAttribute("aria-label", extra.rail.label);
    panel.classList.toggle("index", !!extra.index);
    panel.classList.toggle("reading", reading);
    panel.classList.toggle("has-rail", !!extra.rail);
    panel.classList.remove("closing");
    const wasHidden = panel.hidden;
    panel.hidden = false;
    // Commit the closed state first so the open transition always runs.
    if (wasHidden) void panel.offsetWidth;
    open = true;
    requestAnimationFrame(() => {
      panel.classList.add("show");
      panel.focus({ preventScroll: true });
      const selected = body.querySelector<HTMLElement>(".row.selected");
      if (selected && !hasDetail) selected.scrollIntoView({ block: "nearest", behavior: animate ? "smooth" : "auto" });
      // Keep the selected icon in view inside the strip (it scrolls on its own).
      const pick = rail.querySelector<HTMLElement>(".pick[aria-current='true']");
      if (pick) {
        rail.scrollTop = pick.offsetTop - (rail.clientHeight - pick.offsetHeight) / 2;
        rail.scrollLeft = pick.offsetLeft - (rail.clientWidth - pick.offsetWidth) / 2;
      }
    });
  };

  const close = (): void => {
    if (!open) return;
    open = false;
    panel.classList.add("closing");
    panel.classList.remove("show");
    const finish = (): void => {
      if (open) return;
      panel.hidden = true;
      panel.classList.remove("closing");
    };
    if (animate) hideTimer = window.setTimeout(finish, 240);
    else finish();
    if (panel.contains(document.activeElement)) (document.activeElement as HTMLElement).blur();
    opts.onClose?.();
  };

  closeBtn.addEventListener("click", close);
  window.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && open) {
      e.preventDefault();
      close();
    }
  });

  const openInformant = (): void => {
    const lines = informantLines(progress);
    const line = lines[informantIndex % lines.length];
    informantIndex++;
    show("報", "Informant", [
      el("p", "dialogue", el("span", "who", "Informant"), line),
      el("p", "hint", "Everything the informant knows comes from the content folder."),
      el("div", "nav", button("Ask again", "btn-ghost", openInformant)),
    ]);
  };

  return {
    open(action) {
      switch (action.kind) {
        case "operator":
          show("道場", "Operator card", [operatorCard(progress)]);
          break;
        case "scoreboard":
          show("門", "Arena scoreboard", scoreboard(progress, animate));
          break;
        case "blades":
        case "scrolls":
        case "forge":
        case "chests": {
          const head = { blades: ["刃", "Shrine of Blades"], scrolls: ["巻", "Scroll Archive"], forge: ["鍛", "Forge"], chests: ["窟", "Hidden Cave"] }[action.kind];
          const count = itemCount(action.kind, progress);
          // Central stands (altar, terminal, furnace, anvil) and empty slots open
          // without an index: every entry as a tile, logo and title only.
          if (action.index === undefined || action.index < 0 || action.index >= count) {
            show(head[0], head[1], catalogue(action.kind, progress, opts.onNavigate));
            return { kind: action.kind };
          }
          show(head[0], head[1], itemDialog(action.kind, action.index, progress, opts.onNavigate), {
            rail: { label: ITEM_META[action.kind].all, picks: railPicks(action.kind, progress, action.index, opts.onNavigate) },
          });
          return action;
        }
        case "informant":
          openInformant();
          break;
        case "path":
          show("道", "The path", pathDialog(progress, action.index, opts.onNavigate));
          break;
        case "cut":
          cuts++;
          show("試斬", "Cutting stand", cutDialog(progress, cuts));
          break;
        case "category":
          show("旗", "Arena banners", categoryDialog(progress, action.index, opts.onNavigate));
          break;
        case "directions":
          show("道標", "Direction board", directionsDialog(progress, opts));
          break;
      }
      return action;
    },
    openIndex() {
      show("索引", "Index", indexView(progress, animate, opts.onNavigate), { index: true });
    },
    close,
    isOpen: () => open,
  };
}
