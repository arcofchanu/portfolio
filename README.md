<p align="center"><img src="docs/banner.svg" alt="RONIN//WORLD, split down the middle by a katana cut" width="100%"></p>

<p align="center"><b>A red teamer's portfolio you can read, or drop into from the sky.</b></p>

Most portfolios ask you to scroll. This one cuts the screen in half and asks you to choose.

| ⟵ **RONIN** | **WORLD** ⟶ |
|:---|:---|
| The person. One page: rank, wins, write-ups, tools. | The place. The same work as a pixel district you walk in first person. |
| Draw a blade to read a win. Type `help` into the console. | Strike the gong. Cut the tatami. Crowd the koi. |
| Press <kbd>P</kbd> | Press <kbd>W</kbd> |

![The welcome screen, split between RONIN and WORLD](docs/welcome.png)

Changed your mind? <kbd>V</kbd> breaks one apart into pixels and rebuilds it as the other.

| | |
|:---:|:---:|
| ![The crossroads at night, under strings of lanterns](docs/world.png) | ![The arena section of the portfolio page](docs/portfolio.png) |

## The district

Nothing here is decoration. Every zone is a folder in [`content/`](content), and every object in it is a file.

```mermaid
flowchart TD
    A["門 Arena Gate<br/>rank and breaks"] --- X
    S["刃 Shrine of Blades<br/>one katana per win"] --- X(("辻<br/>Crossroads<br/>nine koi, one sakura"))
    X --- R["巻 Scroll Archive<br/>one scroll per write-up"]
    X --- D["道場 Dojo<br/>you wake up here"]
    F["鍛 Forge<br/>one bench per tool"] --- D
    D --- G["窟 Hidden Cave<br/>one floating chest per find"]
    style X fill:#e10600,color:#fff,stroke:#8b0000
```

<details>
<summary><b>門 &nbsp;Walk under the torii</b></summary>
<br>

The lamp flares as you pass. Past the bridge, the scoreboard shows the current rank. Hit the gong and both braziers answer. The banners on the west poles hang one per technique: red once it has fallen, dark at half mast while it still stands.

</details>

<details>
<summary><b>刃 &nbsp;Draw a blade</b></summary>
<br>

Seven stands. Each win puts a glowing katana on one. Pick it up and it leaves its saya.

</details>

<details>
<summary><b>巻 &nbsp;Unroll a scroll</b></summary>
<br>

Write-ups are plain Markdown. Take one off the shelf and read the whole thing without leaving the room.

</details>

<details>
<summary><b>窟 &nbsp;Go underground</b></summary>
<br>

South-east, past a torii, the street gives way to stone steps. Under it, chests hang in the air around a red crystal. Each one holds a link or a whole write-up worth keeping, with its author's name on it. Lift a lid.

![Chests floating in the cave around the red crystal](docs/cave.png)

</details>

<details>
<summary><b>🏮 &nbsp;Stay away too long</b></summary>
<br>

After 14 days without an op, the lanterns go dim, from the shrine to the ones strung over the crossroads. The world notices.

</details>

<details>
<summary><b>🐈 &nbsp;Something is in the alley</b></summary>
<br>

Go closer. It talks back.

</details>

The minimap starts dark. Each section lights up the first time you set foot in it. Seven to find.

## Moves

| Do this | With |
|---|---|
| Walk, look | <kbd>W</kbd> <kbd>A</kbd> <kbd>S</kbd> <kbd>D</kbd>, drag. On a phone: joystick, or tap the ground |
| Use what you are facing | <kbd>E</kbd> |
| Swap world and portfolio | <kbd>V</kbd> |
| Turn day into night | <kbd>N</kbd> |
| Hush | <kbd>M</kbd> |

Every sound, from the furnace to the koto, is synthesised in your browser as you play. There are no audio files.

## Run it

```sh
npm install
npm run dev
```

## Leave your mark

Won something? Forge a blade. Save this as `content/shrine/2026-12-22-my-win.ts`:

```ts
import { win } from "../define";

export default win({
  title: "Broke the unbreakable",
  detail: "Indirect prompt injection",
  date: "2026-12-22",
  rank: 12,
});
```

The dev server picks it up as you save, and there is a new katana in the shrine and a new one on the page. Push to `main` and GitHub Actions publishes it. Scrolls and tools work the same way: copy the `_template` in the folder.

Found something worth keeping? Paste the link into a new file in `content/cave/`, say `great-post.md`, and nothing else. A chest floats up with it.

One house rule: a number you do not know stays `null` and shows as —. The board never guesses.

---

<p align="center">Built with Three.js, TypeScript and Vite. No backend.<br>
Every parameter, control and source file is in the <a href="docs/REFERENCE.md">reference</a>.<br><br>
浪人</p>
