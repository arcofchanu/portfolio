/**
 * HUD: handle and title (top left), IST clock, time-of-day and sound toggles and Index button (top right),
 * crosshair, interaction prompt or touch action button (bottom), virtual
 * joystick on touch devices, zone toast, hints, the dim-lantern notice, and
 * the crisp scoreboard label anchored to the 3D board.
 */

import { fmtNum } from "../format";
import type { Gsa, Progress } from "../types";
import type { SkyMode } from "../world/fx";
import type { Quality } from "../world/render";

const SKY_LABEL: Record<SkyMode, string> = { auto: "Auto", day: "Day", night: "Night" };

export interface Hud {
  setPrompt(label: string | null): void;
  setCrosshair(hot: boolean): void;
  showToast(kanji: string, name: string): void;
  setNotice(text: string | null): void;
  setQualityLabel(q: Quality): void;
  /** Show a short hint line; null hides it. */
  showHint(text: string | null, ms?: number): void;
  setBoardData(gsa: Gsa): void;
  setBoardLabel(x: number, y: number, scale: number, visible: boolean): void;
  /** Crisp English names over the direction board's arrows, in board order. */
  setSignNames(names: string[]): void;
  placeSignLabel(i: number, x: number, y: number, scale: number, visible: boolean): void;
  onAction(cb: () => void): void;
  onIndex(cb: () => void): void;
  onSound(cb: () => void): void;
  setSound(on: boolean): void;
  onSky(cb: () => void): void;
  setSky(mode: SkyMode): void;
  /** Virtual joystick vector, -1..1 (x right, y forward). */
  onStick(cb: (x: number, y: number) => void): void;
  dispose(): void;
}

function byId<T extends HTMLElement>(id: string): T {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Missing #${id}`);
  return el as T;
}

const clockFormat = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Kolkata",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

export function createHud(progress: Progress, opts: { touch: boolean }): Hud {
  const handle = byId<HTMLSpanElement>("hud-handle");
  const title = byId<HTMLSpanElement>("hud-title");
  const notice = byId<HTMLSpanElement>("hud-notice");
  const clock = byId<HTMLSpanElement>("hud-clock");
  const btnIndex = byId<HTMLButtonElement>("btn-index");
  const btnSound = byId<HTMLButtonElement>("btn-sound");
  const btnSky = byId<HTMLButtonElement>("btn-sky");
  const toast = byId<HTMLDivElement>("toast");
  const toastKanji = byId<HTMLSpanElement>("toast-kanji");
  const toastName = byId<HTMLSpanElement>("toast-name");
  const prompt = byId<HTMLDivElement>("prompt");
  const btnAction = byId<HTMLButtonElement>("btn-action");
  const quality = byId<HTMLDivElement>("quality");
  const crosshair = byId<HTMLDivElement>("crosshair");
  const hint = byId<HTMLDivElement>("hint");
  const board = byId<HTMLDivElement>("board-label");
  const stick = byId<HTMLDivElement>("stick");
  const signs = byId<HTMLDivElement>("sign-labels");
  let signLabels: HTMLSpanElement[] = [];
  const knob = stick.querySelector<HTMLDivElement>(".stick-knob")!;

  handle.textContent = progress.operator.handle || "—";
  title.textContent = progress.operator.title || "";

  let actionCb: (() => void) | null = null;
  let indexCb: (() => void) | null = null;
  let soundCb: (() => void) | null = null;
  let skyCb: (() => void) | null = null;
  let stickCb: ((x: number, y: number) => void) | null = null;
  btnAction.addEventListener("click", () => actionCb?.());
  btnIndex.addEventListener("click", () => indexCb?.());
  btnSound.addEventListener("click", () => soundCb?.());
  btnSky.addEventListener("click", () => skyCb?.());

  const tick = (): void => {
    clock.textContent = `${clockFormat.format(new Date())} IST`;
  };
  tick();
  const clockTimer = window.setInterval(tick, 1000);

  let toastTimer = 0;
  let hintTimer = 0;

  // Virtual joystick (touch only)
  if (opts.touch) {
    stick.dataset.on = "1";
    let activeId: number | null = null;
    const RADIUS = 40;
    const setKnob = (dx: number, dy: number): void => {
      knob.style.transform = `translate(${dx}px, ${dy}px)`;
    };
    const update = (e: PointerEvent): void => {
      const r = stick.getBoundingClientRect();
      let dx = e.clientX - (r.left + r.width / 2);
      let dy = e.clientY - (r.top + r.height / 2);
      const len = Math.hypot(dx, dy);
      if (len > RADIUS) {
        dx = (dx / len) * RADIUS;
        dy = (dy / len) * RADIUS;
      }
      setKnob(dx, dy);
      stickCb?.(dx / RADIUS, -dy / RADIUS);
    };
    const end = (e: PointerEvent): void => {
      if (activeId !== e.pointerId) return;
      activeId = null;
      setKnob(0, 0);
      stickCb?.(0, 0);
    };
    stick.addEventListener("pointerdown", (e) => {
      if (activeId !== null) return;
      activeId = e.pointerId;
      stick.setPointerCapture(e.pointerId);
      update(e);
    });
    stick.addEventListener("pointermove", (e) => {
      if (activeId === e.pointerId) update(e);
    });
    stick.addEventListener("pointerup", end);
    stick.addEventListener("pointercancel", end);
  }

  // Board label content (built once from data)
  const buildBoard = (gsa: Gsa): void => {
    const col = (label: string, value: number | null): HTMLElement => {
      const c = document.createElement("div");
      c.className = "col";
      const l = document.createElement("span");
      l.className = "lbl";
      l.textContent = label;
      const n = document.createElement("span");
      n.className = value === null ? "num dash" : "num";
      n.textContent = fmtNum(value);
      c.append(l, n);
      return c;
    };
    const cols = document.createElement("div");
    cols.className = "cols";
    cols.append(col("Rank", gsa.rank), col("Breaks", gsa.totalBreaks));
    const foot = document.createElement("span");
    foot.className = "foot";
    foot.textContent = `Gray Swan Arena · Best ${fmtNum(gsa.bestRank)}`;
    board.replaceChildren(cols, foot);
  };

  return {
    setPrompt(label) {
      if (!label) {
        prompt.classList.remove("show");
        btnAction.hidden = true;
        return;
      }
      if (opts.touch) {
        btnAction.textContent = label;
        btnAction.hidden = false;
        prompt.classList.remove("show");
      } else {
        prompt.replaceChildren();
        const key = document.createElement("span");
        key.className = "key";
        key.textContent = "E";
        prompt.append(key, document.createTextNode(label));
        prompt.classList.add("show");
        btnAction.hidden = true;
      }
    },
    setCrosshair(hot) {
      crosshair.classList.toggle("hot", hot);
    },
    showToast(kanji, name) {
      toastKanji.textContent = kanji;
      toastName.textContent = name;
      toast.classList.add("show");
      window.clearTimeout(toastTimer);
      toastTimer = window.setTimeout(() => toast.classList.remove("show"), 2400);
    },
    setNotice(text) {
      if (text) {
        notice.textContent = text;
        notice.hidden = false;
      } else {
        notice.hidden = true;
      }
    },
    setQualityLabel(q) {
      quality.textContent = q === "low" ? "low" : "";
    },
    showHint(text, ms = 6000) {
      window.clearTimeout(hintTimer);
      if (!text) {
        hint.classList.remove("show");
        return;
      }
      hint.textContent = text;
      hint.classList.add("show");
      hintTimer = window.setTimeout(() => hint.classList.remove("show"), ms);
    },
    setBoardData(gsa) {
      buildBoard(gsa);
    },
    setBoardLabel(x, y, scale, visible) {
      if (!visible) {
        board.classList.remove("show");
        return;
      }
      board.classList.add("show");
      board.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -50%) scale(${scale.toFixed(3)})`;
    },
    setSignNames(names) {
      signLabels = names.map((name) => {
        const s = document.createElement("span");
        s.className = "sign-label";
        s.textContent = name;
        return s;
      });
      signs.replaceChildren(...signLabels);
    },
    placeSignLabel(i, x, y, scale, visible) {
      const s = signLabels[i];
      if (!s) return;
      s.classList.toggle("show", visible);
      if (visible) s.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -50%) scale(${scale.toFixed(3)})`;
    },
    onAction(cb) {
      actionCb = cb;
    },
    onIndex(cb) {
      indexCb = cb;
    },
    onSound(cb) {
      soundCb = cb;
    },
    setSound(on) {
      btnSound.setAttribute("aria-pressed", String(on));
    },
    onSky(cb) {
      skyCb = cb;
    },
    setSky(mode) {
      btnSky.dataset.mode = mode;
      btnSky.textContent = SKY_LABEL[mode];
      btnSky.setAttribute("aria-label", `Time of day: ${SKY_LABEL[mode]}`);
    },
    onStick(cb) {
      stickCb = cb;
    },
    dispose() {
      window.clearInterval(clockTimer);
      window.clearTimeout(toastTimer);
      window.clearTimeout(hintTimer);
    },
  };
}
