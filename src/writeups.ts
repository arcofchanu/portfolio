/**
 * Write-ups are Markdown files in content/archive/: a short block between
 * --- lines (title, date, tags) and the write-up itself below it. The chests in
 * content/cave/ use the same layout.
 *
 * The Vite plugin in vite.config.ts runs this on every write-up when the site
 * is built (or served by `npm run dev`), so a malformed file fails the build
 * and shows the dev error overlay, naming the file and line. Pure functions:
 * no DOM, so it runs in Node as well as the browser.
 */

import type { Chest, Writeup } from "./types";

const WRITEUP_KEYS = ["title", "date", "tags"] as const;
const CHEST_KEYS = ["title", "by", "url", "date", "tags"] as const;

export function parseWriteup(source: string, file: string): Writeup {
  const { fields, body } = split(clean(source), file, WRITEUP_KEYS, "title, date and tags");
  return { title: fields.title ?? "", date: dateOf(fields.date, file), tags: tagsOf(fields.tags), body };
}

/**
 * A chest in the cave (content/cave/*.md). Same layout as a write-up plus
 * `by` and `url`. The block may be left out: a file holding just a pasted link
 * or just a write-up works too, named after its first heading or the file.
 */
export function parseChest(source: string, file: string): Chest {
  const text = clean(source);
  let fields: Partial<Record<(typeof CHEST_KEYS)[number], string>> = {};
  let body: string;
  if (/^---[ \t]*\n/.test(text)) {
    ({ fields, body } = split(text, file, CHEST_KEYS, "title, by, url, date and tags"));
  } else {
    body = text.trim();
    const link = /^<?(https?:\/\/[^\s>]+)>?[ \t]*(?:\n|$)/i.exec(body);
    if (link) {
      fields.url = link[1];
      body = body.slice(link[0].length).trim();
    }
    const heading = /^#[ \t]+(.+?)[ \t]*(?:\n|$)/.exec(body);
    if (heading) {
      fields.title = heading[1];
      body = body.slice(heading[0].length).trim();
    }
  }
  const url = fields.url ?? "";
  if (url && !/^https?:\/\/[^\s/]+/i.test(url)) throw new Error(`${file}: url should start with https:// (or be left empty).`);
  return { title: fields.title || nameOf(file), by: fields.by ?? "", url, date: dateOf(fields.date, file), tags: tagsOf(fields.tags), body };
}

function clean(source: string): string {
  return source.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
}

/** "3-prompt-injection-notes.md" → "Prompt injection notes" */
function nameOf(file: string): string {
  const s = file
    .slice(file.lastIndexOf("/") + 1)
    .replace(/\.md$/i, "")
    .replace(/^(\d{4}-\d{2}-\d{2}|\d+)[-_ ]+/, "")
    .replace(/[-_]+/g, " ")
    .trim();
  return s.charAt(0).toUpperCase() + s.slice(1);
}

function split<K extends string>(text: string, file: string, keys: readonly K[], holds: string): { fields: Partial<Record<K, string>>; body: string } {
  // The closing --- must sit on its own line, so "---" inside a title is fine.
  const head = /^---[ \t]*\n(?:([\s\S]*?)\n)?---[ \t]*(?:\n|$)/.exec(text);
  if (!head) throw new Error(`${file}: must start with a --- block holding ${holds}. Copy the layout from _template.md.`);
  const fields: Partial<Record<K, string>> = {};
  (head[1] ?? "").split("\n").forEach((line, i) => {
    if (!line.trim() || line.trim().startsWith("#")) return;
    const kv = /^\s*([A-Za-z]+)\s*:\s*(.*)$/.exec(line);
    if (!kv) throw new Error(`${file}: line ${i + 2} should look like "title: Some title".`);
    const key = kv[1] as K;
    if (!keys.includes(key)) throw new Error(`${file}: line ${i + 2} has an unknown field "${kv[1]}". Allowed: ${keys.join(", ")}.`);
    fields[key] = unquote(kv[2].trim());
  });
  return { fields, body: text.slice(head[0].length).replace(/^\n+/, "").replace(/\s+$/, "") };
}

function dateOf(date = "", file: string): string {
  if (date && !/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error(`${file}: date should look like 2026-11-20, or be left empty.`);
  return date;
}

function tagsOf(tags = ""): string[] {
  return tags
    .replace(/^\[|\]$/g, "")
    .split(",")
    .map((t) => unquote(t.trim()))
    .filter(Boolean);
}

function unquote(s: string): string {
  return s.length >= 2 && (s[0] === '"' || s[0] === "'") && s[s.length - 1] === s[0] ? s.slice(1, -1) : s;
}
