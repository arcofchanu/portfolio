/**
 * Welcome screen: a title card over a slow establishing shot of the district,
 * with the operator and a count-up of the numbers that matter. Any key, click
 * or tap enters behind a red katana cut. When the browser holds sound back
 * until a gesture, it opens dormant: the first key, click or tap starts the
 * sound and lights the card (its animation and sounds in step), the next enters.
 */

import { DASH, daysSince, plural } from "../format";
import { setPortrait } from "../portrait";
import type { Progress } from "../types";

export interface Welcome {
  isOpen(): boolean;
  /** False while dormant, waiting for the gesture that starts the sound. */
  isAwake(): boolean;
  setSound(on: boolean): void;
}

interface WelcomeOptions {
  touch: boolean;
  reducedMotion: boolean;
  /** Open dormant; the first gesture wakes the card instead of entering. */
  gate: boolean;
  soundOn: boolean;
  /** The card lights up (its intro animation starts now). */
  onWake(): void;
  onHover(): void;
  onEnter(): void;
}

const TITLE = "RONIN//WORLD";
const INACTIVE_DAYS = 14;
/** Keys that move focus or modify others; they do not enter. */
const PASSIVE_KEYS = new Set(["Tab", "Shift", "Control", "Alt", "Meta", "CapsLock"]);
/** Sound and time-of-day toggles keep working on the welcome screen. */
const PASS_THROUGH = new Set(["KeyM", "KeyN"]);
/** A second press this soon after waking does not enter (a double tap, a bounced key). */
const WAKE_GUARD_MS = 350;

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

function stats(p: Progress): Stat[] {
  const g = p.gsa;
  const done = p.goals.filter((x) => x.done).length;
  return [
    { label: "Rank", value: g.rank, hash: true },
    { label: "Best", value: g.bestRank, hash: true },
    { label: "Breaks", value: g.totalBreaks },
    { label: "Blades", value: p.wins.length },
    { label: "Scrolls", value: p.writeups.length },
    { label: "Tools", value: p.tools.length },
    { label: "Gates", value: done, text: p.goals.length ? `${done} / ${p.goals.length}` : DASH },
  ];
}

/** Count a number up from zero after `delay` ms. */
function countUp(node: HTMLElement, value: number, prefix: string, delay: number): void {
  node.textContent = `${prefix}0`;
  const start = performance.now() + delay;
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
 * The operator's portrait projected as a red hologram: tinted light over a
 * projector beam and an emitter glow, with scanlines, a sweep band, a float,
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
  wrap.append(el("div", "holo-beam"), frame, el("div", "holo-base"));
  return wrap;
}

export function createWelcome(p: Progress, opts: WelcomeOptions): Welcome {
  const root = el("div", "welcome");
  root.setAttribute("role", "dialog");
  root.setAttribute("aria-modal", "true");
  root.setAttribute("aria-labelledby", "welcome-title");

  const card = el("div", "welcome-card");
  const kanji = el("div", "welcome-kanji", "浪人電脳");
  kanji.setAttribute("aria-hidden", "true");
  const main = el("div", "welcome-main");

  const o = p.operator;
  main.append(el("div", "welcome-eyebrow", o.focus.trim() || "Red-team progress"));

  const title = el("h1", "welcome-title");
  title.id = "welcome-title";
  title.setAttribute("aria-label", "RONIN//WORLD");
  Array.from(TITLE).forEach((ch, i) => {
    const s = el("span", ch === "/" ? "slash" : undefined, ch);
    s.setAttribute("aria-hidden", "true");
    s.style.setProperty("--i", String(i));
    title.append(s);
  });
  main.append(title);

  const who = el("div", "welcome-who");
  who.append(el("span", "handle", o.handle.trim() || DASH));
  if (o.title.trim()) who.append(el("span", "sep", "·"), el("span", "role", o.title.trim()));
  main.append(who, el("div", "welcome-line"));

  const list = el("dl", "welcome-stats");
  const counts: (() => void)[] = [];
  stats(p).forEach((s, i) => {
    const item = el("div", "welcome-stat");
    item.style.setProperty("--i", String(i));
    const dd = el("dd");
    if (s.text !== undefined) dd.textContent = s.text;
    else if (s.value === null) {
      dd.textContent = DASH;
      dd.className = "dash";
    } else if (opts.reducedMotion || s.value === 0) dd.textContent = `${s.hash ? "#" : ""}${s.value}`;
    else {
      const value = s.value;
      dd.textContent = `${s.hash ? "#" : ""}0`;
      counts.push(() => countUp(dd, value, s.hash ? "#" : "", 950 + i * 70));
    }
    item.append(el("dt", undefined, s.label), dd);
    list.append(item);
  });
  main.append(list, statusLine(p));

  const enterBtn = el("button", "welcome-enter", "Enter the district");
  enterBtn.type = "button";
  enterBtn.addEventListener("pointerenter", () => awake && opts.onHover());
  const keys = el("div", "welcome-keys");
  keys.append(
    el("span", "any", opts.touch ? "Tap anywhere" : "Press any key"),
    document.createTextNode(opts.touch ? " · joystick to walk · drag to look · tap to use" : " · WASD walk · drag to look · E use · N day / night · M sound"),
  );
  const actions = el("div", "welcome-actions");
  actions.append(enterBtn, keys);
  main.append(actions);

  card.append(kanji, main, holo(p.operator.image));
  root.append(card);

  // Dormant face: the name, a breathing red line, and the press that starts the sound.
  const soundNote = el("div", "gate-sound");
  const setSound = (on: boolean): void => {
    soundNote.textContent = opts.touch ? (on ? "Sound on" : "Sound off") : on ? "Sound on · M to mute" : "Sound off · M to turn it on";
  };
  setSound(opts.soundOn);
  const begin = el("button", "gate-begin", opts.touch ? "Tap to begin" : "Press any key to begin");
  begin.type = "button";
  const gate = el("div", "welcome-gate");
  const gateKanji = el("div", "gate-kanji", "浪人");
  gateKanji.setAttribute("aria-hidden", "true");
  const gateTitle = el("div", "gate-title", "RONIN");
  gateTitle.append(el("span", "slash", "//"), "WORLD");
  gate.append(gateKanji, gateTitle, el("div", "gate-line"), begin, soundNote);
  if (opts.gate) root.append(gate);

  document.body.append(root);
  document.body.classList.add("welcome-open");

  let open = true;
  let awake = false;
  let wokeAt = 0;
  const wake = (): void => {
    if (awake) return;
    awake = true;
    wokeAt = performance.now();
    root.classList.add("awake");
    for (const start of counts) start();
    opts.onWake();
    requestAnimationFrame(() => enterBtn.focus({ preventScroll: true }));
    if (opts.gate) window.setTimeout(() => gate.remove(), 400);
  };
  if (opts.gate) requestAnimationFrame(() => begin.focus({ preventScroll: true }));
  else wake();

  const enter = (): void => {
    if (!open || performance.now() - wokeAt < WAKE_GUARD_MS) return;
    open = false;
    window.removeEventListener("keydown", onKey, true);
    enterBtn.blur();
    root.classList.add("leaving");
    document.body.classList.remove("welcome-open");
    opts.onEnter();
    window.setTimeout(() => root.remove(), opts.reducedMotion ? 250 : 950);
  };

  // Capture phase, so the world never sees the key that enters it.
  const onKey = (e: KeyboardEvent): void => {
    if (PASSIVE_KEYS.has(e.key) || PASS_THROUGH.has(e.code) || e.ctrlKey || e.metaKey || e.altKey) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (e.repeat) return;
    if (awake) enter();
    else wake();
  };
  window.addEventListener("keydown", onKey, true);
  root.addEventListener("click", () => (awake ? enter() : wake()));

  return { isOpen: () => open, isAwake: () => awake, setSound };
}
