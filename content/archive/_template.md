---
title:
date:
tags:
---

SCROLL ARCHIVE · one file = one write-up = one lit shelf with a scroll.
The whole write-up is read inside the scroll dialog in the world.

How to add one:

1. Copy this file into this folder and rename the copy. Start the name with
   the date so the scrolls stay in order: `2026-11-20-short-name.md`.
2. Fill in the three lines between the --- marks:
   - `title: My write-up title`
   - `date: 2026-11-20` (or leave it empty)
   - `tags: prompt-injection, tool-use` (comma separated, or empty)
3. Replace everything below the second --- with the write-up itself.

You can write in Markdown:

## A heading

A paragraph. **Bold**, *italic*, `inline code` and [a link](https://example.com).

- a bullet
- another bullet

> a quote

```
a code block: payloads, prompts, logs
```

![a picture](my-screenshot.png)

Pictures: put the file in content/archive/images/ and write its file name,
as above, or use a full web address (https://…).

Files whose name starts with _ (like this one) are ignored. Do not publish
undisclosed vulnerability details: the site may be public.
