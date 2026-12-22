# Reference

The long version: every parameter, control and file. The short, friendlier one is the [README](../README.md).

A walkable, pixelated 3D district that tracks red-team progress. Built with Vite, TypeScript and Three.js. Static output, no backend, no runtime network requests (unless a tool or write-up picture points at a web address).

## Update stats

Everything the world shows lives in `content/`, one folder per area. To add something, drop a file into the right folder; to remove it, delete the file. [`content/README.md`](../content/README.md) has the details.

1. Copy the `_template` file in the area's folder, rename the copy (date or number first, since entries are listed in filename order) and fill it in. Files starting with `_` are ignored.
2. Unknown numbers stay `null`, unknown text stays `""`. Both render as `—`. Never guess a number.
3. Commit and push. GitHub Actions rebuilds and republishes the site in a couple of minutes. The build fails loudly if a file has the wrong shape (`tsc` for `.ts` files, the write-up plugin in `vite.config.ts` for `.md`), naming the file and line; the page names the file if one slips through.

| File or folder | Area | Effect |
|---|---|---|
| `content/dojo/operator.ts` | Dojo | The operator card on the altar (and its hologram), the HUD name, and one hanging scroll per `path` step on the dojo's back wall |
| `content/dojo/last-active.ts` | Everywhere | Older than 14 days: lanterns dim and the HUD shows days since last op |
| `content/arena/stats.ts` | Arena Gate | The scoreboard (rank and total breaks painted on the board), one banner per category on the arena's west poles, the gong's toast, the dojo cutting stand's bars and the operator card's arena row |
| `content/shrine/` | Shrine of Blades | One glowing blade per file (7 stands); its optional `rank` fills the blade's Rank block |
| `content/archive/` | Scroll Archive | One Markdown write-up per file, one lit shelf each (7 shelves); read in full inside the scroll dialog. Pictures go in `content/archive/images/` |
| `content/forge/` | Forge | One tool per file on the benches (6 benches), each with a screen showing its `image`: a file in `content/forge/images/`, a web address, or the default picture |
| `content/cave/` | Hidden Cave | One Markdown file per floating chest (7 pedestals): a pasted link, a write-up, or both, with `title`, `by`, `url`, `date` and `tags`. Pictures go in `content/cave/images/` |

More entries than slots still show in full in the panels and the Index. While `npm run dev` is running, a new file shows up as soon as it is saved.

## Run locally

```
npm install
npm run dev
```

Useful URL parameters while testing:

| Parameter | Effect |
|---|---|
| `?q=low` / `?q=high` | Pin a quality mode (otherwise chosen from frame time) |
| `?at=x,z,heading` | Spawn elsewhere, e.g. `?at=0,-26,3.14` for the arena |
| `?open=index` | Open a panel at boot: `index`, `operator`, `scoreboard`, `blades`, `scrolls`, `forge`, `chests`, `informant` |
| `?sky=day` / `?sky=night` / `?sky=auto` | Time of day for this visit (not remembered) |
| `?welcome=0` | Skip the welcome screen (also skipped with `?open=`; test builds show it only with `?welcome=1`) |
| `?drop=0` / `?drop=1` | Turn the drop from the sky off or on (on by default after the welcome screen; test builds need `?drop=1`; with `?welcome=0` it drops in at once) |
| `?view=portfolio` / `?view=world` | Skip the choice: open straight on the portfolio page (a good link to share), or in the world |
| `?debug` | Log camera, player and draw-call counts once a second |

## Build and deploy

```
npm run build      # typecheck + vite build → dist/
npm run preview    # serve dist/ locally
```

**GitHub Pages** (current): `.github/workflows/deploy-pages.yml` builds and publishes the site on every push to `main` (or by hand: Actions tab → *Deploy to GitHub Pages* → *Run workflow*). One-time setup in the repository: **Settings → Pages → Build and deployment → Source: GitHub Actions**. The site is then at `https://<user>.github.io/<repo>/`; asset paths are relative (`base: "./"` in vite.config.ts), so any repository name works. A build error (for example a bad content file) fails the workflow and leaves the last good version online. On a free GitHub plan, Pages needs a public repository; a private repository needs GitHub Pro or a paid organisation plan.

**GitHub Pages by hand** (no Actions): run `npm run build`, then upload everything *inside* `dist/` (`index.html`, `assets/`, `.nojekyll`, `_headers`; about 40 files) to the root of a repository through GitHub's *Add file → Upload files*, and set **Settings → Pages → Source: Deploy from a branch**, branch `main`, folder `/ (root)`. Do not upload the project folder itself: its `index.html` is the development page and shows blank on Pages. To update, build again and upload `dist/`'s contents again. The build keeps only the font files the site uses (see `trimFonts` in vite.config.ts), which is what keeps the upload under GitHub's 100-files-at-a-time limit.

Cloudflare Pages (alternative): connect the repo, set build command `npm run build` and output directory `dist`. Node 20 or newer. No environment variables are needed. `public/_headers` adds `noindex` and long cache headers for hashed assets (Cloudflare only; GitHub Pages ignores it, and the page's own `noindex` tag still applies).

## Browser check

A headless-Chrome pass that walks, collides, taps, opens every panel type, goes down into the cave and opens its chests, dims the lanterns and checks that no external requests happen. It needs a local Chrome.

```
npm run build:test      # test-mode build (adds a ?patch= data override and window.__ronin hooks)
npm run preview:test    # serve it on 127.0.0.1:4174, keep running
npm run check:browser   # in another terminal; screenshots land in .check-shots/
```

`SHARD=1/3 npm run check:browser` runs every third check, so a long run can be split up (one shard at a time on a machine short of memory).

Set `CHROME_PATH` if Chrome is not in a standard location. The hooks exist only in test-mode builds; `npm run build` does not include them.

## Controls

Every visit opens on a choice. A katana cut, the `//` of the title, splits the screen: **RONIN** (the portrait, rank, best rank and breaks) opens the portfolio page, **WORLD** (the live district, with counts of blades, scrolls, tools and chests) drops you in. Point at a half or press ← → to lean the cut toward it; click it, or press Enter, and it takes the whole screen. P and W go straight there. M (sound) and N (time of day) work here too.

It has its own sound: a drum and neon hum as it lights, a blade scrape and ring as the cut falls, a breath of air as the words slide out, blips as the numbers count up, then title music until you choose. Browsers hold sound back until the first click, tap or key; if yours does, the screen opens silent and the music joins in at that first press.

### The portfolio page

The same `content/` data on one page. Each section is a zone of the district and links to it.

| Section | What you can do |
|---|---|
| Hero | Run the pointer over the name; the portrait turns to follow it |
| Console | Type `help`. Tab completes, ↑ ↓ recall. `read 1` opens a write-up, `go forge` jumps, `world` leaves |
| Gray Swan Arena | Best and current rank on a ladder; one block per break |
| Wins | Click a blade to draw it and read the win; its rank is engraved on the steel |
| Write-ups | Filter by tag; click one to read it in full (← → for the previous and next, Esc closes) |
| Tools, path | Pictures and links; the steps so far |
| Map | Click a zone: the page breaks apart into the world and you walk there |

### The world

First person. Walk up to a blade, scroll or tool and select it to open its entry.

| Input | Action |
|---|---|
| WASD, ↑ ↓ | Walk relative to where you look |
| ← → | Turn |
| Drag on the canvas | Look around (mouse or finger) |
| Double-click (desktop) | Lock the mouse for free look; Esc releases it |
| E / Enter / Space, or click while locked | Interact with the object under the crosshair |
| Esc | Close panel |
| Tap or click ground | Walk there |
| Tap or click an object | Open it if in reach, otherwise walk over and open it |
| Joystick (touch) | Walk; the action button appears next to interactables |
| Index button | Everything as one scrollable list |
| M, or the Sound button | Sound on / off (remembered on this device) |
| N, or the time-of-day button | Cycle Auto → Day → Night (remembered on this device) |
| V, or the view button (top right) | Switch between the world and the portfolio page: the things in the world break apart into blocks of pixels (lanterns, the torii, trees and building fronts first, then the street in slabs, then the sky), and the blocks fly into place as the page's name, portrait and buttons while the page's live background fades in behind them; then the real page takes over. On the way back the page breaks into blocks that build the world, far things first. Without WebGL a simpler block scatter is used; under reduced motion, a short cross-fade. The switch plays the entering sound. The world pauses while the page is open |

Choosing the world drops you in from the sky in under two seconds: the view leaps high over the district, whips round to face the way you will land, and dives straight at a red sigil while speed lines stream in and an altitude readout counts down; it lands in a crouch with a flash, shockwave rings, dust and embers, and every fire in the district flares. Any key or click while falling hurries it; under reduced motion it is skipped. Moving closes an open dialog. Opening an item turns the view onto it, framed beside the dialog, and narrows the lens slightly until you look away or move. Selecting a katana draws it from its saya; selecting a scroll lifts it off the shelf and unrolls it; closing plays the reverse. The central stands (shrine altar, archive terminal, forge furnace and anvil) open a catalogue: every entry as a tile with its logo and title; clicking a tile opens it. An open blade, scroll or tool has Previous / Next controls, and a strip of small icons (katanas, scrolls, tool pictures) outside the dialog, along its right edge, to jump to any other entry; on phones the strip is a row above the card. A blade dialog shows its Rank block; a scroll dialog shows the whole write-up (wider, for reading); a tool dialog shows the tool's picture and an open-link control when it has a URL. Clicking an entry in the Index opens it. Dialogs are centred on screen (a low card on phones, so the animated item stays in view); the Index is a side panel. Dialogs animate: on opening the red top edge draws out from the centre like a blade leaving its saya, the dialog rises into place and its contents and icons follow one after another; closing reverses it quickly. Under reduced motion they simply appear. Zone titles appear when you enter a zone. Time of day follows the clock in India (Asia/Kolkata) by default: full day from 07:00 to 17:00 IST, night from 19:30 to 05:00, with dawn and dusk blending between; the time-of-day button (or N) pins Day or Night instead, and `?sky=day|night|auto` sets it for one visit. By day the sky is a pale haze with a red pixel sun low in the north-north-east, the light is brighter, the neon glow fades back and birds chirp on the rooftops; the HUD gets a soft dark band so it stays readable. At night the city stains the horizon crimson, thin cloud drifts over, paper lanterns rise past the skyline, mist crawls over the paving and strings of lanterns glow over the crossroads; a pixel crescent moon hangs in the north-north-west, stars twinkle, and a shooting star crosses every few seconds (still under reduced motion). The arena scoreboard numbers are crisp HTML anchored to the 3D board, so they never pixelate. The dojo is interactive: a holographic ID card turns over the altar and faces you when you read the operator card (which now carries your arena standing); a tameshigiri stand lets you cut a rolled tatami (E again cuts again) and shows breaks by technique; hanging scrolls on the back wall hold each step of your path, unroll when read, and carry a clickable timeline; dust motes drift in the lamplight. The Arena Gate is interactive too: strike the war gong (it swings, sends shockwave rings, flares both braziers and the scoreboard light, and calls out your rank), stoke either brazier for sparks, read the category banners on the west poles (red with a tally per break, or dark at half-mast while a category still has none), and walk under the torii to make its lamp flare. A raised koi pond fills the centre of the crossroads, with the sakura beside it: nine koi (kohaku, tancho, showa, ogon and others) wander the water over two red pond lamps, sakura petals (sized in metres, so they shrink and fade with distance rather than clumping into a block of pixels) land and float on the surface, and when you stand at the rim the koi crowd the near edge and face you.

The Hidden Cave (窟) lies under the south-east corner. A torii straddles the cutting where the road ends; stone steps go down four metres through a tunnel into a rock chamber, lit by crystals and a shaft of light from a hole in the roof. A chest floats over a pedestal for every file in `content/cave/`, bobbing inside a ring of light. Opening one lifts the lid and a scroll rises out; the dialog shows the author, the text and a button to the link. The crystal in the middle lists them all. The ground height comes from `groundY` in `src/world/map.ts`, which the camera, tapping and the sounds follow.

A direction board (道標) stands at the crossroads, on your right as you leave the dojo: one arrow plank per section (Arena Gate, Shrine of Blades, Scroll Archive, Forge, Hidden Cave, Dojo), each turned to point at its section and marked with its kanji, with crisp English names floating over the arrows as you approach. Read it (E) for a map of the district (every section with its kanji and English name, the one you are in lit red, you, and the board) and a row per section with its compass direction, walking distance and what waits there; **Walk there**, or clicking a section on the map, walks you to it. Moving stops the walk. A minimap (地図 · Map) sits in the bottom-right corner (on touch screens level with the joystick, with the action button between them, or above them on a phone held upright): the same district, the section you are in lit red, and you as a dot with a facing line. Its kanji start unlit and light up as you visit each section, with a count of how many you have found. Click it to open the full map, with Walk there, from anywhere.

Sound is synthesised in the browser with the Web Audio API (no audio files, nothing downloaded) and starts on your first click, tap or key press. Footsteps change with the ground (wet stone, tatami, gravel, metal grating, ash, cracked earth, the wooden bridge). Night wind runs everywhere and is muffled inside the dojo; the canal, the forge furnace, the arena braziers, the archive server racks, the vending machine and the cave each have their own sound, which pans and fades as you move and turn. Wind bells ring around the shrine, koi plip in the pond, and the cat meows when you get close. Each dialog has its own sound: a katana drawn from its saya, a scroll unrolling, an anvil clang at the forge, a creaking lid and a rising shimmer from a chest, terminal blips, scoreboard blips that climb with the count-up. Striking the gong, stoking a brazier and cutting the tatami are heard too, and so is a short koto phrase when you enter a zone.

## Layout

```
content/                  the world's data, one folder per area (see content/README.md)
content/define.ts         helpers that let the build type-check each content file
src/content.ts            gathers content/ into one Progress object, in filename order; resolves pictures
src/writeups.ts           parses write-up .md files (run by the build plugin in vite.config.ts)
src/toolImage.ts          default tool picture and the loader for the bench screens
src/audio.ts              synthesised sound: ambient beds placed in the world, footsteps, one-shots, mute
src/types.ts              Progress type
src/format.ts             dash / date helpers shared by world and panels
src/main.ts               boot, font load, loop
src/world/map.ts          zones, roads, slots, walk grid + A*
src/world/build.ts        procedural geometry, materials, canvas textures
src/world/scene.ts        movement, camera, tap-to-move, interaction
src/world/fx.ts           night sky (stars, crescent moon, shooting stars), petals, flicker, drone, cat, koi, day/night, reflections
src/world/atmosphere.ts   sky lanterns and ground mist
src/world/koi.ts          koi pond fish: vertex-coloured meshes, shader tail wiggle, school simulation
src/world/render.ts       low-resolution render pass, quality modes
src/ui/hud.ts             HUD, toast, prompt
src/ui/welcome.ts          the split welcome screen: portfolio or world (styles in welcome.css)
src/ui/portfolio.ts        the portfolio page (styles in portfolio.css)
src/ui/console.ts          the console on the portfolio page
src/ui/pixelShift.ts       the switch between the world and the page, as flying blocks
src/world/descent.ts       the drop from the sky
src/ui/districtMap.ts     the district map (SVG), shared by the direction board and the minimap
src/ui/minimap.ts         the HUD minimap
src/portrait.ts           profile picture: default pixel ronin, loader, red hologram treatment for the 3D ID card
src/ui/panels.ts          zone panels and index view
src/ui/markdown.ts        safe Markdown renderer for write-ups (DOM nodes, never innerHTML)
scripts/browser-check.cjs headless browser acceptance pass
public/_headers           Cloudflare Pages headers
```
