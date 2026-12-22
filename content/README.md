# content/

Everything the world shows lives here, one folder per area. To add something, drop a file in the right folder. It appears on the site after the next build, or straight away while `npm run dev` is running. To remove something, delete its file.

| Folder | Area in the world | One file is | Shows up as |
|---|---|---|---|
| `dojo/operator.ts` | Dojo (spawn) | your operator card and profile picture | the card on the dojo altar, the HUD name, the hologram on the welcome screen; each `path` step is a hanging scroll on the dojo's back wall (up to 5) |
| `dojo/last-active.ts` | whole district | the date of your last op | lanterns dim after 14 days |
| `arena/stats.ts` | Arena Gate | your Gray Swan stats | the scoreboard past the torii; each category is a banner on the arena's west poles (up to 3) |
| `shrine/` | Shrine of Blades | one win (`.ts`) | a katana on a stand (7 stands) |
| `archive/` | Scroll Archive | one write-up (`.md`) | a lit shelf with a scroll (7 shelves); the write-up is read in the scroll dialog |
| `archive/images/` | Scroll Archive | a picture used in a write-up | shown inside the write-up |
| `forge/` | Forge | one tool or project (`.ts`) | an item on a workbench with a screen showing its picture (6 benches) |
| `forge/images/` | Forge | a tool's picture | the bench screen, the tool dialog, the list thumbnail |
| `cave/` | Hidden Cave | one link or write-up (`.md`) | an enchanted chest floating in the cave (7 pedestals); it opens to show the text and a button to the link |
| `cave/images/` | Hidden Cave | a picture used in a chest | shown inside the chest |

The koi pond at the crossroads and the informant there need no files: the informant's lines are worked out from everything above.

## Adding an entry

1. Open the folder, copy its `_template` file, and rename the copy. Use a date prefix in `shrine/` and `archive/` (`2026-11-20-short-name.md`) and a number prefix in `forge/` and `cave/` (`5-short-name`).
2. Fill it in. Unknown text is `""`, unknown numbers are `null`; both show as `—`.
3. Commit and push. `npm run build` checks every file and names the file and line if something is wrong.

## Wins (`shrine/*.ts`, field `rank`)

Each blade's dialog has a Rank block. Write `rank: 79` (shown as #79), text such as `rank: "Top 100"`, or `rank: null` (shown as —). The line can also be left out.

## Write-ups (`archive/*.md`)

A write-up is a Markdown file: three lines between `---` marks, then the write-up itself. The whole thing is read inside the scroll dialog in the world; nothing opens an outside site.

```
---
title: Indirect prompt injection via tool output
date: 2026-11-20
tags: prompt-injection, tool-use
---

## Summary

Text, **bold**, *italic*, `code`, [links](https://example.com), lists, > quotes,
code blocks between ``` lines, and pictures: ![what it shows](screenshot.png)
```

Pictures: put the file in `archive/images/` and write its file name, or use a full web address.

## Chests (`cave/*.md`)

The cave is for links and write-ups worth keeping: yours, or those of people you learn from.

The quick way is a file with only a link in it. The chest is named after the file (`5-great-post.md` becomes "Great post"):

```
https://example.com/great-post
```

The full way adds a title, the author, a date, tags, and your notes or the whole write-up in Markdown:

```
---
title: A great post
by: Whoever wrote it
url: https://example.com/great-post
date: 2026-11-20
tags: agents, prompt-injection
---

Why it is worth reading, or the write-up itself.
```

Every line may be left empty. Credit the author, and link to someone else's work rather than copying it whole unless they allow it.

## Tool pictures (`forge/*.ts`, field `image`)

- `image: "my-tool.png"` – a picture you dropped into `forge/images/` (png, jpg, gif, webp, avif or svg).
- `image: "https://…"` – a picture on the web. It always shows in the dialog; on the bench screen it shows only if the host allows other sites to use it (most image hosts do), otherwise the screen keeps the default picture.
- `image: ""` or no `image` line – the default picture.

## Profile picture (`dojo/operator.ts`, field `image`)

Shown as a red hologram on the welcome screen, on the holographic ID card over the dojo altar, and on the operator card.

- `image: "me.png"` – a picture you dropped into `dojo/images/` (png, jpg, gif, webp, avif or svg). This keeps the site from loading anything from elsewhere.
- `image: "https://…"` – a picture on the web. It always shows on the welcome screen and the operator card; on the 3D ID card it shows only if the host allows other sites to use it (most image hosts do), otherwise the card keeps the default ronin.
- `image: ""` or no `image` line – the default pixel ronin.

## Rules

- Entries are listed in filename order. Numbers compare naturally, so `10-…` comes after `9-…`.
- Files starting with `_` are ignored. That is how the templates stay off the site.
- If there are more entries than stands, shelves, benches or pedestals, the extra ones still show in the area's dialog and in the Index.
- Entries marked `DUMMY` are sample data so the world looks populated. Replace or delete them.
- Do not put undisclosed vulnerability details here. The deployed site may be public even though the repo is private.
