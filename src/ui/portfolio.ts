import { fmtDate, daysSince } from "../format";
import { setPortrait } from "../portrait";
import type { Progress } from "../types";
import { createPfBackground } from "./pfBackground";

export interface Portfolio {
  el: HTMLElement;
  show(): void;
  hide(): void;
  isOpen(): boolean;
}

function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  cls?: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

function link(url: string, label: string, cls = ""): HTMLAnchorElement {
  const a = h("a", cls, label);
  a.href = url;
  a.target = "_blank";
  a.rel = "noopener";
  return a;
}

/* ------------------------------------------------------------------ */
/*  Animated counter — easeOutExpo from 0 to target                   */
/* ------------------------------------------------------------------ */
function animateCount(el: HTMLElement, target: number, duration = 1400): void {
  const start = performance.now();
  const step = (now: number): void => {
    const t = Math.min(1, (now - start) / duration);
    const ease = t === 1 ? 1 : 1 - Math.pow(2, -12 * t);
    el.textContent = String(Math.round(target * ease));
    if (t < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

/* ------------------------------------------------------------------ */
/*  Sections                                                          */
/* ------------------------------------------------------------------ */

function buildHero(data: Progress): HTMLElement {
  const section = h("section", "pf-hero");

  const row = h("div", "pf-hero-row");

  // Left column: text content
  const left = h("div", "pf-hero-text");

  const label = h("span", "pf-label", "Portfolio");
  left.append(label);

  const name = h("h1", "pf-name");
  const words = (data.operator.handle || "—").split(/\s+/);
  for (let i = 0; i < words.length; i++) {
    const span = h("span", "pf-word", words[i]);
    span.style.setProperty("--w", String(i));
    name.append(span);
    if (i < words.length - 1) name.append(document.createTextNode(" "));
  }
  left.append(name);

  const rule = h("div", "pf-rule");
  left.append(rule);

  if (data.operator.title) {
    left.append(h("p", "pf-role", data.operator.title));
  }
  if (data.operator.focus) {
    left.append(h("p", "pf-focus", data.operator.focus));
  }

  // Meta line: since + last active
  const meta = h("div", "pf-hero-meta");
  if (data.operator.since) {
    meta.append(h("span", "pf-meta-item", `Active since ${data.operator.since}`));
  }
  const days = daysSince(data.lastActive);
  if (days !== null) {
    const ago = days === 0 ? "Today" : days === 1 ? "Yesterday" : `${days}d ago`;
    const item = h("span", "pf-meta-item");
    item.append(h("span", "pf-meta-dot", ""));
    item.append(document.createTextNode(`Last active ${ago}`));
    meta.append(item);
  }
  if (meta.childElementCount > 0) left.append(meta);

  if (data.operator.links.length > 0) {
    const links = h("div", "pf-hero-links");
    for (const l of data.operator.links) {
      if (!l.url) continue;
      const btn = link(l.url, l.label, "pf-btn");
      links.append(btn);
    }
    left.append(links);
  }

  if (data.operator.platforms.length > 0) {
    const tags = h("div", "pf-chips");
    for (const p of data.operator.platforms) {
      tags.append(h("span", "pf-chip", p));
    }
    left.append(tags);
  }

  row.append(left);

  // Right column: big holographic portrait
  const holo = document.createElement("div");
  holo.className = "pf-holo";
  holo.setAttribute("aria-hidden", "true");
  const holoFrame = document.createElement("div");
  holoFrame.className = "pf-holo-frame";
  const holoImg = document.createElement("img") as HTMLImageElement;
  holoImg.className = "pf-holo-img";
  setPortrait(holoImg, data.operator.image);
  const holoGhost = document.createElement("img") as HTMLImageElement;
  holoGhost.className = "pf-holo-img pf-holo-ghost";
  setPortrait(holoGhost, data.operator.image);
  holoFrame.append(holoImg, holoGhost);
  const sweep = document.createElement("div");
  sweep.className = "pf-holo-sweep";
  holoFrame.append(sweep);
  holo.append(holoFrame);
  // Beam + base beneath the portrait
  holo.append(h("div", "pf-holo-base"));
  row.append(holo);

  section.append(row);

  const hint = h("div", "pf-scroll-cue");
  hint.append(h("span", "pf-scroll-text", "Scroll"));
  hint.append(h("div", "pf-scroll-arrow"));
  section.append(hint);

  return section;
}

function buildGlance(data: Progress): HTMLElement {
  const strip = h("div", "pf-glance pf-reveal");

  const items: [string, string][] = [];

  if (data.gsa.totalBreaks !== null) items.push([String(data.gsa.totalBreaks), "Breaks"]);
  if (data.wins.length > 0) items.push([String(data.wins.length), data.wins.length === 1 ? "Win" : "Wins"]);
  if (data.writeups.length > 0) items.push([String(data.writeups.length), data.writeups.length === 1 ? "Write-up" : "Write-ups"]);
  if (data.tools.length > 0) items.push([String(data.tools.length), data.tools.length === 1 ? "Tool" : "Tools"]);
  if (data.operator.platforms.length > 0) items.push([String(data.operator.platforms.length), data.operator.platforms.length === 1 ? "Platform" : "Platforms"]);

  const doneGoals = data.goals.filter((g) => g.done).length;
  if (data.goals.length > 0) items.push([`${doneGoals}/${data.goals.length}`, "Goals"]);

  for (const [val, label] of items) {
    const item = h("div", "pf-glance-item");
    const num = h("span", "pf-glance-num");
    num.textContent = "0";
    num.dataset.target = val;
    item.append(num);
    item.append(h("span", "pf-glance-label", label));
    strip.append(item);
  }

  return strip;
}

function buildStats(data: Progress): HTMLElement {
  const section = h("section", "pf-section pf-reveal");
  const head = h("div", "pf-section-head");
  head.append(h("span", "pf-section-label", "Arena"));
  head.append(h("h2", "pf-section-title", "Stats"));
  section.append(head);

  const grid = h("div", "pf-stat-grid");
  const stats: [string, number | null][] = [
    ["Rank", data.gsa.rank],
    ["Best Rank", data.gsa.bestRank],
    ["Breaks", data.gsa.totalBreaks],
    ["Payouts", data.gsa.payouts],
  ];

  for (const [label, value] of stats) {
    const card = h("div", "pf-stat pf-reveal");
    card.append(h("span", "pf-stat-label", label));
    const num = h("span", "pf-stat-num");
    if (value !== null) {
      num.textContent = "0";
      num.dataset.target = String(value);
    } else {
      num.textContent = "—";
      num.classList.add("dash");
    }
    card.append(num);

    // Show best rank note beneath the best rank card
    if (label === "Best Rank" && data.gsa.bestRankNote) {
      card.append(h("span", "pf-stat-note", data.gsa.bestRankNote));
    }

    grid.append(card);
  }

  section.append(grid);

  if (data.gsa.categories.length > 0) {
    const breakdown = h("div", "pf-breakdown pf-reveal");
    for (const cat of data.gsa.categories) {
      const row = h("div", "pf-bar-row");
      row.append(h("span", "pf-bar-name", cat.name));
      const track = h("div", "pf-bar-track");
      const fill = h("div", "pf-bar-fill");
      const maxBreaks = Math.max(1, ...data.gsa.categories.map((c) => c.breaks ?? 0));
      const w = cat.breaks !== null ? cat.breaks / maxBreaks : 0;
      fill.style.setProperty("--w", String(w));
      track.append(fill);
      row.append(track);
      row.append(h("span", "pf-bar-num", cat.breaks !== null ? String(cat.breaks) : "—"));
      breakdown.append(row);
    }
    section.append(breakdown);
  }

  return section;
}

function buildWins(data: Progress): HTMLElement | null {
  if (data.wins.length === 0) return null;
  const section = h("section", "pf-section pf-reveal");
  const head = h("div", "pf-section-head");
  head.append(h("span", "pf-section-label", "Shrine"));
  head.append(h("h2", "pf-section-title", "Wins"));
  head.append(h("span", "pf-count", String(data.wins.length)));
  section.append(head);

  const grid = h("div", "pf-card-grid");
  for (let i = 0; i < data.wins.length; i++) {
    const win = data.wins[i];
    const card = h("div", "pf-card pf-reveal");
    card.style.setProperty("--d", String(i));

    const top = h("div", "pf-card-head");
    top.append(h("h3", "pf-card-title", win.title));
    if (win.date) top.append(h("time", "pf-card-date", fmtDate(win.date)));
    card.append(top);

    if (win.detail) card.append(h("p", "pf-card-body", win.detail));

    if (win.rank != null && win.rank !== "") {
      const rank = typeof win.rank === "number" ? `#${win.rank}` : String(win.rank);
      card.append(h("span", "pf-badge", rank));
    }
    grid.append(card);
  }

  section.append(grid);
  return section;
}

function buildWriteups(data: Progress): HTMLElement | null {
  if (data.writeups.length === 0) return null;
  const section = h("section", "pf-section pf-reveal");
  const head = h("div", "pf-section-head");
  head.append(h("span", "pf-section-label", "Archive"));
  head.append(h("h2", "pf-section-title", "Write-ups"));
  head.append(h("span", "pf-count", String(data.writeups.length)));
  section.append(head);

  const list = h("div", "pf-card-list");
  for (let i = 0; i < data.writeups.length; i++) {
    const wu = data.writeups[i];
    const card = h("div", "pf-card pf-reveal");
    card.style.setProperty("--d", String(i));

    const top = h("div", "pf-card-head");
    top.append(h("h3", "pf-card-title", wu.title));
    if (wu.date) top.append(h("time", "pf-card-date", fmtDate(wu.date)));
    card.append(top);

    // Preview snippet from the writeup body
    if (wu.body) {
      const plain = wu.body
        .replace(/^---[\s\S]*?---/, "")
        .replace(/^>.*$/gm, "")
        .replace(/#{1,6}\s+/g, "")
        .replace(/[*_`~\[\]()]/g, "")
        .replace(/\n+/g, " ")
        .trim();
      if (plain.length > 0) {
        const snippet = plain.length > 120 ? plain.slice(0, 120).trimEnd() + "…" : plain;
        card.append(h("p", "pf-card-body pf-card-preview", snippet));
      }
    }

    if (wu.tags.length > 0) {
      const tags = h("div", "pf-chips pf-chips-sm");
      for (const t of wu.tags) tags.append(h("span", "pf-chip", t));
      card.append(tags);
    }
    list.append(card);
  }

  section.append(list);
  return section;
}

function buildTools(data: Progress): HTMLElement | null {
  if (data.tools.length === 0) return null;
  const section = h("section", "pf-section pf-reveal");
  const head = h("div", "pf-section-head");
  head.append(h("span", "pf-section-label", "Forge"));
  head.append(h("h2", "pf-section-title", "Tools"));
  head.append(h("span", "pf-count", String(data.tools.length)));
  section.append(head);

  const grid = h("div", "pf-card-grid");
  for (let i = 0; i < data.tools.length; i++) {
    const tool = data.tools[i];
    const card = h("div", "pf-card pf-reveal");
    card.style.setProperty("--d", String(i));

    const top = h("div", "pf-card-head");
    if (tool.url) {
      top.append(link(tool.url, tool.name, "pf-card-title pf-card-link"));
    } else {
      top.append(h("h3", "pf-card-title", tool.name));
    }
    card.append(top);

    if (tool.detail) card.append(h("p", "pf-card-body", tool.detail));
    grid.append(card);
  }

  section.append(grid);
  return section;
}

function buildJourney(data: Progress): HTMLElement | null {
  if (data.operator.path.length === 0) return null;
  const section = h("section", "pf-section pf-reveal");
  const head = h("div", "pf-section-head");
  head.append(h("span", "pf-section-label", "Dojo"));
  head.append(h("h2", "pf-section-title", "Journey"));
  section.append(head);

  const timeline = h("div", "pf-timeline");
  const line = h("div", "pf-tl-line");
  timeline.append(line);

  for (let i = 0; i < data.operator.path.length; i++) {
    const step = h("div", "pf-tl-step pf-reveal");
    step.style.setProperty("--d", String(i));
    const dot = h("div", "pf-tl-dot");
    const label = h("span", "pf-tl-label", data.operator.path[i]);
    const num = h("span", "pf-tl-num", String(i + 1).padStart(2, "0"));
    step.append(dot, num, label);
    timeline.append(step);
  }

  section.append(timeline);
  return section;
}

function buildGoals(data: Progress): HTMLElement | null {
  if (data.goals.length === 0) return null;
  const doneCount = data.goals.filter((g) => g.done).length;
  const section = h("section", "pf-section pf-reveal");
  const head = h("div", "pf-section-head");
  head.append(h("span", "pf-section-label", "Sealed"));
  head.append(h("h2", "pf-section-title", "Goals"));
  head.append(h("span", "pf-count", `${doneCount}/${data.goals.length}`));
  section.append(head);

  const list = h("div", "pf-card-list");
  for (let i = 0; i < data.goals.length; i++) {
    const goal = data.goals[i];
    const card = h("div", `pf-card pf-goal pf-reveal${goal.done ? " done" : ""}`);
    card.style.setProperty("--d", String(i));

    const top = h("div", "pf-card-head");
    const check = h("div", goal.done ? "pf-check done" : "pf-check");
    top.append(check);
    top.append(h("h3", "pf-card-title", goal.title));
    card.append(top);

    if (goal.note) card.append(h("p", "pf-card-body", goal.note));
    if (goal.done && goal.doneDate) {
      card.append(h("span", "pf-card-date", `Completed ${fmtDate(goal.doneDate)}`));
    }
    list.append(card);
  }

  section.append(list);
  return section;
}

function buildFooter(data: Progress): HTMLElement {
  const footer = h("footer", "pf-footer pf-reveal");
  const line = h("div", "pf-footer-rule");
  const text = h("span", "pf-footer-text");
  const since = data.operator.since?.trim();
  text.textContent = since ? `Active since ${since}` : "";
  const mark = h("span", "pf-footer-mark", "//");
  footer.append(line, text, mark);
  return footer;
}

/* ------------------------------------------------------------------ */
/*  Scroll reveal + counter observer                                  */
/* ------------------------------------------------------------------ */

function setupObserver(root: HTMLElement): IntersectionObserver {
  const ob = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        const el = entry.target as HTMLElement;
        el.classList.add("visible");
        ob.unobserve(el);

        // Trigger counter animation on stat numbers inside this element
        el.querySelectorAll<HTMLElement>(".pf-stat-num[data-target]").forEach((num) => {
          const target = Number(num.dataset.target);
          if (!Number.isNaN(target)) animateCount(num, target);
        });

        // Glance counters — may contain "/" like "1/3"
        el.querySelectorAll<HTMLElement>(".pf-glance-num[data-target]").forEach((num) => {
          const raw = num.dataset.target ?? "";
          if (raw.includes("/")) {
            const [a, b] = raw.split("/").map(Number);
            if (!Number.isNaN(a) && !Number.isNaN(b)) {
              const start = performance.now();
              const step = (now: number): void => {
                const t = Math.min(1, (now - start) / 1200);
                const ease = t === 1 ? 1 : 1 - Math.pow(2, -12 * t);
                num.textContent = `${Math.round(a * ease)}/${b}`;
                if (t < 1) requestAnimationFrame(step);
              };
              requestAnimationFrame(step);
            }
          } else {
            const target = Number(raw);
            if (!Number.isNaN(target)) animateCount(num, target);
          }
        });

        // Trigger bar fill animation
        el.querySelectorAll<HTMLElement>(".pf-bar-fill").forEach((bar) => {
          bar.classList.add("go");
        });
      }
    },
    { threshold: 0.12, rootMargin: "0px 0px -40px 0px" },
  );
  root.querySelectorAll<HTMLElement>(".pf-reveal").forEach((el) => ob.observe(el));
  return ob;
}

/* ------------------------------------------------------------------ */
/*  Scroll progress bar                                               */
/* ------------------------------------------------------------------ */

function trackScroll(scroll: HTMLElement, fill: HTMLElement): () => void {
  const update = (): void => {
    const max = scroll.scrollHeight - scroll.clientHeight;
    const pct = max > 0 ? scroll.scrollTop / max : 0;
    fill.style.transform = `scaleX(${pct})`;
  };
  scroll.addEventListener("scroll", update, { passive: true });
  return () => scroll.removeEventListener("scroll", update);
}

/* ------------------------------------------------------------------ */
/*  Assemble + public API                                             */
/* ------------------------------------------------------------------ */

export function createPortfolio(data: Progress): Portfolio {
  const root = h("div", "portfolio");
  root.id = "portfolio";
  root.setAttribute("aria-hidden", "true");

  // Live canvas background
  const bg = h("div", "pf-bg");
  root.append(bg);
  const pfBg = createPfBackground(bg);

  // Progress bar
  const progress = h("div", "pf-progress");
  const progressFill = h("div", "pf-progress-fill");
  progress.append(progressFill);
  root.append(progress);

  // Scroll container
  const scroll = h("div", "pf-scroll");
  const container = h("div", "pf-container");

  container.append(buildHero(data));
  container.append(buildGlance(data));
  container.append(buildStats(data));

  const wins = buildWins(data);
  if (wins) container.append(wins);

  const writeups = buildWriteups(data);
  if (writeups) container.append(writeups);

  const tools = buildTools(data);
  if (tools) container.append(tools);

  const journey = buildJourney(data);
  if (journey) container.append(journey);

  const goals = buildGoals(data);
  if (goals) container.append(goals);

  container.append(buildFooter(data));

  scroll.append(container);
  root.append(scroll);
  document.body.append(root);

  let ob: IntersectionObserver | null = null;
  let unsub: (() => void) | null = null;
  let open = false;

  const onResize = (): void => {
    if (open) pfBg.resize();
  };
  window.addEventListener("resize", onResize);

  return {
    el: root,
    show() {
      open = true;
      scroll.scrollTop = 0;
      root.setAttribute("aria-hidden", "false");
      document.body.classList.add("portfolio-mode");

      // Reset all reveals so they can re-animate
      root.querySelectorAll<HTMLElement>(".pf-reveal").forEach((el) => {
        el.classList.remove("visible");
      });
      // Reset counters
      root.querySelectorAll<HTMLElement>(".pf-stat-num[data-target]").forEach((el) => {
        el.textContent = "0";
      });
      root.querySelectorAll<HTMLElement>(".pf-glance-num[data-target]").forEach((el) => {
        el.textContent = "0";
      });
      // Reset bar fills
      root.querySelectorAll<HTMLElement>(".pf-bar-fill").forEach((el) => {
        el.classList.remove("go");
      });

      pfBg.start();

      // Start observing after a tick so CSS transition has begun
      requestAnimationFrame(() => {
        ob = setupObserver(root);
        unsub = trackScroll(scroll, progressFill);
      });
    },
    hide() {
      open = false;
      document.body.classList.remove("portfolio-mode");
      root.setAttribute("aria-hidden", "true");
      pfBg.stop();
      ob?.disconnect();
      ob = null;
      unsub?.();
      unsub = null;
    },
    isOpen() {
      return open;
    },
  };
}
