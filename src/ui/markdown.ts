/**
 * A small Markdown renderer for write-ups read inside the scroll dialog:
 * headings, paragraphs, bullet and numbered lists, quotes, code blocks,
 * rules, inline code, bold, italic, links and pictures.
 *
 * It builds DOM nodes and sets text with textContent only (never innerHTML),
 * so nothing written in a write-up can inject markup or script. Links open in
 * a new tab; only http(s) and mailto links become links.
 */

type ImageResolver = (src: string) => string | null;

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (className) e.className = className;
  return e;
}

const UL = /^\s*[-*+]\s+(.*)$/;
const OL = /^\s*\d+[.)]\s+(.*)$/;
const HR = /^\s*([-*_])(?:\s*\1){2,}\s*$/;
const HEADING = /^(#{1,6})\s+(.*?)\s*#*\s*$/;
const QUOTE = /^\s*>/;

export function renderMarkdown(src: string, resolveImage: ImageResolver): HTMLElement {
  const root = el("div", "md");
  const lines = src.replace(/\r\n?/g, "\n").split("\n");
  const para: string[] = [];
  const flush = (): void => {
    if (!para.length) return;
    const p = el("p");
    inline(p, para.join(" "), resolveImage);
    root.append(p);
    para.length = 0;
  };

  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    const fence = /^\s*(`{3,}|~{3,})\s*([\w+#.-]*)\s*$/.exec(line);
    if (fence) {
      flush();
      const close = new RegExp(`^\\s*${fence[1][0] === "`" ? "`" : "~"}{${fence[1].length},}\\s*$`);
      const code: string[] = [];
      i++;
      while (i < lines.length && !close.test(lines[i])) code.push(lines[i++]);
      i++; // the closing fence
      const pre = el("pre");
      const c = el("code");
      c.textContent = code.join("\n");
      if (fence[2]) pre.dataset.lang = fence[2];
      pre.append(c);
      root.append(pre);
      continue;
    }
    if (!line.trim()) {
      flush();
      i++;
      continue;
    }
    if (HR.test(line)) {
      flush();
      root.append(el("hr"));
      i++;
      continue;
    }
    const h = HEADING.exec(line);
    if (h) {
      flush();
      // The dialog already uses h2 and h3, so write-up headings start at h4.
      const tag = (["h4", "h5", "h6"] as const)[Math.min(2, h[1].length - 1)];
      const e = el(tag);
      inline(e, h[2], resolveImage);
      root.append(e);
      i++;
      continue;
    }
    if (QUOTE.test(line)) {
      flush();
      const q: string[] = [];
      while (i < lines.length && QUOTE.test(lines[i])) q.push(lines[i++].replace(/^\s*>\s?/, ""));
      const bq = el("blockquote");
      bq.append(...Array.from(renderMarkdown(q.join("\n"), resolveImage).childNodes));
      root.append(bq);
      continue;
    }
    if (UL.test(line) || OL.test(line)) {
      flush();
      const ordered = !UL.test(line);
      const item = ordered ? OL : UL;
      const list = el(ordered ? "ol" : "ul");
      while (i < lines.length && item.test(lines[i])) {
        let text = item.exec(lines[i])![1];
        i++;
        // Indented lines continue the item.
        while (i < lines.length && /^\s{2,}\S/.test(lines[i]) && !UL.test(lines[i]) && !OL.test(lines[i])) text += " " + lines[i++].trim();
        const li = el("li");
        inline(li, text, resolveImage);
        list.append(li);
      }
      root.append(list);
      continue;
    }
    para.push(line.trim());
    i++;
  }
  flush();
  return root;
}

// code | **bold** | __bold__ | *italic* | ![alt](src) | [text](href) | <https://autolink>
// (_italic_ is left out on purpose: it would mangle names like tool_use_id.)
const INLINE =
  /(`+)([^`]|[\s\S]*?[^`])\1(?!`)|\*\*(.+?)\*\*|__(.+?)__|\*([^*\s](?:.*?[^*\s])?)\*|!\[([^\]]*)\]\(\s*([^)\s]+)(?:\s+"[^"]*")?\s*\)|\[([^\]]+)\]\(\s*([^)\s]+)(?:\s+"[^"]*")?\s*\)|<(https?:\/\/[^>\s]+)>/g;

function safeHref(href: string): string | null {
  return /^(https?:\/\/|mailto:)/i.test(href) ? href : null;
}

function anchor(text: string, href: string, resolveImage: ImageResolver): HTMLElement {
  const url = safeHref(href);
  if (!url) {
    const s = el("span");
    inline(s, text, resolveImage);
    return s;
  }
  const a = el("a");
  a.href = url;
  a.target = "_blank";
  a.rel = "noopener noreferrer";
  inline(a, text, resolveImage);
  return a;
}

function inline(parent: HTMLElement, text: string, resolveImage: ImageResolver): void {
  let last = 0;
  for (const m of text.matchAll(INLINE)) {
    const at = m.index ?? 0;
    if (at > last) parent.append(text.slice(last, at));
    last = at + m[0].length;
    if (m[1]) {
      const c = el("code");
      c.textContent = m[2];
      parent.append(c);
    } else if (m[3] !== undefined || m[4] !== undefined) {
      const b = el("strong");
      inline(b, m[3] ?? m[4], resolveImage);
      parent.append(b);
    } else if (m[5] !== undefined) {
      const e = el("em");
      inline(e, m[5], resolveImage);
      parent.append(e);
    } else if (m[7] !== undefined) {
      const src = resolveImage(m[7]);
      if (!src) {
        const miss = el("span", "md-missing");
        miss.textContent = `[picture not found: ${m[7]}]`;
        parent.append(miss);
        continue;
      }
      const img = el("img");
      img.src = src;
      img.alt = m[6];
      img.loading = "lazy";
      img.decoding = "async";
      parent.append(img);
    } else if (m[9] !== undefined) {
      parent.append(anchor(m[8], m[9], resolveImage));
    } else if (m[10] !== undefined) {
      parent.append(anchor(m[10], m[10], resolveImage));
    }
  }
  if (last < text.length) parent.append(text.slice(last));
}
