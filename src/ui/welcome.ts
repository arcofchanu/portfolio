/**
 * Welcome screen: the title is the choice. A katana cut, the // of
 * RONIN//WORLD, splits the screen: RONIN (the person) opens the portfolio
 * page, WORLD (the district, seen live through its half) drops you into it.
 * Pointing at a half, or the arrow keys, leans the cut its way; choosing it
 * gives it the whole screen. The cut can also be dragged by its guard (or from
 * anywhere): pull it far enough and that half is chosen.
 */

import { DASH, daysSince, plural } from "../format";
import { setPortrait } from "../portrait";
import type { Progress } from "../types";

/** What the visitor picked. */
export type Side = "portfolio" | "world";

export interface Welcome {
  isOpen(): boolean;
}

interface WelcomeOptions {
  touch: boolean;
  reducedMotion: boolean;
  onHover(): void;
  onEnter(side: Side): void;
}

const INACTIVE_DAYS = 14;
/** Keys that move focus or modify others; they do not choose. */
const PASSIVE_KEYS = new Set(["Tab", "Shift", "Control", "Alt", "Meta", "CapsLock"]);
/** Sound and time-of-day toggles keep working on the welcome screen. */
const PASS_THROUGH = new Set(["KeyM", "KeyN"]);
/** Shortcuts to each half (the arrow keys lean the cut, Enter confirms). */
const KEY_SIDE: Record<string, Side> = { KeyP: "portfolio", Digit1: "portfolio", KeyW: "world", Digit2: "world" };
/** How far from the middle (in % of the screen) a dragged cut must be let go to choose. */
const DRAG_CHOOSE = 14;
const RAIN = "浪人刀闘赤道刃巻鍛封門技鎖索報勝記具試斬破壁鐘旗";

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (className) e.className = className;
  if (text !== undefined) e.textContent = text;
  return e;
}

interface Stat {
  label: string;
  value: number | null;
  /** Shown instead of a counted number (e.g. "1 / 3"). */
  text?: string;
  hash?: boolean;
}

/** The person's numbers on the RONIN half, the district's on the WORLD half. */
function stats(p: Progress, side: Side): Stat[] {
  const g = p.gsa;
  if (side === "portfolio")
    return [
      { label: "Rank", value: g.rank, hash: true },
      { label: "Best", value: g.bestRank, hash: true },
      { label: "Breaks", value: g.totalBreaks },
    ];
  return [
    { label: "Blades", value: p.wins.length },
    { label: "Scrolls", value: p.writeups.length },
    { label: "Tools", value: p.tools.length },
    { label: "Chests", value: p.chests.length },
  ];
}

/** Count a number up from zero, once the lines have come in. */
function countUp(node: HTMLElement, value: number, prefix: string): void {
  node.textContent = `${prefix}0`;
  const start = performance.now() + 950;
  const dur = 900;
  const step = (now: number): void => {
    const t = Math.min(1, Math.max(0, (now - start) / dur));
    node.textContent = `${prefix}${Math.round(value * (1 - Math.pow(1 - t, 3)))}`;
    if (t < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

function statusLine(p: Progress): HTMLElement {
  const days = daysSince(p.lastActive);
  const dim = days === null || days > INACTIVE_DAYS;
  const text = days === null ? "Last op date unknown" : days === 0 ? "Last op today" : `Last op ${plural(days, "day")} ago`;
  return el("div", dim ? "welcome-status dim" : "welcome-status", dim && days !== null ? `${text} · the lanterns are dim` : text);
}

/**
 * The operator's portrait projected as a red hologram: tinted light rising
 * out of the word RONIN, with scanlines, a sweep band,
 * flicker and the odd glitch (all CSS, so any picture address works).
 */
function holo(image: string | undefined): HTMLElement {
  const wrap = el("div", "welcome-holo");
  wrap.setAttribute("aria-hidden", "true");
  const frame = el("div", "holo-frame");
  const img = el("img", "holo-img");
  setPortrait(img, image);
  const ghost = el("img", "holo-img holo-ghost");
  setPortrait(ghost, image);
  frame.append(img, ghost, el("div", "holo-sweep"));
  wrap.append(el("div", "holo-sun"), frame);
  return wrap;
}

/** A few slow columns of kanji behind RONIN (each drawn twice over, so the loop has no seam). */
function rain(): HTMLElement {
  const wrap = el("div", "wl-rain");
  wrap.setAttribute("aria-hidden", "true");
  for (let i = 0; i < 5; i++) {
    let col = "";
    for (let k = 0; k < 34; k++) col += (k * 7 + i * 5) % 6 < 2 ? "\n" : `${RAIN[(k * 11 + i * 17) % RAIN.length]}\n`;
    const s = el("span", undefined, col + col);
    s.style.setProperty("--x", `${4 + i * 11}%`);
    s.style.setProperty("--o", String(0.2 + ((i * 5) % 4) * 0.08));
    s.style.setProperty("--t", `${38 + ((i * 13) % 5) * 9}s`);
    wrap.append(s);
  }
  return wrap;
}

/** Sparks coming off the blade, along its whole length. */
function embers(): HTMLElement {
  const wrap = el("div", "wl-embers");
  for (let i = 0; i < 16; i++) {
    const s = el("span");
    s.style.setProperty("--p", String(((i * 37) % 100) / 100));
    s.style.setProperty("--dx", `${((i * 53) % 150) - 60}px`);
    s.style.setProperty("--dy", `${-70 - ((i * 29) % 130)}px`);
    s.style.setProperty("--s", `${2 + (i % 3)}px`);
    s.style.setProperty("--t", `${3.2 + ((i * 7) % 5) * 0.7}s`);
    s.style.setProperty("--d", `${-((i * 11) % 16) * 0.4}s`);
    wrap.append(s);
  }
  return wrap;
}

export function createWelcome(p: Progress, opts: WelcomeOptions): Welcome {
  const root = el("div", "welcome");
  root.setAttribute("role", "dialog");
  root.setAttribute("aria-modal", "true");
  root.setAttribute("aria-labelledby", "welcome-title");

  const card = el("div", "welcome-card");
  const name = el("h1", "welcome-name", "RONIN//WORLD");
  name.id = "welcome-title";
  card.append(name);

  const o = p.operator;
  const counts: (() => void)[] = [];
  const statList = (side: Side): HTMLElement => {
    const list = el("dl", "welcome-stats");
    stats(p, side).forEach((s) => {
      const item = el("div", "welcome-stat");
      const dd = el("dd");
      const prefix = s.hash ? "#" : "";
      if (s.text !== undefined) dd.textContent = s.text;
      else if (s.value === null) {
        dd.textContent = DASH;
        dd.className = "dash";
      } else {
        const value = s.value;
        dd.textContent = `${prefix}${value}`;
        if (!opts.reducedMotion && value > 0) counts.push(() => countUp(dd, value, prefix));
      }
      item.append(el("dt", undefined, s.label), dd);
      list.append(item);
    });
    return list;
  };

  const buttons = {} as Record<Side, HTMLButtonElement>;
  const half = (side: Side, word: string, action: string, key: string, line: HTMLElement): HTMLElement => {
    const section = el("section", side === "portfolio" ? "wl-side wl-ronin" : "wl-side wl-world");
    const body = el("div", "wl-body");
    const big = el("div", "wl-word", word);
    big.setAttribute("aria-hidden", "true");
    const b = el("button", "welcome-enter", action);
    b.type = "button";
    if (!opts.touch) {
      const k = el("kbd", undefined, key);
      k.setAttribute("aria-hidden", "true");
      b.append(k);
    }
    const arrow = el("i", "wl-arrow");
    arrow.setAttribute("aria-hidden", "true");
    b.append(arrow);
    buttons[side] = b;
    const under = el("div", "wl-under");
    under.append(line, statList(side), b);
    Array.from(under.children).forEach((c, i) => (c as HTMLElement).style.setProperty("--i", String(i)));
    if (side === "portfolio") body.append(holo(o.image));
    body.append(big, under);
    if (side === "portfolio") section.append(rain());
    section.append(body);
    section.addEventListener("pointerenter", (e) => e.pointerType === "mouse" && !drag && lean(side));
    b.addEventListener("focus", () => b.matches(":focus-visible") && lean(side));
    section.addEventListener("click", () => !dragged && choose(side));
    return section;
  };

  const who = el("div", "welcome-who");
  who.append(el("span", "handle", o.handle.trim() || DASH));
  if (o.title.trim()) who.append(el("span", "role", o.title.trim()));
  const about = el("div", "welcome-who", "The same work, on foot");

  const cut = el("div", "wl-cut");
  cut.setAttribute("aria-hidden", "true");
  cut.append(embers(), el("i"), el("i"), el("b", "wl-guard"));
  cut.querySelector("i")?.append(el("span", "wl-glint"));
  const foot = el("div", "wl-foot");
  foot.append(statusLine(p));
  foot.append(el("div", "wl-keys", opts.touch ? "Drag the blade, or tap a side" : "Drag the blade, or ← → and Enter · N day / night · M sound"));
  card.append(half("portfolio", "RONIN", "Open the portfolio", "P", who), half("world", "WORLD", "Drop into the world", "W", about), cut, foot);
  root.append(card);

  document.body.append(root);
  document.body.classList.add("welcome-open");

  let open = true;
  let side: Side | null = null;
  /** The cut being dragged: where the pointer and the cut started. */
  let drag: { id: number; from: number; cut: number; size: number; upright: boolean; moving: boolean } | null = null;
  /** The click that ends a drag is not a choice. */
  let dragged = false;
  /** Lean the cut toward the other half: this one is being considered. */
  function lean(to: Side): void {
    if (!open || side === to) return;
    side = to;
    root.dataset.side = to;
    opts.onHover();
  }

  root.classList.add("awake");
  for (const start of counts) start();

  const cutNow = (): number => parseFloat(getComputedStyle(card).getPropertyValue("--cut")) || 50;
  card.addEventListener("pointerdown", (e) => {
    dragged = false;
    if (!open || drag || e.button !== 0) return;
    const upright = matchMedia("(max-width: 760px) and (orientation: portrait)").matches;
    drag = { id: e.pointerId, from: upright ? e.clientY : e.clientX, cut: cutNow(), size: upright ? card.clientHeight : card.clientWidth, upright, moving: false };
  });
  card.addEventListener("pointermove", (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const by = (drag.upright ? e.clientY : e.clientX) - drag.from;
    if (!drag.moving) {
      if (Math.abs(by) < 8) return;
      drag.moving = dragged = true;
      card.setPointerCapture(e.pointerId);
      root.classList.add("dragging");
    }
    const cut = Math.min(88, Math.max(12, drag.cut + (100 * by) / drag.size));
    card.style.setProperty("--cut", `${cut.toFixed(2)}%`);
    if (Math.abs(cut - 50) > 3) lean(cut > 50 ? "portfolio" : "world");
  });
  const endDrag = (e: PointerEvent): void => {
    if (!drag || e.pointerId !== drag.id) return;
    const { moving } = drag;
    drag = null;
    if (!moving) return;
    const cut = cutNow();
    root.classList.remove("dragging");
    card.style.removeProperty("--cut"); // springs back to its lean, or on to the edge
    if (e.type === "pointerup" && Math.abs(cut - 50) >= DRAG_CHOOSE) choose(cut > 50 ? "portfolio" : "world");
  };
  card.addEventListener("pointerup", endDrag);
  card.addEventListener("pointercancel", endDrag);

  function choose(to: Side): void {
    if (!open) return;
    open = false;
    window.removeEventListener("keydown", onKey, true);
    (document.activeElement as HTMLElement | null)?.blur();
    root.dataset.side = to;
    root.classList.add("leaving");
    document.body.classList.remove("welcome-open");
    opts.onEnter(to);
    window.setTimeout(() => root.remove(), opts.reducedMotion ? 250 : to === "world" ? 440 : 700);
  }

  // Capture phase, so the world never sees the keys used here.
  const onKey = (e: KeyboardEvent): void => {
    if (PASSIVE_KEYS.has(e.key) || PASS_THROUGH.has(e.code) || e.ctrlKey || e.metaKey || e.altKey) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (e.repeat) return;
    if (e.code === "ArrowLeft" || e.code === "ArrowUp") lean("portfolio");
    else if (e.code === "ArrowRight" || e.code === "ArrowDown") lean("world");
    else if (e.code === "Enter" || e.code === "NumpadEnter" || e.code === "Space") {
      const focused = (["portfolio", "world"] as const).find((k) => buttons[k] === document.activeElement);
      choose(focused ?? side ?? "world");
    } else if (KEY_SIDE[e.code]) choose(KEY_SIDE[e.code]);
  };
  window.addEventListener("keydown", onKey, true);

  return { isOpen: () => open };
}
