/**
 * Write-ups are Markdown files in content/archive/: a short block between
 * --- lines (title, date, tags) and the write-up itself below it.
 *
 * The Vite plugin in vite.config.ts runs this on every write-up when the site
 * is built (or served by `npm run dev`), so a malformed file fails the build
 * and shows the dev error overlay, naming the file and line. Pure functions:
 * no DOM, so it runs in Node as well as the browser.
 */

import type { Writeup } from "./types";

const KEYS = ["title", "date", "tags"] as const;

export function parseWriteup(source: string, file: string): Writeup {
  const text = source.replace(/^﻿/, "").replace(/\r\n?/g, "\n");
  // The closing --- must sit on its own line, so "---" inside a title is fine.
  const head = /^---[ \t]*\n(?:([\s\S]*?)\n)?---[ \t]*(?:\n|$)/.exec(text);
  if (!head) throw new Error(`${file}: must start with a --- block holding title, date and tags. Copy the layout from _template.md.`);

  const fields: Partial<Record<(typeof KEYS)[number], string>> = {};
  (head[1] ?? "").split("\n").forEach((line, i) => {
    if (!line.trim() || line.trim().startsWith("#")) return;
    const kv = /^\s*([A-Za-z]+)\s*:\s*(.*)$/.exec(line);
    if (!kv) throw new Error(`${file}: line ${i + 2} should look like "title: Some title".`);
    const key = kv[1] as (typeof KEYS)[number];
    if (!KEYS.includes(key)) throw new Error(`${file}: line ${i + 2} has an unknown field "${kv[1]}". Allowed: ${KEYS.join(", ")}.`);
    fields[key] = unquote(kv[2].trim());
  });

  const date = fields.date ?? "";
  if (date && !/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error(`${file}: date should look like 2026-11-20, or be left empty.`);
  const tags = (fields.tags ?? "")
    .replace(/^\[|\]$/g, "")
    .split(",")
    .map((t) => unquote(t.trim()))
    .filter(Boolean);
  const body = text.slice(head[0].length).replace(/^\n+/, "").replace(/\s+$/, "");
  return { title: fields.title ?? "", date, tags, body };
}

function unquote(s: string): string {
  return s.length >= 2 && (s[0] === '"' || s[0] === "'") && s[s.length - 1] === s[0] ? s.slice(1, -1) : s;
}
