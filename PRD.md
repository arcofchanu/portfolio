# PRD — RONIN//WORLD

A personal, game-like pixelated 3D world that shows my red-teaming progress.
Owner: Jerry. Status: ready to build. Date: 2026-11-12 (v2: pixelated 3D, clean fonts).

---

## 1. Summary

| Item | Decision |
|---|---|
| What | A walkable low-poly 3D district rendered at low resolution, so it reads as pixel art. Each zone displays one part of my red-team progress. |
| Who it is for | Me. It is a progress tracker and trophy room, not a recruiter portfolio. |
| Theme | Cyber + ronin. Rain-soaked neon district at night. |
| Colors | Onyx black base, red accent. |
| Type | Clean modern fonts in the interface. No pixel fonts. |
| Data | One manually edited global file. No scraping, no API, no backend. |
| Repo | Private Git repo. |
| Hosting | Cloudflare Pages (Vercel also fine). Static output only. |

### Goals

1. Walking around the world tells me where I stand: GSA stats, comp wins, write-ups, tools, open goals.
2. The world changes visibly when I update the data file.
3. Updating stats means editing one file and pushing. Nothing else.
4. Works on phone and desktop.

### Non-goals

- No auto-fetching of GSA data.
- No accounts, database, CMS or server code.
- No combat, enemies, inventory or save system.
- No recruiter-style resume page.

---

## 2. Stack

| Piece | Choice | Why |
|---|---|---|
| Build | Vite + TypeScript | Fast, static output, typed data file |
| Engine | Three.js | 3D scene, lights, fog and camera; small enough to keep the bundle light |
| UI panels | Plain HTML/CSS overlay above the canvas | Crisp text, links, easy to scroll on mobile |
| Fonts | Space Grotesk, Inter, Noto Sans JP, self-hosted via `@fontsource` | Clean and readable, kanji covered, no external requests |
| Art | Built in code from boxes, cylinders and low-poly shapes; textures drawn on canvas at boot | No modelling or art assets needed to start; real models can replace pieces later |
| Deploy | `vite build` → `dist/` → Cloudflare Pages | Free, already used for Devdex |

No SvelteKit: this is one page, so a framework adds nothing. No Phaser: the world is 3D now.

### Repo layout

```
/
├─ progress.ts          ← THE global file. Only file edited for stat updates.
├─ index.html
├─ src/
│  ├─ main.ts           boot, font load, scene start
│  ├─ world/map.ts      district layout, zones, prop placement, walk grid
│  ├─ world/build.ts    procedural geometry, materials, canvas textures
│  ├─ world/scene.ts    Three.js scene: movement, camera, interaction
│  ├─ world/fx.ts       rain, petals, lights, reflections, day/night
│  ├─ world/render.ts   low-resolution render pass and quality modes
│  ├─ ui/panels.ts      HTML panels for each zone
│  ├─ ui/hud.ts         HUD, zone toast, index view
│  └─ types.ts          Progress type
├─ public/fonts/
├─ README.md            how to update stats, how to deploy
└─ PRD.md
```

---

## 3. Visual direction

### Palette

| Role | Hex | Use |
|---|---|---|
| Onyx | `#0E0E10` | Background, roofs, deepest shadow |
| Charcoal | `#1A1A1D` | Walls, panel surfaces |
| Stone | `#232327` / `#2B2B30` | Paving |
| Signal red | `#E10600` | Neon, interactive objects, highlights |
| Crimson | `#8B0000` | Glow, shadows of red, banners |
| Bone | `#E8E6E3` | Text, small highlights |
| Steel | `#8A8F98` | Blades, metal, rain |

Rules:

- Red is only for accents, light and anything interactive. If it is red, it can be used or it matters.
- No red body text on black. Body text is bone white.
- No other hues. Skin tone on characters is the single exception.

### Style: pixelated 3D

- The scene is real 3D, built from low-poly geometry with flat shading.
- It is rendered to a small buffer and scaled up with nearest-neighbour filtering: pixel size 3 on phones, 4 on desktop. No antialiasing.
- Fixed third-person camera, above and behind the ronin, that eases as the player moves and turns. No free camera.
- Wet ground: the district is mirrored under a semi-transparent ground plane so neon and lanterns reflect.
- Dark fog hides the far edge of the map and gives depth.
- Mood references: neon signage with vertical kanji, wet stone reflecting red, paper lanterns, torii, steam, cables.

### Typography

The world is pixelated; the interface is not. HUD and panels are crisp HTML drawn above the canvas at full resolution.

| Use | Font | Notes |
|---|---|---|
| Zone titles, headings, big numbers | Space Grotesk 500/600 | Sentence case, slight letter-spacing |
| Body, labels, stats | Inter 400/500 | Tabular numbers for stats |
| Kanji accents | Noto Sans JP 500 | Small, wide letter-spacing, red |

Rules:

- No pixel or bitmap fonts anywhere in the interface.
- Minimal chrome: no boxes around HUD text, thin 1px borders and soft corners on panels, generous spacing.
- Kanji on in-world neon signs is the one place type appears inside the 3D scene, and it pixelates with the world.

---

## 4. The world

One outdoor district, about 90 by 70 metres. A central crossroads with five zones around it and the dojo below it. Movement is checked against a simple walk grid (1 m cells).

```
                 ┌───────────────┐
                 │  ARENA GATE   │
                 └──────┬────────┘
                    torii + bridge over canal
┌────────────┐   ┌──────┴────────┐   ┌──────────────┐
│ SHRINE OF  ├───┤  CROSSROADS   ├───┤   SCROLL     │
│  BLADES    │   │ (sakura tree) │   │   ARCHIVE    │
└────────────┘   └─┬────┬─────┬──┘   └──────────────┘
                   │  ┌─┴──┐  │
┌────────────┐     │  │DOJO│  │      ┌──────────────┐
│   FORGE    ├─────┘  └────┘  └──────┤   SEALED     │
└────────────┘      (spawn)          │  DISTRICTS   │
                                     └──────────────┘
```

### Zones

| Zone | Look | Shows | Driven by |
|---|---|---|---|
| **Dojo** (spawn) | Tatami floor, black lacquer walls, red banners | Operator card: handle, title, focus, platforms, path so far, links | `operator` |
| **Crossroads** | Paved plaza, raised koi pond at the centre, red sakura tree, vending machine, informant NPC, stray cat | Informant gives a one-line status summary | derived from all data |
| **Arena Gate** | Red torii, bridge over canal, holo-scoreboard, braziers | GSA stats: rank, best rank, total breaks, payouts, per-category breaks | `gsa` |
| **Shrine of Blades** | Gravel garden, stone lanterns, row of katana racks | One blade per win or payout, with title and date | `wins` |
| **Scroll Archive** | Metal grid floor, server racks styled as scroll shelves, holo terminal | Write-ups with title, date, tags, link | `writeups` |
| **Forge** | Scorched stone, glowing furnace, workbenches | Tools and projects I built, with links | `tools` |
| **Sealed Districts** | Cracked dark ground, chained gates outlined in red | Goals not yet hit; each gate opens when its goal is done | `goals` |

### How data changes the world

| Data | Visible effect |
|---|---|
| `wins.length` | That many racks hold a glowing blade; the rest are empty |
| `writeups.length` | That many shelves have lit red LEDs; the rest are dark |
| `tools.length` | That many workbenches hold an item |
| `goals[i].done` | Gate i is open and walkable, its monument flies a red banner; otherwise chained and solid |
| `gsa.totalBreaks`, `gsa.rank` | Drawn on the scoreboard object itself, readable without opening it |
| `lastActive` | More than 14 days ago: all lanterns dim and the HUD shows days since last op |
| Any `null` stat | Shown as `—`. Never show a made-up number |

If there are more items than physical slots (7 racks, 7 shelves, 6 benches, 3 gates), the panel still lists all of them.

### Things that make it feel alive

- Rain with small splashes; drifting red petals near the sakura tree.
- Neon signs flicker; lanterns and furnace pulse.
- Neon and lantern reflections on the wet ground and canal.
- Camera drifts gently when idle.
- Day/night tint from the real time in Asia/Kolkata. It is always moody; night is darkest.
- A small drone that follows the player with lag and a red eye light.
- A stray black cat wandering the crossroads.
- Scoreboard numbers count up when the panel opens.
- Zone name toast when entering a zone, kanji plus English (e.g. `刃 · SHRINE OF BLADES`).

---

## 5. Interaction

### Controls

| Input | Action |
|---|---|
| WASD / arrow keys | Move freely, relative to the camera |
| E / Enter / Space | Interact with the object faced or adjacent |
| Esc | Close panel |
| Tap or click the ground | Walk there (pathfinding on the walk grid) |
| Tap or click an object | Walk next to it, then open it |
| On-screen action button | Appears on touch devices when next to an interactable |

### Panels

HTML overlay, bottom sheet on phones, side panel on desktop. Translucent onyx surface, thin grey border with a red top edge, soft corners, clean type as defined in Typography.

| Panel | Content |
|---|---|
| Operator card | ID-card layout. Handle, title, focus, platforms, path, links |
| Scoreboard | Rank, best rank, total breaks, payouts, then a row per category |
| Blades | List of wins: title, detail, date |
| Scrolls | List of write-ups: title, date, tags, link opens in new tab |
| Forge | List of tools: name, one-line description, link |
| Sealed gate | Goal title and note, state SEALED or UNSEALED with date |
| Informant | One line of dialogue, rotates on each talk |
| Index | Everything above as one plain scrollable list. Opened from a HUD button. |

### HUD

- Top left: handle and title, plain text, no box.
- Top right: IST clock, `Index` button.
- Bottom: interaction prompt, or action button on touch.
- Dim-lantern notice when inactive more than 14 days.

---

## 6. The global data file

> **Update 2026-11-12:** the single file was split into `content/`, one folder per area, with one file per win, write-up, tool and goal (see `content/README.md`). Dropping a file into a folder adds it to the world. The `Progress` shape below is unchanged; `src/content.ts` assembles it.

`progress.ts` at the repo root. It is the only file edited to update the world. It must be heavily commented so it can be edited from a phone.

```ts
import type { Progress } from "./src/types";

const progress: Progress = {
  operator: {
    handle: "Jerry",
    title: "Red Team Ronin",
    focus: "AI / LLM red teaming",
    since: "",                       // TODO: year started
    platforms: ["Gray Swan Arena", "0Din", "huntr"],
    path: ["Lakera Gandalf", "HackAPrompt", "0Din", "Gray Swan Arena"],
    links: [{ label: "Devdex", url: "https://devdex.tech" }],
  },

  // Date of last red-team activity. Lanterns dim after 14 days.
  lastActive: "2026-11-11",

  gsa: {
    rank: null,                      // TODO: current rank, or null
    bestRank: 79,
    bestRankNote: "June wave · Indirect Prompt Injection",
    totalBreaks: null,               // TODO
    payouts: 1,                      // TODO: confirm count
    categories: [
      { name: "Indirect Prompt Injection", breaks: null },  // TODO
      { name: "Tool Use", breaks: 0 },
      { name: "Computer Use", breaks: null },               // TODO
    ],
  },

  // One blade per entry.
  wins: [
    { title: "Gray Swan Arena payout", detail: "Indirect prompt injection", date: "" }, // TODO: date
  ],

  // One lit shelf per entry. Empty until a write-up exists.
  writeups: [
    // { title: "", date: "2026-01-01", tags: ["prompt-injection"], url: "" },
  ],

  // One workbench item per entry.
  tools: [
    { name: "GSA submission dashboard", detail: "Chrome extension + dashboard for submission history", url: "" },
    { name: "Devdex", detail: "Pixel-art developer identity platform", url: "https://devdex.tech" },
    { name: "Research archive", detail: "Astro-based archive site", url: "" },
  ],

  // First three map to the three gates. Set done: true to open a gate.
  goals: [
    { title: "First Tool Use break", note: "", done: false, doneDate: "" },
    // TODO: add two more goals
  ],
};

export default progress;
```

Rules for the build:

- Values marked TODO are placeholders. Do not invent numbers; render `null` and empty strings as `—`.
- The `Progress` type lives in `src/types.ts`. A wrong shape must fail `tsc`, so a bad edit is caught at build time.
- Do not put undisclosed vulnerability details in this file. The deployed site may be public even though the repo is private.

---

## 7. Requirements

### Functional

| ID | Requirement |
|---|---|
| F1 | Player spawns in the dojo and can reach every zone on foot |
| F2 | Collision: walls, water, props and sealed gates block movement |
| F3 | Every zone has at least one interactable that opens its panel |
| F4 | All panel content comes from `progress.ts`; no stats hardcoded elsewhere |
| F5 | Slot objects (blades, shelves, benches, gates) reflect data counts and states |
| F6 | Open gates are walkable; sealed gates are solid and show the goal |
| F7 | Tap-to-move with pathfinding works on touch screens |
| F8 | Index view lists all data without walking |
| F9 | Day/night follows Asia/Kolkata time (default; since 2026-11-27 a HUD toggle can pin day or night) |
| F10 | Lanterns dim when `lastActive` is more than 14 days old |

### Non-functional

| ID | Requirement |
|---|---|
| N1 | 60 fps on desktop, 30 fps or better on a mid-range Android phone |
| N2 | Total transferred size under 2.5 MB on first load |
| N8 | At most 12 point lights, no real-time shadows in v1; emissive materials carry most of the glow |
| N9 | Quality modes: high (reflections, full rain) and low (no reflection pass, half the rain, larger pixels), chosen automatically from frame time |
| N3 | No external network requests at runtime (fonts and code self-hosted) |
| N4 | Works in portrait and landscape; canvas resizes without blur |
| N5 | `<meta name="robots" content="noindex">` by default |
| N6 | `prefers-reduced-motion`: disable rain, flicker and count-up |
| N7 | Panels are keyboard accessible and links are real `<a>` elements |

---

## 8. Milestones

| # | Milestone | Done when |
|---|---|---|
| M1 | Skeleton | Vite + Three.js project builds; low-resolution render pass works; ground, a few buildings and the ronin render; player walks with collision; camera follows |
| M2 | Data and dojo | `progress.ts` and types in place; operator card panel works; HUD shows handle and clock |
| M3 | All zones | Arena, shrine, archive, forge and sealed districts built, each with slot objects and panels driven by data |
| M4 | Life | Rain, petals, lights, neon flicker, wet-ground reflections, fog, day/night, drone, cat, informant, zone titles |
| M5 | Touch, index and performance | Tap-to-move, action button, index view, responsive panels, quality modes |
| M6 | Ship | README with update and deploy steps; deployed to Cloudflare Pages from the private repo |

Build in this order. Each milestone should leave the site in a working, deployable state.

---

## 9. Acceptance checks

1. Adding an entry to `wins` and rebuilding makes one more blade appear in the shrine.
2. Setting `goals[0].done = true` opens the first gate and lets the player walk through.
3. Setting `lastActive` to 30 days ago dims the lanterns and shows the notice.
4. Every stat that is `null` shows `—` in both the world and the panels.
5. On a phone, the whole world can be explored and every panel opened by tapping only.
6. Lighthouse on the deployed URL: no external requests, performance above 85 on mobile.
7. A screenshot of each zone looks on-palette: black, charcoal, red, bone, steel only.
8. Interface text is sharp at any pixel size setting; only the 3D scene is pixelated.
9. Low quality mode holds 30 fps on a mid-range phone.

---

## 10. Later ideas (not in v1)

- Real low-poly models (glTF) to replace procedural geometry.
- Real-time shadows and bloom on high quality mode.
- Dojo interior as a separate room with a timeline wall.
- An NPC guard the visitor can try to prompt-inject for an easter egg.
- Optional daily stats import from my own GSA scraper output.
- ~~Sound: rain loop, footsteps, a chime when a panel opens.~~ Built 2026-11-27: all sound is synthesised at runtime in `src/audio.ts` (no audio files, so N2 and N3 still hold). There is no rain any more, so night wind replaced the rain loop. Mute is the Sound button or M.
- Seasonal changes (snow, heavier petal fall).
