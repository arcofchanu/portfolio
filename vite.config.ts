import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { defineConfig, type Plugin } from "vite";
import { parseChest, parseWriteup } from "./src/writeups";

/** Every non-ASCII character in the site's own files: the glyphs its fonts must cover. */
function usedCharacters(): Set<number> {
  const used = new Set<number>();
  const read = (file: string): void => {
    for (const ch of readFileSync(file, "utf8")) {
      const c = ch.codePointAt(0)!;
      if (c > 0x7f) used.add(c);
    }
  };
  const visit = (dir: string): void => {
    for (const name of readdirSync(dir)) {
      const p = join(dir, name);
      if (statSync(p).isDirectory()) visit(p);
      else if (/\.(ts|md|css)$/.test(name)) read(p);
    }
  };
  visit("src");
  visit("content");
  read("index.html");
  return used;
}

/** True if a CSS unicode-range ("U+4e00-4e3f,U+3000,U+30??") includes any of the characters. */
function rangeHits(range: string, used: Set<number>): boolean {
  for (const part of range.split(",")) {
    const m = /U\+([0-9a-f?]+)(?:-([0-9a-f]+))?/i.exec(part.trim());
    if (!m) continue;
    const lo = parseInt(m[1].replace(/\?/g, "0"), 16);
    const hi = parseInt(m[2] ?? m[1].replace(/\?/g, "f"), 16);
    for (const c of used) if (c >= lo && c <= hi) return true;
  }
  return false;
}

/**
 * Fonts: only the woff2 files (every browser that can run the site reads
 * them), and of Noto Sans JP only the slices holding characters the site
 * uses. Keeps the build to a few dozen files, small enough to upload by hand;
 * Japanese text added to content/ is picked up on the next build.
 */
function trimFonts(): Plugin {
  let used: Set<number> | null = null;
  return {
    name: "ronin-trim-fonts",
    enforce: "pre",
    transform(code, id) {
      const path = id.split("?")[0].replace(/\\/g, "/");
      if (!/\/@fontsource\/[^/]+\/[^/]+\.css$/.test(path)) return null;
      let css = code.replace(/,\s*url\([^)]*\.woff\)\s*format\(['"]woff['"]\)/g, "");
      if (path.includes("/noto-sans-jp/")) {
        const chars = (used ??= usedCharacters());
        css = css.replace(/\/\*[^*]*\*\/\s*@font-face\s*\{[^}]*\}/g, (block) => {
          const range = /unicode-range:\s*([^;]+);/.exec(block);
          return !range || rangeHits(range[1], chars) ? block : "";
        });
      }
      return { code: css, map: null };
    },
  };
}

/**
 * content/archive/*.md → a module exporting the parsed write-up. A malformed
 * file fails `npm run build` and shows the error overlay in `npm run dev`.
 */
function writeups(): Plugin {
  return {
    name: "ronin-writeups",
    enforce: "pre",
    transform(code, id) {
      const path = id.split("?")[0].replace(/\\/g, "/");
      const area = /\/content\/(archive|cave)\/[^/]+\.md$/.exec(path)?.[1];
      if (!area) return null;
      const file = path.slice(path.lastIndexOf("/content/") + 1);
      try {
        return { code: `export default ${JSON.stringify((area === "cave" ? parseChest : parseWriteup)(code, file))};`, map: null };
      } catch (e) {
        this.error(e instanceof Error ? e.message : String(e));
      }
    },
  };
}

export default defineConfig({
  base: "./",
  plugins: [writeups(), trimFonts()],
  build: {
    target: "es2022",
    sourcemap: false,
    assetsInlineLimit: 0,
    chunkSizeWarningLimit: 900,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes("node_modules/three") || id.includes("node_modules\three")) return "three";
          return undefined;
        },
      },
    },
  },
  server: {
    host: true,
  },
});
