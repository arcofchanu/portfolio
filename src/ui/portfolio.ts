/**
 * The portfolio page: the same content/ data as the world, on one page you
 * can poke at. Each section is a zone of the district and has a
 * way into it (the cave of chests stays in the world):
 *
 *   hero      name whose letters scramble under the pointer, portrait on a hanging scroll that turns to it
 *   console   type `help`; answers from the same data, and takes you places
 *   arena     where the best and current rank sit, and one block per break
 *   shrine    blades that draw to show the rank engraved on the steel
 *   archive   write-ups filtered by tag, read in full in the reader
 *   forge     tools with their pictures
 *   dojo      the path so far
 *   map       click a zone to walk there in the world
 *
 * A red thread (the cut of the welcome screen) runs down the sections and is
 * drawn as you read; the dock at the bottom jumps between them.
 */

import { writeupImage } from "../content";
import { DASH, daysSince, fmtDate, fmtNum, plural } from "../format";
import { setPortrait } from "../portrait";
import { defaultToolImageUrl } from "../toolImage";
import type { Progress, Win, Writeup } from "../types";
import { ZONE_BY_ID, type ZoneId } from "../world/map";
import { createConsole } from "./console";
import { districtMap } from "./districtMap";
import { renderMarkdown } from "./markdown";
import { createPfBackground } from "./pfBackground";

export interface Portfolio {
  el: HTMLElement;
  show(): void;
  hide(): void;
  isOpen(): boolean;
  /** A write-up is open over the page. */
  isReading(): boolean;
}

export interface PortfolioOptions {
  reducedMotion: boolean;
  /** Go to the world, and on to a zone if one is given. */
  onWorld(zone: ZoneId | null): void;
}

type Child = Node | string | null | undefined;

function h<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, ...children: Child[]): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  for (const c of children) if (c !== null && c !== undefined) e.append(c);
  return e;
}

function button(cls: string, label: string, onClick: () => void): HTMLButtonElement {
  const b = h("button", cls, label);
  b.type = "button";
  b.addEventListener("click", onClick);
  return b;
}

function link(url: string, label: string, cls: string): HTMLAnchorElement {
  const a = h("a", cls, label);
  a.href = url;
  a.target = "_blank";
  a.rel = "noopener";
  return a;
}

type PageZone = "arena" | "shrine" | "archive" | "forge" | "dojo";

/** What each section holds, as a line icon (24 × 24) and one word for the dock. */
const ICONS: Record<PageZone, string> = {
  arena: "M4 20V13H8V20M10 20V4H14V20M16 20V9H20V20M2 20H22",
  shrine: "M7 4H17V10A5 5 0 0 1 7 10ZM7 6H3V7A4 4 0 0 0 7 11M17 6H21V7A4 4 0 0 1 17 11M12 15V20M8 20H16",
  archive: "M6 3H14L19 8V21H6ZM14 3V8H19M9 12H16M9 16H16",
  forge: "M14.5 6.5A4.5 4.5 0 0 1 20.2 4.6L17.4 7.4L18 10L20.6 10.4L21 8A4.5 4.5 0 0 1 14.6 12.4L7 20A2.1 2.1 0 0 1 4 17L11.6 9.4A4.5 4.5 0 0 1 14.5 6.5",
  dojo: "M6 21A2 2 0 1 0 6 17A2 2 0 1 0 6 21M18 7A2 2 0 1 0 18 3A2 2 0 1 0 18 7M8 19H15A3.5 3.5 0 0 0 15 12H9A3.5 3.5 0 0 1 9 5H16",
};
const RAIL_NAME: Record<PageZone, string> = { arena: "Stats", shrine: "Wins", archive: "Write-ups", forge: "Tools", dojo: "Path" };

function icon(name: keyof typeof ICONS, cls: string): SVGSVGElement {
  const NS = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(NS, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("class", cls);
  svg.setAttribute("aria-hidden", "true");
  const path = document.createElementNS(NS, "path");
  path.setAttribute("d", ICONS[name]);
  svg.append(path);
  return svg;
}

/** Count from zero to the number in data-count (set in the markup, so the real value shows without motion). */
function countUp(el: HTMLElement): void {
  const target = Number(el.dataset.count);
  const prefix = el.dataset.prefix ?? "";
  const start = performance.now();
  const step = (now: number): void => {
    const t = Math.min(1, Math.max(0, (now - start) / 900));
    el.textContent = `${prefix}${Math.round(target * (1 - Math.pow(1 - t, 4)))}`;
    if (t < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

function numberEl(cls: string, value: number | null, prefix = ""): HTMLElement {
  const e = h("span", cls, value === null ? DASH : `${prefix}${value}`);
  if (value !== null) {
    e.dataset.count = String(value);
    e.dataset.prefix = prefix;
  }
  return e;
}

const rankText = (r: Win["rank"]): string => (r === null || r === undefined || r === "" ? "" : typeof r === "number" ? `#${r}` : r);

/** Whole minutes to read a write-up, at 220 words a minute. */
const readingTime = (w: Writeup): string => {
  const words = w.body.split(/\s+/).filter(Boolean).length;
  return words ? `${Math.max(1, Math.round(words / 220))} min read` : "Not written yet";
};

/** The first real paragraph of a write-up, as plain text. */
function preview(body: string): string {
  const text = body
    .split(/\n{2,}/)
    .map((b) => b.trim())
    .find((b) => b && !/^(#|>|```|~~~|[-*+]\s|\d+[.)]\s|!\[|---)/.test(b));
  const plain = (text ?? "").replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/[*_`]/g, "").replace(/\s+/g, " ");
  return plain.length > 170 ? `${plain.slice(0, 170).replace(/\s+\S*$/, "")}…` : plain;
}

const SCRAMBLE = "浪人刀闘赤道刃巻鍛封門技鎖索報勝試斬破壁";

/** Letters turn to kanji under the pointer and resolve back. */
function scrambleName(text: string, reducedMotion: boolean): HTMLElement {
  const name = h("h1", "pf-name");
  name.setAttribute("aria-label", text);
  Array.from(text).forEach((ch, i) => {
    const s = h("span", ch.trim() ? "pf-letter" : "pf-space", ch.trim() ? ch : "\u00a0");
    s.setAttribute("aria-hidden", "true");
    s.style.setProperty("--w", String(i));
    if (ch.trim() && !reducedMotion) {
      let timer = 0;
      s.addEventListener("pointerenter", () => {
        window.clearInterval(timer);
        let n = 5;
        s.style.width = `${s.getBoundingClientRect().width}px`;
        s.classList.add("hot");
        timer = window.setInterval(() => {
          s.textContent = SCRAMBLE[Math.floor(Math.random() * SCRAMBLE.length)];
          if (--n > 0) return;
          window.clearInterval(timer);
          s.textContent = ch;
          s.style.width = "";
          s.classList.remove("hot");
        }, 65);
      });
    }
    name.append(s);
  });
  return name;
}

export function createPortfolio(data: Progress, opts: PortfolioOptions): Portfolio {
  const root = h("div", "portfolio");
  root.id = "portfolio";
  root.setAttribute("aria-hidden", "true");

  const bg = h("div", "pf-bg");
  root.append(bg);
  const pfBg = createPfBackground(bg);

  const scroll = h("div", "pf-scroll");
  const container = h("div", "pf-container");
  scroll.append(container);
  const threadFill = h("div", "pf-thread-fill");
  const thread = h("div", "pf-thread", threadFill);
  thread.setAttribute("aria-hidden", "true");
  const threaded = h("div", "pf-threaded", thread);

  const sections = new Map<PageZone, HTMLElement>();
  const goTo = (zone: PageZone): void => {
    sections.get(zone)?.scrollIntoView({ behavior: opts.reducedMotion ? "auto" : "smooth", block: "start" });
  };

  /** A section's label: the zone's kanji, a title and the way to the same place in the world. */
  const sectionHead = (zone: ZoneId, title: string, visit: boolean): HTMLElement => {
    const kanji = h("span", "pf-kanji", ZONE_BY_ID[zone].kanji);
    kanji.setAttribute("aria-hidden", "true");
    const head = h("header", "pf-section-head", kanji, h("h2", "pf-section-title", title));
    if (visit) {
      const b = button("pf-visit", "Walk there", () => opts.onWorld(zone));
      b.setAttribute("aria-label", `Walk there: ${ZONE_BY_ID[zone].name}`);
      head.append(b);
    }
    return head;
  };

  const section = (zone: PageZone, title: string, ...body: Child[]): HTMLElement => {
    const s = h("section", "pf-section pf-reveal", sectionHead(zone, title, true), h("div", "pf-section-body", ...body));
    s.tabIndex = -1;
    sections.set(zone, s);
    threaded.append(s);
    return s;
  };

  /* ----- reader ------------------------------------------------------------ */

  const reader = h("dialog", "pf-reader");
  reader.setAttribute("aria-labelledby", "pf-reader-title");
  let reading = 0;
  const openWriteup = (i: number): void => {
    const n = data.writeups.length;
    reading = (i + n) % n;
    const w = data.writeups[reading];
    const title = h("h2", "pf-reader-title", w.title);
    title.id = "pf-reader-title";
    const fill = h("div", "pf-progress-fill");
    const body = h(
      "div",
      "pf-reader-body",
      title,
      h("p", "pf-meta", [w.date ? fmtDate(w.date) : "", readingTime(w), ...w.tags].filter(Boolean).join(" · ")),
      w.body.trim() ? renderMarkdown(w.body, writeupImage) : h("p", "pf-meta", "This one is not written yet."),
    );
    body.tabIndex = 0;
    body.addEventListener("scroll", () => {
      const max = body.scrollHeight - body.clientHeight;
      fill.style.transform = `scaleX(${max > 0 ? body.scrollTop / max : 1})`;
    });
    const bar = h("div", "pf-reader-bar", h("span", "pf-meta", `${reading + 1} of ${n}`));
    if (n > 1) bar.append(button("pf-text-btn", "← Previous", () => openWriteup(reading - 1)), button("pf-text-btn", "Next →", () => openWriteup(reading + 1)));
    bar.append(button("pf-text-btn pf-reader-close", "Close", () => reader.close()));
    reader.replaceChildren(h("div", "pf-reader-progress", fill), bar, body);
    if (!reader.open) reader.showModal();
    body.focus({ preventScroll: true });
  };
  reader.addEventListener("keydown", (e) => {
    e.stopPropagation(); // the page and the world stay out of it
    if (e.key === "ArrowLeft") openWriteup(reading - 1);
    else if (e.key === "ArrowRight") openWriteup(reading + 1);
  });
  reader.addEventListener("click", (e) => {
    if (e.target === reader) reader.close(); // the backdrop
  });

  /* ----- hero -------------------------------------------------------------- */

  const o = data.operator;
  const days = daysSince(data.lastActive);
  const holo = h("div", "pf-holo");
  holo.setAttribute("aria-hidden", "true");
  const portrait = h("img", "pf-holo-img");
  const ghost = h("img", "pf-holo-img pf-holo-ghost");
  setPortrait(portrait, o.image);
  setPortrait(ghost, o.image);
  // A hanging scroll: cord, rods, and the picture mounted on cloth with a seal under it.
  holo.append(
    h("div", "pf-kake-cord"),
    h("div", "pf-kake-rod"),
    h(
      "div",
      "pf-kake",
      h("div", "pf-kake-cloth", h("div", "pf-holo-frame", portrait, ghost, h("div", "pf-holo-sweep")), h("span", "pf-kake-seal", "浪人")),
      h("div", "pf-kake-foot", h("div", "pf-kake-rod")),
    ),
  );

  const meta = [o.since ? `Red teaming since ${o.since}` : "", days === null ? "" : days === 0 ? "Last op today" : `Last op ${plural(days, "day")} ago`].filter(Boolean);
  const actions = h("div", "pf-hero-actions", button("pf-btn primary", "Walk the world", () => opts.onWorld(null)));
  if (data.writeups.length) actions.append(button("pf-btn", "Read the write-ups", () => goTo("archive")));
  const links = h("div", "pf-hero-links", actions);
  for (const l of o.links) if (l.url) links.append(link(l.url, l.label, "pf-link"));
  const hero = h(
    "section",
    "pf-hero",
    h(
      "div",
      "pf-hero-text",
      scrambleName(o.handle.trim() || DASH, opts.reducedMotion),
      h("p", "pf-role", [o.title, o.focus].map((s) => s.trim()).filter(Boolean).join(". ")),
      meta.length ? h("p", "pf-meta", meta.join(" · ")) : null,
      links,
    ),
    holo,
  );
  if (!opts.reducedMotion)
    hero.addEventListener("pointermove", (e) => {
      if (e.pointerType !== "mouse") return;
      const r = hero.getBoundingClientRect();
      const x = (e.clientX - r.left) / r.width - 0.5;
      const y = (e.clientY - r.top) / r.height - 0.5;
      holo.style.transform = `perspective(700px) rotateY(${(x * 22).toFixed(1)}deg) rotateX(${(-y * 16).toFixed(1)}deg)`;
    });
  container.append(hero);

  const term = createConsole(data, { goTo, openWriteup, onWorld: opts.onWorld });
  container.append(term.el, threaded);

  /* ----- arena ------------------------------------------------------------- */

  const g = data.gsa;
  const ladder = h("div", "pf-ladder");
  const marks: [string, number | null, string][] = [
    ["Best", g.bestRank, "best"],
    ["Now", g.rank, "now"],
  ];
  const known = marks.filter((m): m is [string, number, string] => m[1] !== null);
  if (known.length) {
    // #1 at the right end; a little room past the lowest mark on the left.
    const low = Math.max(10, Math.ceil((Math.max(...known.map((m) => m[1])) * 1.15) / 10) * 10);
    const at = (r: number): string => `${(100 * (1 - (r - 1) / (low - 1))).toFixed(2)}%`;
    ladder.append(h("span", "pf-ladder-end low", `#${low}`), h("span", "pf-ladder-end top", "#1"));
    if (g.rank !== null && g.bestRank !== null) {
      const gap = h("div", "pf-ladder-gap");
      gap.style.setProperty("--from", at(Math.max(g.rank, g.bestRank)));
      gap.style.setProperty("--to", at(Math.min(g.rank, g.bestRank)));
      ladder.append(gap);
    }
    for (const [label, value, cls] of known) {
      // Near #1 there is no room to the right of the mark.
      const flip = (value - 1) / (low - 1) < 0.2 ? " flip" : "";
      const m = h("div", `pf-mark ${cls}${flip}`, numberEl("pf-mark-num", value, "#"), h("span", "pf-mark-label", label));
      m.style.setProperty("--at", at(value));
      ladder.append(m);
    }
  }
  const off = g.rank !== null && g.bestRank !== null ? g.rank - g.bestRank : null;
  const story = [
    g.bestRank !== null && g.bestRankNote ? `Best rank came in the ${g.bestRankNote.replace(/\s*·\s*/g, ", ")}.` : "",
    off === null ? "" : off > 0 ? `${plural(off, "place")} to win back.` : "Holding the best rank right now.",
  ]
    .filter(Boolean)
    .join(" ");

  const unit = Math.max(1, Math.ceil(Math.max(0, ...g.categories.map((c) => c.breaks ?? 0)) / 30));
  const tally = h("div", "pf-tally");
  for (const c of g.categories) {
    const blocks = h("div", "pf-blocks");
    blocks.setAttribute("aria-hidden", "true");
    const n = Math.ceil((c.breaks ?? 0) / unit);
    for (let i = 0; i < n; i++) {
      const b = h("i");
      b.style.setProperty("--n", String(i));
      blocks.append(b);
    }
    if (!n) blocks.append(h("span", "pf-wall", c.breaks === 0 ? "Not broken yet" : "Not counted"));
    tally.append(h("div", "pf-tally-row", h("span", "pf-tally-name", c.name), blocks, h("span", "pf-tally-num", fmtNum(c.breaks))));
  }
  section(
    "arena",
    "Gray Swan Arena",
    known.length ? ladder : null,
    story ? h("p", "pf-lede", story) : null,
    h(
      "dl",
      "pf-facts",
      h("div", undefined, h("dt", undefined, "Total breaks"), h("dd", undefined, numberEl("pf-fact-num", g.totalBreaks))),
      h("div", undefined, h("dt", undefined, "Payouts"), h("dd", undefined, numberEl("pf-fact-num", g.payouts))),
    ),
    g.categories.length ? h("h3", "pf-sub", "Breaks by technique") : null,
    g.categories.length ? tally : null,
    unit > 1 ? h("p", "pf-meta", `One block is ${unit} breaks.`) : null,
  );

  /* ----- shrine ------------------------------------------------------------ */

  if (data.wins.length) {
    const rack = h("ul", "pf-rack");
    data.wins.forEach((w, i) => {
      const rank = rankText(w.rank);
      const katana = h("span", "pf-katana", h("span", "pf-tsuka"), h("span", "pf-tsuba"), h("span", "pf-steel", rank), h("span", "pf-saya"));
      katana.setAttribute("aria-hidden", "true");
      const detail = h("div", "pf-blade-detail", h("div", undefined, h("p", undefined, [w.detail, rank ? `Rank ${rank}` : ""].filter(Boolean).join(". ") || DASH)));
      detail.id = `pf-blade-${i}`;
      const b = button("pf-blade", "", () => {
        const drawn = !li.classList.contains("drawn");
        for (const other of rack.children) {
          other.classList.remove("drawn");
          other.querySelector("button")?.setAttribute("aria-expanded", "false");
        }
        li.classList.toggle("drawn", drawn);
        b.setAttribute("aria-expanded", String(drawn));
      });
      b.append(katana, h("span", "pf-blade-title", w.title), h("span", "pf-date", fmtDate(w.date)));
      b.setAttribute("aria-controls", detail.id);
      const li = h("li", i === 0 ? "drawn" : undefined, b, detail);
      b.setAttribute("aria-expanded", String(i === 0));
      rack.append(li);
    });
    section("shrine", "Wins", rack);
  }

  /* ----- archive ----------------------------------------------------------- */

  if (data.writeups.length) {
    const list = h("ul", "pf-scrolls");
    const rows = data.writeups.map((w, i) => {
      const b = button("pf-scroll-row", "", () => openWriteup(i));
      const text = preview(w.body);
      b.append(
        h("span", "pf-scroll-title", w.title),
        h("span", "pf-date", w.date ? fmtDate(w.date) : DASH),
        h("span", "pf-scroll-preview", text),
        h("span", "pf-meta", [readingTime(w), ...w.tags].join(" · ")),
      );
      const li = h("li", undefined, b);
      list.append(li);
      return { li, w };
    });
    const tags = [...new Set(data.writeups.flatMap((w) => w.tags))];
    const filters = h("div", "pf-filters");
    filters.setAttribute("role", "group");
    filters.setAttribute("aria-label", "Filter write-ups by tag");
    const setTag = (tag: string | null, from: HTMLElement): void => {
      for (const f of filters.children) f.setAttribute("aria-pressed", String(f === from));
      for (const r of rows) r.li.hidden = tag !== null && !r.w.tags.includes(tag);
    };
    if (tags.length > 1) {
      for (const tag of [null, ...tags]) {
        const n = tag === null ? rows.length : rows.filter((r) => r.w.tags.includes(tag)).length;
        const f = button("pf-filter", `${tag ?? "All"} ${n}`, () => setTag(tag, f));
        f.setAttribute("aria-pressed", String(tag === null));
        filters.append(f);
      }
    }
    section("archive", "Write-ups", tags.length > 1 ? filters : null, list);
  }

  /* ----- forge ------------------------------------------------------------- */

  if (data.tools.length) {
    const bench = h("ul", "pf-bench");
    for (const t of data.tools) {
      const img = h("img", "pf-tool-img");
      img.alt = "";
      img.loading = "lazy";
      const fallback = (): void => {
        img.onerror = null;
        img.src = defaultToolImageUrl();
        img.classList.add("is-default");
      };
      img.onerror = fallback;
      if (t.image) img.src = t.image;
      else fallback();
      const li = h(
        "li",
        "pf-tool",
        h("div", "pf-screen", img),
        h("div", "pf-tool-text", h("h3", "pf-tool-name", t.name), h("p", undefined, t.detail || DASH), t.url ? link(t.url, `Open ${t.url.replace(/^https?:\/\/(www\.)?/, "").replace(/\/.*$/, "")}`, "pf-link") : null),
      );
      bench.append(li);
    }
    section("forge", "Tools", bench);
  }

  /* ----- dojo -------------------------------------------------------------- */

  if (o.path.length) {
    const path = h("ol", "pf-path");
    o.path.forEach((p, i) => {
      const active = o.platforms.includes(p);
      const li = h("li", active ? "active" : undefined, h("span", "pf-step-name", p), h("span", "pf-meta", active ? "Active now" : i === 0 ? "Where it started" : ""));
      li.style.setProperty("--n", String(i));
      path.append(li);
    });
    const also = o.platforms.filter((p) => !o.path.includes(p));
    section("dojo", "The path so far", path, also.length ? h("p", "pf-lede", `Also active on ${also.join(", ")}.`) : null);
  }

  /* ----- map --------------------------------------------------------------- */

  const map = districtMap({ names: true, travel: (zone) => opts.onWorld(zone) });
  map.svg.querySelector(".you")?.remove();
  const places = h("ul", "pf-places");
  for (const zone of ["dojo", "arena", "shrine", "archive", "forge", "cave"] as const) places.append(h("li", undefined, button("pf-text-btn", ZONE_BY_ID[zone].name, () => opts.onWorld(zone))));
  threaded.append(
    h(
      "section",
      "pf-section pf-map pf-reveal",
      sectionHead("crossroads", "Now walk it", false),
      h("div", "pf-section-body", h("p", "pf-lede", "Everything on this page is a place. Pick one and the page breaks apart into it."), map.svg, places),
    ),
  );

  /* ----- section dock ------------------------------------------------------ */

  const rail = h("nav", "pf-rail");
  rail.setAttribute("aria-label", "Sections");
  const ticks = new Map<HTMLElement, HTMLButtonElement>();
  for (const [zone, el] of sections) {
    const b = button("pf-tick", "", () => goTo(zone));
    b.append(icon(zone, "pf-tick-icon"), h("span", "pf-tick-name", RAIL_NAME[zone]));
    b.setAttribute("aria-label", RAIL_NAME[zone]);
    ticks.set(el, b);
    rail.append(b);
  }

  root.append(rail, scroll, reader);
  document.body.append(root);

  /* ----- scrolling --------------------------------------------------------- */

  let current: HTMLElement | null = null;
  let queued = false;
  const onScroll = (): void => {
    queued = false;
    const line = scroll.clientHeight * 0.4;
    // The thread's end keeps level with where you read, and reaches the bottom with the page.
    const t = threaded.getBoundingClientRect();
    const left = scroll.scrollHeight - scroll.clientHeight - scroll.scrollTop;
    const reach = line + Math.max(0, scroll.clientHeight * 0.6 - left);
    threadFill.style.transform = `scaleY(${Math.min(1, Math.max(0, (reach - t.top) / (t.height || 1))).toFixed(4)})`;
    let now: HTMLElement | null = null;
    for (const el of ticks.keys()) if (el.getBoundingClientRect().top < line) now = el;
    if (now === current) return;
    if (current) ticks.get(current)?.removeAttribute("aria-current");
    current = now;
    if (now) ticks.get(now)?.setAttribute("aria-current", "true");
  };
  scroll.addEventListener(
    "scroll",
    () => {
      if (queued) return;
      queued = true;
      requestAnimationFrame(onScroll);
    },
    { passive: true },
  );

  const reveal = new IntersectionObserver(
    (entries) => {
      for (const e of entries) {
        if (!e.isIntersecting) continue;
        reveal.unobserve(e.target);
        e.target.classList.add("visible");
        if (!opts.reducedMotion) e.target.querySelectorAll<HTMLElement>("[data-count]").forEach(countUp);
      }
    },
    { root: scroll, threshold: 0.05, rootMargin: "0px 0px -8% 0px" },
  );

  let open = false;
  window.addEventListener("resize", () => open && pfBg.resize());

  return {
    el: root,
    show() {
      open = true;
      scroll.scrollTop = 0;
      root.setAttribute("aria-hidden", "false");
      document.body.classList.add("portfolio-mode");
      pfBg.start();
      onScroll();
      root.querySelectorAll(".pf-reveal").forEach((el) => {
        el.classList.remove("visible");
        reveal.observe(el);
      });
    },
    hide() {
      open = false;
      if (reader.open) reader.close();
      document.body.classList.remove("portfolio-mode");
      root.setAttribute("aria-hidden", "true");
      pfBg.stop();
      reveal.disconnect();
    },
    isOpen: () => open,
    isReading: () => reader.open,
  };
}
