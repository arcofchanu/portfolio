/**
 * Assembles the world's data from the content/ folder: one folder per area.
 *
 *   content/dojo/operator.ts      operator card + HUD
 *   content/dojo/images/          the operator's profile picture (hologram)
 *   content/dojo/last-active.ts   lantern dimming
 *   content/arena/stats.ts        scoreboard
 *   content/shrine/*.ts           one katana per file     (wins)
 *   content/archive/*.md          one scroll per file     (write-ups, Markdown)
 *   content/archive/images/       pictures used inside write-ups
 *   content/forge/*.ts            one bench item per file (tools)
 *   content/forge/images/         pictures for the tools
 *   content/cave/*.md             one floating chest per file (links and write-ups)
 *   content/cave/images/          pictures used inside chests
 *
 * Folder entries are picked up automatically (Vite globs), listed in
 * filename order (numbers compare naturally, so 10 follows 9). Files whose
 * name starts with "_" are ignored, which is how the templates stay out.
 *
 * The singletons are imported directly, so `tsc` checks them. Folder entries
 * are checked by `tsc` through the helpers in content/define.ts (write-ups by
 * the Markdown plugin in vite.config.ts) and again here at boot, so a file
 * that slips through still fails loudly with its path in the message.
 */

import gsa from "../content/arena/stats";
import lastActive from "../content/dojo/last-active";
import operator from "../content/dojo/operator";
import type { Chest, Operator, Progress, Tool, Win, Writeup } from "./types";

type Modules = Record<string, { default?: unknown }>;

const shrine = import.meta.glob<{ default?: unknown }>("../content/shrine/*.ts", { eager: true });
const archive = import.meta.glob<{ default?: unknown }>("../content/archive/*.md", { eager: true });
/** Write-ups used to be .ts files; any left behind are reported instead of silently ignored. */
const archiveLeftovers = Object.keys(import.meta.glob("../content/archive/*.ts"));
const forge = import.meta.glob<{ default?: unknown }>("../content/forge/*.ts", { eager: true });
const cave = import.meta.glob<{ default?: unknown }>("../content/cave/*.md", { eager: true });

// Picture types accepted in the images/ folders: png, jpg, jpeg, gif, webp, avif, svg.
const forgeImages = import.meta.glob<string>("../content/forge/images/*.{png,jpg,jpeg,gif,webp,avif,svg}", { eager: true, query: "?url", import: "default" });
const archiveImages = import.meta.glob<string>("../content/archive/images/*.{png,jpg,jpeg,gif,webp,avif,svg}", { eager: true, query: "?url", import: "default" });
const caveImages = import.meta.glob<string>("../content/cave/images/*.{png,jpg,jpeg,gif,webp,avif,svg}", { eager: true, query: "?url", import: "default" });
const dojoImages = import.meta.glob<string>("../content/dojo/images/*.{png,jpg,jpeg,gif,webp,avif,svg}", { eager: true, query: "?url", import: "default" });

export class ContentError extends Error {
  constructor(file: string, problem: string) {
    super(`${file}: ${problem}`);
    this.name = "ContentError";
  }
}

const baseName = (path: string): string => path.slice(path.lastIndexOf("/") + 1);
const shown = (path: string): string => path.replace(/^(\.\.\/)+/, "");

type Shape = Record<string, "string" | "string?" | "boolean" | "string[]" | "rank?">;

function check<T>(value: unknown, shape: Shape, file: string): T {
  if (value === undefined) throw new ContentError(file, "has no `export default`. Copy the layout from _template.ts in the same folder.");
  if (value === null || typeof value !== "object" || Array.isArray(value)) throw new ContentError(file, "the default export must be an object { ... }.");
  const obj = value as Record<string, unknown>;
  // Unknown keys first: a misspelt field is the likeliest mistake, so name it.
  for (const key of Object.keys(obj)) {
    if (!(key in shape)) throw new ContentError(file, `unknown field "${key}". Allowed: ${Object.keys(shape).join(", ")}.`);
  }
  for (const [key, kind] of Object.entries(shape)) {
    const v = obj[key];
    const ok =
      kind === "string[]"
        ? Array.isArray(v) && v.every((x) => typeof x === "string")
        : kind === "string?"
          ? v === undefined || typeof v === "string"
          : kind === "rank?"
            ? v === undefined || v === null || typeof v === "string" || (typeof v === "number" && Number.isFinite(v))
            : typeof v === kind;
    if (!ok) {
      const want =
        kind === "string[]" ? 'a list of text, e.g. ["a", "b"]' : kind === "boolean" ? "true or false" : kind === "rank?" ? 'a number (79), text in quotes ("Top 100"), or null' : 'text in quotes ("" if unknown)';
      throw new ContentError(file, `"${key}" must be ${want}.`);
    }
  }
  return value as T;
}

/** Entries of one folder in filename order, templates (_*) skipped. */
function folder<T>(mods: Modules, shape: Shape, post?: (value: T, file: string) => T): T[] {
  return Object.keys(mods)
    .filter((path) => !baseName(path).startsWith("_"))
    .sort((a, b) => baseName(a).localeCompare(baseName(b), "en", { numeric: true }))
    .map((path) => {
      const value = check<T>(mods[path].default, shape, shown(path));
      return post ? post(value, shown(path)) : value;
    });
}

/** Look a picture up by file name in one of the images/ folders (case-insensitive). */
function findImage(images: Record<string, string>, name: string): string | null {
  const want = name.replace(/^(\.\/)?(content\/(forge|archive|cave|dojo)\/)?images\//, "").toLowerCase();
  for (const [path, url] of Object.entries(images)) if (baseName(path).toLowerCase() === want) return url;
  return null;
}

const isWebAddress = (s: string): boolean => /^https?:\/\//i.test(s);

/** A picture field: "" (default), a web address, or a file in one of the images/ folders. Returns the URL to load. */
function picture(value: string | undefined, images: Record<string, string>, folderName: string, file: string): string {
  const v = (value ?? "").trim();
  if (!v || isWebAddress(v)) return v;
  if (/^[a-z][a-z0-9+.-]*:/i.test(v)) throw new ContentError(file, `image must be a web address (https://…) or the name of a picture in ${folderName}.`);
  const url = findImage(images, v);
  if (!url) {
    const have = Object.keys(images).map(baseName);
    throw new ContentError(file, `image "${v}" is not in ${folderName}. ${have.length ? `Pictures there: ${have.join(", ")}.` : "That folder has no pictures yet."}`);
  }
  return url;
}

/** A tool's picture: "" (default), a web address, or a file in content/forge/images/. */
function toolImage(tool: Tool, file: string): Tool {
  return { ...tool, image: picture(tool.image, forgeImages, "content/forge/images/", file) };
}

/** The operator's profile picture: "" (default ronin), a web address, or a file in content/dojo/images/. */
function operatorImage(o: Operator): Operator {
  const file = "content/dojo/operator.ts";
  if (o.image !== undefined && typeof o.image !== "string") throw new ContentError(file, 'image must be text in quotes ("" for the default ronin).');
  return { ...o, image: picture(o.image, dojoImages, "content/dojo/images/", file) };
}

/**
 * Where a picture inside a write-up loads from: web addresses as they are,
 * file names from content/archive/images/ or content/cave/images/. Null if it cannot be shown.
 */
export function writeupImage(src: string): string | null {
  const v = src.trim();
  if (isWebAddress(v)) return v;
  if (/^[a-z][a-z0-9+.-]*:/i.test(v)) return null;
  return findImage(archiveImages, v) ?? findImage(caveImages, v);
}

/** Build the world's data. Throws a ContentError naming the file if an entry is malformed. */
export function loadContent(): Progress {
  const leftover = archiveLeftovers.find((p) => !baseName(p).startsWith("_"));
  if (leftover) throw new ContentError(shown(leftover), "write-ups are Markdown files now. Rename it to .md and copy the layout from _template.md.");
  return {
    operator: operatorImage(operator),
    lastActive,
    gsa,
    wins: folder<Win>(shrine, { title: "string", detail: "string", date: "string", rank: "rank?" }),
    writeups: folder<Writeup>(archive, { title: "string", date: "string", tags: "string[]", body: "string" }),
    tools: folder<Tool>(forge, { name: "string", detail: "string", url: "string", image: "string?" }, toolImage),
    chests: folder<Chest>(cave, { title: "string", by: "string", url: "string", date: "string", tags: "string[]", body: "string" }),
  };
}
