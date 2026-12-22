/**
 * Boot: load fonts, create the renderer, build the world, wire the HUD and
 * panels, start the loop.
 */

import "./style.css";
import "./ui/welcome.css";
import "./ui/portfolio.css";
import "@fontsource/space-grotesk/latin-500.css";
import "@fontsource/space-grotesk/latin-600.css";
import "@fontsource/inter/latin-400.css";
import "@fontsource/inter/latin-500.css";
import "@fontsource/noto-sans-jp/500.css";

import { Sfx } from "./audio";
import { loadContent } from "./content";
import type { Progress } from "./types";
import { daysSince, plural } from "./format";
import { createHud } from "./ui/hud";
import { createPanels } from "./ui/panels";
import { createMinimap } from "./ui/minimap";
import { createPortfolio } from "./ui/portfolio";
import { createWelcome, type Welcome } from "./ui/welcome";
import { createAura } from "./ui/aura";
import { blockShift } from "./ui/blockShift";
import { pixelShift, preparePixelShift, type ShiftDirection } from "./ui/pixelShift";
import { LANDMARKS, ZONE_BY_ID, ZONE_ENTRY, zoneAt, type ZoneId } from "./world/map";
import { PixelRenderer } from "./world/render";
import { World } from "./world/scene";
import type { InteractKind } from "./world/build";
import { daylightAt, kolkataHour, type SkyMode } from "./world/fx";

const INACTIVE_DAYS = 14;

const SKY_KEY = "ronin-sky";
const SKY_ORDER: SkyMode[] = ["auto", "day", "night"];
const isSkyMode = (v: string | null): v is SkyMode => v === "auto" || v === "day" || v === "night";

/** ?sky=day|night|auto for this visit, else the remembered choice, else follow the clock. */
function initialSky(): SkyMode {
  const param = new URLSearchParams(location.search).get("sky");
  if (isSkyMode(param)) return param;
  try {
    const stored = localStorage.getItem(SKY_KEY);
    if (isSkyMode(stored)) return stored;
  } catch {
    /* storage blocked */
  }
  return "auto";
}

/** Every kanji drawn into canvas textures or shown in toasts; loaded up front. */
const KANJI_SAMPLE = "浪人電脳夜雨刀闘赤道刃巻鍛封辻門場技鎖索引報勝記具類一二三四五六七八九十試斬破壁未鐘旗";

/** Centre of the arena scoreboard face; the crisp HTML label is anchored here. */
const BOARD_ANCHOR = { x: LANDMARKS.scoreboard.x, y: 4.7, z: LANDMARKS.scoreboard.z + 0.2 };
const BOARD_LABEL_RANGE = 46;

async function loadFonts(): Promise<void> {
  if (!("fonts" in document)) return;
  const wanted = [
    document.fonts.load("500 26px 'Noto Sans JP'", KANJI_SAMPLE),
    document.fonts.load("600 30px 'Space Grotesk'", "0123456789—RONIN"),
    document.fonts.load("500 16px 'Space Grotesk'", "RONIN"),
    document.fonts.load("400 14px 'Inter'", "Inter"),
    document.fonts.load("500 14px 'Inter'", "RANK BREAKS"),
  ];
  const timeout = new Promise<void>((resolve) => window.setTimeout(resolve, 4000));
  await Promise.race([Promise.all(wanted).then(() => undefined), timeout]);
}

function isTouchDevice(): boolean {
  return window.matchMedia("(pointer: coarse)").matches || navigator.maxTouchPoints > 0;
}

const TEST_MODE = import.meta.env.MODE === "test";

/** The welcome screen shows on every visit; ?welcome=0 skips it, ?open= skips it, test builds need ?welcome=1. */
function wantsWelcome(): boolean {
  const q = new URLSearchParams(location.search);
  const w = q.get("welcome");
  if (w === "0" || w === "1") return w === "1";
  return !TEST_MODE && !q.has("open") && !q.has("view");
}

/** ?view=portfolio opens straight on the portfolio page (a link to share), ?view=world skips the choice. */
function wantsPortfolio(): boolean {
  return new URLSearchParams(location.search).get("view") === "portfolio";
}

/**
 * Entering the world drops you in from the sky. On by default after the
 * welcome screen (off in test builds); ?drop=0|1 overrides, and ?drop=1 with
 * no welcome screen drops in straight away.
 */
function dropParam(): boolean | null {
  const d = new URLSearchParams(location.search).get("drop");
  return d === "1" ? true : d === "0" ? false : null;
}

/** Data from content/. Test builds (`vite build --mode test`) accept ?patch=<json> to override top-level keys. */
function resolveData(): Progress {
  const progress = loadContent();
  if (!TEST_MODE) return progress;
  const raw = new URLSearchParams(location.search).get("patch");
  if (!raw) return progress;
  try {
    const patch = JSON.parse(raw) as Partial<Progress>;
    return { ...structuredClone(progress), ...patch };
  } catch {
    return progress;
  }
}

async function boot(): Promise<void> {
  const canvas = document.getElementById("world") as HTMLCanvasElement | null;
  const bootEl = document.getElementById("boot");
  if (!canvas) throw new Error("Canvas missing");

  const data = resolveData();
  // Created first so the very first gesture (even during boot) unlocks audio.
  const sfx = new Sfx();
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const touch = isTouchDevice();
  // Touch layout (joystick, action button, minimap at the bottom) keys off the same test as the joystick.
  document.body.classList.toggle("touch", touch);
  const inactiveDays = daysSince(data.lastActive);
  const dimmed = inactiveDays === null || inactiveDays > INACTIVE_DAYS;

  await loadFonts();

  const hud = createHud(data, { touch });
  hud.setBoardData(data.gsa);
  if (dimmed) {
    hud.setNotice(inactiveDays === null ? "Lanterns dim · last op date unknown" : `Lanterns dim · ${plural(inactiveDays, "day")} since last op`);
  }

  const pixel = new PixelRenderer({
    canvas,
    touch,
    onQualityChange: (q) => {
      world.setQuality(q);
      hud.setQualityLabel(q);
    },
  });


  const panels = createPanels(data, {
    reducedMotion,
    onClose: () => {
      world.unfocus();
      world.setOpenItem(null); // sheathe the blade / roll the scroll back
      sfx.close();
    },
    onNavigate: (action) => {
      // Turn toward the item only when it is nearby (Previous / Next at the
      // stands); opening one from the Index elsewhere leaves the view alone.
      const next = world.findInteractable(action);
      if (next && Math.hypot(next.approach.x - world.position.x, next.approach.z - world.position.z) < 12) world.focusOn(next);
      else world.unfocus();
      const shown = panels.open(action);
      world.setOpenItem(shown);
      sfx.open(shown);
      frameBesideDialog();
    },
    here: () => ({ x: world.position.x, z: world.position.z, yaw: world.yaw }),
    routeLength: (zone) => {
      const from = { x: world.position.x, z: world.position.z };
      const path = world.grid.findPath(from, ZONE_ENTRY[zone]);
      if (!path) return null;
      let len = 0;
      let prev = from;
      for (const pt of path) {
        len += Math.hypot(pt.x - prev.x, pt.z - prev.z);
        prev = pt;
      }
      return len;
    },
    onTravel: (zone) => {
      panels.close();
      world.walkTo(ZONE_ENTRY[zone], null);
    },
  });
  document.getElementById("panel")?.addEventListener("click", (e) => {
    if ((e.target as Element).closest("button, a")) sfx.tick();
  });

  /** On wide screens, frame the inspected item in the free space left of the centred dialog. */
  const phoneLayout = window.matchMedia("(max-width: 720px), (max-height: 520px)");
  const frameBesideDialog = (): void => {
    const el = document.getElementById("panel");
    const centred = el && !el.hidden && !el.classList.contains("index") && !phoneLayout.matches;
    world.setDialogLeft(centred ? el.getBoundingClientRect().left : null);
  };

  const aura = createAura();
  const zoneHere = () => zoneAt(world.position.x, world.position.z);

  const world = new World(
    data,
    canvas,
    pixel.renderer,
    {
      onZoneEnter: (zone) => {
        hud.showToast(zone.kanji, zone.name);
        sfx.zone(zone.id);
      },
      onPrompt: (target) => {
        hud.setPrompt(target ? target.label : null);
        hud.setCrosshair(target !== null);
        if (target) sfx.hover();
      },
      onInteract: (target) => {
        world.unlock();
        // The gong and the braziers act in the world and open no dialog.
        if (target.action.kind === "gong") {
          world.strikeGong();
          sfx.gong();
          const g = data.gsa;
          hud.showToast("鐘", `Rank ${g.rank === null ? "—" : `#${g.rank}`} · ${g.totalBreaks === null ? "—" : g.totalBreaks} breaks`);
          return;
        }
        if (target.action.kind === "brazier") {
          world.stoke(target.action.index);
          sfx.stoke(target.action.index);
          return;
        }
        if (target.action.kind === "cut") {
          // Slash the tatami at the dojo stand; its top half only falls if the roll stood whole.
          const whole = world.fx.cutT < 0;
          world.cut();
          sfx.cut(whole);
        }
        world.focusOn(target);
        // Draw the blade / unroll the scroll the dialog shows (the first one when opened from an altar).
        const shown = panels.open(target.action);
        world.setOpenItem(shown);
        sfx.open(shown);
        frameBesideDialog();
      },
      onMove: () => panels.close(),
      onLockChange: (locked) => hud.showHint(locked ? "Mouse locked · click to use · Esc to release" : null, 3500),
      onStep: () => sfx.step(world.position.x, world.position.z),
      onLand: () => {
        const zone = zoneHere();
        aura.land(zone?.name ?? "District");
        sfx.land();
        // The HUD comes back as you stand (not on the impact frame), then the zone is named.
        window.setTimeout(() => document.body.classList.remove("descending"), 250);
        window.setTimeout(() => {
          if (zone) hud.showToast(zone.kanji, zone.name);
          showControlsHint();
        }, 450);
      },
    },
    { reducedMotion, touch, dimmed },
  );

  world.setQuality(pixel.quality);
  hud.setSignNames(world.build.signBoards.map((b) => ZONE_BY_ID[b.zone].name));
  // The minimap opens the direction board's map (and its Walk there) from anywhere.
  const minimap = createMinimap(document.getElementById("hud")!, () => {
    world.unlock();
    world.unfocus();
    const shown = panels.open({ kind: "directions" });
    world.setOpenItem(shown);
    sfx.open(shown);
    frameBesideDialog();
  });
  hud.setQualityLabel(pixel.quality);
  hud.onIndex(() => {
    world.unlock();
    panels.openIndex();
    sfx.index();
  });
  const toggleSound = (): void => {
    const on = sfx.toggle();
    hud.setSound(on);
    if (!on) return;
    sfx.tick();
    if (welcome?.isOpen()) sfx.startTheme();
  };
  hud.setSound(sfx.on);
  hud.onSound(toggleSound);

  let sky = initialSky();
  world.fx.setSkyMode(sky, true);
  hud.setSky(sky);
  const cycleSky = (): void => {
    sky = SKY_ORDER[(SKY_ORDER.indexOf(sky) + 1) % SKY_ORDER.length];
    try {
      localStorage.setItem(SKY_KEY, sky);
    } catch {
      /* storage blocked: the choice lasts this visit only */
    }
    world.fx.setSkyMode(sky);
    hud.setSky(sky);
    sfx.tick();
  };
  hud.onSky(cycleSky);

  const portfolio = createPortfolio(data, {
    reducedMotion,
    onWorld: (zone) => toggleMode(zone),
  });
  const btnMode = document.getElementById("btn-mode") as HTMLButtonElement;
  const ICON_GRID = `<svg class="btn-icon" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><rect class="mode-grid" x="3" y="3" width="6" height="6" rx="1"/><rect class="mode-grid" x="11" y="3" width="6" height="6" rx="1"/><rect class="mode-grid" x="3" y="11" width="6" height="6" rx="1"/><rect class="mode-grid" x="11" y="11" width="6" height="6" rx="1"/></svg>`;
  const ICON_CUBE = `<svg class="btn-icon" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M10 2 L18 6.5 V13.5 L10 18 L2 13.5 V6.5 Z"/><path d="M10 18 V11"/><path d="M18 6.5 L10 11 L2 6.5"/></svg>`;
  /** True while the world is breaking into blocks or assembling from them. */
  let shifting = false;
  /** The world as it looks right now: render a frame and copy it (the drawing buffer is only valid in this task). */
  const snapshotWorld = (): HTMLCanvasElement => {
    pixel.render(world.scene, world.camera, 0, performance.now(), false);
    const src = pixel.renderer.domElement;
    const copy = document.createElement("canvas");
    copy.width = src.width;
    copy.height = src.height;
    copy.getContext("2d")?.drawImage(src, 0, 0);
    return copy;
  };
  /** Back to the world: the page goes, the world carries on and is heard again. */
  const showWorld = (zone: ZoneId | null): void => {
    portfolio.hide();
    world.setPaused(false);
    sfx.unmuteWorld();
    if (zone) {
      // Picked on the page's map: walk there from wherever you stand.
      world.walkTo(ZONE_ENTRY[zone], null);
    } else {
      const here = zoneHere();
      if (here) hud.showToast(here.kanji, here.name);
    }
    if (!worldSeen) showControlsHint();
    worldSeen = true;
  };
  /** False until the world has been entered once (the first visit gets the controls hint). */
  let worldSeen = false;
  /** Cover the world with the page (no transition: the caller brings its own). */
  const showPortfolio = (): void => {
    portfolio.show();
    world.setPaused(true);
    btnMode.innerHTML = ICON_CUBE;
    btnMode.setAttribute("aria-label", "World view");
    sfx.muteWorld();
  };
  /** The switch picture: the world's things break into blocks that become the page (a simple block scatter without WebGL). */
  const runShift = (direction: ShiftDirection, snapshot: HTMLCanvasElement, onDone: () => void): void => {
    let depth: Float32Array | null = null;
    try {
      depth = world.depthSnapshot(pixel.renderer, snapshot.width, snapshot.height);
    } catch {
      /* group by patches instead */
    }
    if (!pixelShift({ direction, world: snapshot, depth, pixelSize: pixel.pixelSize, page: portfolio.el, onDone })) blockShift({ direction, snapshot, onDone });
  };
  // World ⇄ portfolio: the things in the world break apart into blocks of
  // pixels that become the page; on the way back the page builds the world.
  const toggleMode = (zone: ZoneId | null = null): void => {
    if (welcome?.isOpen() || shifting || world.descent.cameraActive) return;
    const motion = !reducedMotion;
    sfx.shift(motion);
    if (portfolio.isOpen()) {
      btnMode.innerHTML = ICON_GRID;
      btnMode.setAttribute("aria-label", "Portfolio view");
      if (!motion) {
        showWorld(zone);
        return;
      }
      shifting = true;
      runShift("in", snapshotWorld(), () => {
        showWorld(zone);
        shifting = false;
      });
    } else {
      panels.close();
      world.unlock();
      const snapshot = motion ? snapshotWorld() : null;
      worldSeen = true;
      showPortfolio();
      if (!snapshot) return;
      shifting = true;
      runShift("out", snapshot, () => (shifting = false));
    }
  };
  btnMode.addEventListener("click", () => {
    btnMode.blur();
    toggleMode();
  });
  // Get the switch's WebGL overlay ready before the first switch, so it does not stall: in idle time
  // a little after entering the world (clear of the welcome card and the drop), or as soon as the
  // pointer or focus reaches the view button.
  const prepareShift = (): void => void preparePixelShift();
  const prepareShiftSoon = (): void => {
    const idle = (window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number }).requestIdleCallback;
    window.setTimeout(() => (idle ? idle(prepareShift, { timeout: 3000 }) : prepareShift()), 5000);
  };
  btnMode.addEventListener("pointerenter", prepareShift, { once: true });
  btnMode.addEventListener("focus", prepareShift, { once: true });

  window.addEventListener("keydown", (e) => {
    if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
    // Typing in the page's console, or reading a write-up over it.
    if (e.target instanceof HTMLInputElement || portfolio.isReading()) return;
    if (e.code === "KeyM") toggleSound();
    else if (e.code === "KeyN") cycleSky();
    else if (e.code === "KeyV") toggleMode();
  });
  hud.onAction(() => world.interact());
  hud.onStick((x, y) => world.setStick(x, y));
  const showControlsHint = (): void =>
    hud.showHint(touch ? "Drag to look · tap to walk · joystick to move" : "Drag to look · WASD to walk · double-click to lock the mouse", 7000);

  /** Drop in from the sky (false when it does not play: reduced motion or switched off). */
  const startDrop = (): boolean => {
    if (!world.descend()) return false;
    aura.start(zoneHere()?.name ?? "District");
    document.body.classList.add("descending");
    sfx.drop(world.descentState.untilLand);
    return true;
  };

  let welcome: Welcome | null = null;
  if (wantsWelcome()) {
    // Sound on the welcome screen: with the intro if the browser allows it,
    // otherwise the title music joins in at the first click, tap or key.
    if (await sfx.tryStart()) {
      sfx.welcome(reducedMotion);
      sfx.startTheme();
    } else {
      const join = (): void => {
        window.removeEventListener("pointerdown", join);
        window.removeEventListener("keydown", join, true);
        window.setTimeout(() => welcome?.isOpen() && sfx.startTheme(), 0);
      };
      window.addEventListener("pointerdown", join);
      window.addEventListener("keydown", join, true);
    }
    welcome = createWelcome(data, {
      touch,
      reducedMotion,
      onHover: () => sfx.hover(),
      onEnter: (side) => {
        sfx.stopTheme();
        sfx.enter();
        sfx.startAmbient();
        prepareShiftSoon();
        if (side === "portfolio") {
          world.update(0, 0); // camera back at the player's eyes, for the first switch to the world
          showPortfolio();
          return;
        }
        worldSeen = true;
        // The landing names the zone and shows the controls.
        if ((dropParam() ?? !TEST_MODE) && startDrop()) return;
        showControlsHint();
        // Name the zone you stand in once the cut has cleared.
        window.setTimeout(() => {
          const zone = zoneHere();
          if (zone) hud.showToast(zone.kanji, zone.name);
        }, 500);
      },
    });
  } else {
    prepareShiftSoon();
    if (wantsPortfolio()) showPortfolio();
    else if (!(dropParam() === true && startDrop())) showControlsHint();
  }

  /** Behind the welcome screen: a slow look across the crossroads from the dojo steps, swaying between moon and sun. */
  const establishingShot = (t: number): void => {
    const cam = world.camera;
    const sway = reducedMotion ? 0 : Math.sin(t * 0.07) * 0.42;
    cam.position.set(0, 2.5 + (reducedMotion ? 0 : Math.sin(t * 0.3) * 0.05), 10.8);
    cam.rotation.set(0.1, sway, 0);
  };

  // Debug aid: ?open=index|operator|scoreboard|blades|scrolls|forge|informant|cut|directions|chests|path0..4
  const openParam = new URLSearchParams(location.search).get("open");
  if (openParam) {
    if (openParam === "index") panels.openIndex();
    else if (/^path\d$/.test(openParam)) panels.open({ kind: "path", index: Number(openParam.slice(4)) });
    else if (["operator", "scoreboard", "blades", "scrolls", "forge", "chests", "informant", "cut", "directions"].includes(openParam)) panels.open({ kind: openParam } as InteractKind);
  }

  const onResize = (): void => {
    pixel.resize(world.camera);
    if (panels.isOpen()) frameBesideDialog();
  };
  window.addEventListener("resize", onResize);
  window.visualViewport?.addEventListener("resize", onResize);
  onResize();
  // Behind the boot screen: draw the view from the sky once so the drop starts without a stall.
  world.prewarmDrop((cam) => {
    pixel.renderer.compile(world.scene, cam);
    pixel.render(world.scene, cam, 16, performance.now(), false);
  });

  if (TEST_MODE) {
    // Hooks for the browser test harness.
    (window as unknown as { __ronin: unknown }).__ronin = {
      world,
      data,
      pixel,
      panels,
      sfx,
      Sfx,
      welcome,
      daylightAt,
      kolkataHour,
      project: (x: number, y: number, z: number) => world.project(x, y, z),
    };
  }

  const debug = new URLSearchParams(location.search).has("debug");
  let last = performance.now();
  const start = last;
  let running = true;
  let toriiSeen = world.fx.toriiCount;
  let isDay = false;
  const frame = (now: number): void => {
    if (!running) return;
    const dtMs = now - last;
    last = now;
    // The portfolio page covers the world: let it rest (it resumes where it was).
    if (portfolio.isOpen()) {
      requestAnimationFrame(frame);
      return;
    }
    // The first frame can be stamped before boot finished (a long task held it up), so
    // dtMs can be negative; a negative step would wind every decaying timer back up.
    // The drop may take bigger steps than walking, so a slow frame rate does not turn it into slow motion.
    const dt = Math.min(world.descent.falling ? 0.12 : 0.05, Math.max(0, dtMs / 1000));
    const t = (now - start) / 1000;
    world.update(dt, t);
    const welcoming = welcome?.isOpen() ?? false;
    if (welcoming) establishingShot(t);
    if (aura.active) aura.update(world.descentState);
    pixel.render(world.scene, world.camera, dtMs, now, !world.descent.cameraActive);
    const daylight = world.fx.daylight;
    // Behind the welcome screen you hear the crossroads, where the camera is.
    // In portfolio mode, skip world SFX (ambient beds, one-shots) — only the music plays.
    if (!portfolio.isOpen()) {
      const ear = welcoming ? world.camera.position : world.position;
      sfx.update(ear.x, ear.z, welcoming ? Math.PI + world.camera.rotation.y : world.yaw, dt, daylight, world.fx.cat.root.position);
    }
    if (daylight > 0.5 !== isDay) {
      isDay = daylight > 0.5;
      document.body.classList.toggle("day", isDay);
    }
    if (world.fx.toriiCount !== toriiSeen) {
      toriiSeen = world.fx.toriiCount;
      sfx.torii();
    }

    // Crisp scoreboard numbers follow the board; hidden from behind or far away.
    const p = world.project(BOARD_ANCHOR.x, BOARD_ANCHOR.y, BOARD_ANCHOR.z);
    const onScreen = p.inFront && p.x > -400 && p.x < window.innerWidth + 400 && p.y > -400 && p.y < window.innerHeight + 400;
    const facing = world.position.z > BOARD_ANCHOR.z - 0.3;
    const visible = onScreen && facing && p.distance < BOARD_LABEL_RANGE && !panels.isOpen() && !welcoming;
    const lens = 62 / world.camera.fov; // grows as the inspect focus narrows the lens
    const narrow = window.innerWidth < 720;
    const scale = Math.min(narrow ? 1.5 : 3, Math.max(0.28, (13 / Math.max(1, p.distance)) * lens)) * (narrow ? 0.75 : 1);
    hud.setBoardLabel(p.x, p.y, scale, visible);

    if (!welcoming) minimap.update(world.position.x, world.position.z, world.yaw);

    // English names over the direction board's arrows when you are near it (not from inside the dojo: its wall hides the board).
    const boards = world.build.signBoards;
    const signsOn = !welcoming && !panels.isOpen() && zoneAt(world.position.x, world.position.z)?.id !== "dojo";
    for (let i = 0; i < boards.length; i++) {
      const a = boards[i].label;
      const q = world.project(a.x, a.y, a.z);
      const show = signsOn && q.inFront && q.distance < 11 && q.x > -60 && q.x < window.innerWidth + 60 && q.y > -60 && q.y < window.innerHeight + 60;
      hud.placeSignLabel(i, q.x, q.y, Math.min(1.15, Math.max(0.6, 5.5 / q.distance)), show);
    }

    if (debug && Math.floor(t) !== Math.floor(t - dt)) {
      const c = world.camera.position;
      const q = world.position;
      console.log(
        `[debug] t=${t.toFixed(1)} cam=(${c.x.toFixed(1)},${c.y.toFixed(1)},${c.z.toFixed(1)}) player=(${q.x.toFixed(1)},${q.z.toFixed(1)}) yaw=${world.yaw.toFixed(2)} pitch=${world.pitch.toFixed(2)} q=${pixel.quality} px=${pixel.pixelSize} buf=${pixel.width}x${pixel.height} calls=${pixel.renderer.info.render.calls} tris=${pixel.renderer.info.render.triangles}`,
      );
    }
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);

  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") last = performance.now();
  });

  window.addEventListener("beforeunload", () => {
    running = false;
    world.dispose();
    sfx.dispose();
    hud.dispose();
    pixel.dispose();
  });

  if (bootEl) {
    bootEl.classList.add("hide");
    window.setTimeout(() => bootEl.remove(), 600);
  }
}

boot().catch((err: unknown) => {
  console.error(err);
  const bootEl = document.getElementById("boot");
  if (bootEl) {
    bootEl.classList.add("error");
    const text = bootEl.querySelector(".boot-text");
    if (text) text.textContent = `Could not start the world. ${err instanceof Error ? err.message : String(err)}`;
  }
});
