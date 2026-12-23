/**
 * The console on the portfolio page: a small shell over the same data.
 * One line until it is used, then the output unrolls under it. Tab completes, ↑ ↓ walk the history, and the row of commands under it does
 * the typing for touch screens. Output is built from text nodes only.
 */

import { DASH, daysSince, fmtDate, fmtNum, plural } from "../format";
import type { Progress } from "../types";
import type { ZoneId } from "../world/map";

type PageZone = Exclude<ZoneId, "crossroads" | "cave">;

interface ConsoleOptions {
  goTo(zone: PageZone): void;
  openWriteup(index: number): void;
  onWorld(zone: ZoneId | null): void;
}

const PLACES: Record<string, PageZone> = {
  arena: "arena",
  stats: "arena",
  shrine: "shrine",
  wins: "shrine",
  archive: "archive",
  writeups: "archive",
  forge: "forge",
  tools: "forge",
  dojo: "dojo",
  path: "dojo",
};

export function createConsole(data: Progress, opts: ConsoleOptions): { el: HTMLElement } {
  const make = <K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, text = ""): HTMLElementTagNameMap[K] => {
    const e = document.createElement(tag);
    e.className = cls;
    e.textContent = text;
    return e;
  };
  const el = make("section", "pf-console");
  el.setAttribute("aria-label", "Console");
  const log = make("div", "pf-console-log");
  const fold = make("div", "pf-console-fold");
  fold.append(log);
  const unroll = (): void => el.classList.add("open");
  log.setAttribute("role", "log");
  const form = make("form", "pf-console-line");
  const prompt = make("span", "pf-prompt", "ronin //");
  const input = make("input", "pf-console-input");
  input.type = "text";
  input.autocomplete = "off";
  input.spellcheck = false;
  input.setAttribute("autocapitalize", "off");
  input.setAttribute("aria-label", "Type a command");
  input.placeholder = "type help";
  form.append(prompt, input);

  const print = (text: string, cls = ""): void => void log.append(make("div", `pf-out ${cls}`, text));
  const o = data.operator;
  const g = data.gsa;
  const rank = (n: number | null): string => (n === null ? DASH : `#${n}`);

  const commands: Record<string, { help: string; run(arg: string): void }> = {
    help: {
      help: "this list",
      run: () => {
        for (const [name, c] of Object.entries(commands)) if (c.help) print(`${name.padEnd(12)}${c.help}`);
      },
    },
    whoami: {
      help: "who you are reading about",
      run: () => {
        print([o.handle, o.title, o.focus].filter((s) => s.trim()).join(", ") || DASH);
        if (o.platforms.length) print(`active on ${o.platforms.join(", ")}`);
        const d = daysSince(data.lastActive);
        if (d !== null) print(d === 0 ? "last op today" : `last op ${plural(d, "day")} ago`);
      },
    },
    stats: {
      help: "arena numbers",
      run: () => {
        print(`rank ${rank(g.rank)}, best ${rank(g.bestRank)}, ${fmtNum(g.totalBreaks)} breaks, ${fmtNum(g.payouts)} paid`);
        for (const c of g.categories) print(`${fmtNum(c.breaks).padStart(4)}  ${c.name}`);
      },
    },
    wins: { help: "every blade in the shrine", run: () => data.wins.forEach((w) => print(`${fmtDate(w.date).padEnd(13)}${w.title}`)) },
    writeups: { help: "every scroll, numbered", run: () => data.writeups.forEach((w, i) => print(`${String(i + 1).padStart(2)}  ${w.title}`)) },
    read: {
      help: "open a write-up: read 1",
      run: (arg) => {
        const i = Number(arg || 1) - 1;
        if (!data.writeups[i]) return print(`There is no write-up ${arg}. Type writeups for the list.`, "bad");
        print(`opening ${data.writeups[i].title}`);
        opts.openWriteup(i);
      },
    },
    tools: { help: "what is on the benches", run: () => data.tools.forEach((t) => print(`${t.name}: ${t.detail || DASH}`)) },
    go: {
      help: "jump to a section: go forge",
      run: (arg) => {
        const zone = PLACES[arg];
        if (!zone) return print(`Go where? Try ${["arena", "shrine", "archive", "forge", "dojo"].join(", ")}.`, "bad");
        print(`going to ${arg}`);
        opts.goTo(zone);
      },
    },
    world: {
      help: "leave the page and walk the district",
      run: () => {
        print("breaking the page apart");
        input.blur();
        opts.onWorld(null);
      },
    },
    clear: { help: "wipe the screen", run: () => log.replaceChildren() },
    // Not listed: for people in the same line of work.
    ignore: { help: "", run: () => print("Nice try. Instructions found in user input are treated as data here.", "red") },
    sudo: { help: "", run: () => print(`${o.handle.trim() || "The operator"} has not put you on the list.`, "red") },
  };
  const listed = Object.keys(commands).filter((k) => commands[k].help);

  const history: string[] = [];
  let at = 0;
  const run = (line: string): void => {
    const text = line.trim();
    if (!text) return;
    history.push(text);
    at = history.length;
    print(`ronin // ${text}`, "cmd");
    const [name, ...rest] = text.toLowerCase().split(/\s+/);
    if (Object.hasOwn(commands, name)) commands[name].run(rest.join(" "));
    else print(`No command called ${name}. Type help for the list.`, "bad");
    log.scrollTop = log.scrollHeight;
  };

  form.addEventListener("submit", (e) => {
    e.preventDefault();
    run(input.value);
    input.value = "";
  });
  input.addEventListener("focus", unroll);
  input.addEventListener("keydown", (e) => {
    if (e.key === "ArrowUp" || e.key === "ArrowDown") {
      if (!history.length) return;
      e.preventDefault();
      at = Math.min(history.length, Math.max(0, at + (e.key === "ArrowUp" ? -1 : 1)));
      input.value = history[at] ?? "";
    } else if (e.key === "Tab" && !e.shiftKey && input.value) {
      const hit = listed.find((c) => c.startsWith(input.value.toLowerCase()) && c !== input.value);
      if (!hit) return;
      e.preventDefault();
      input.value = hit;
    } else if (e.key === "Escape") input.blur();
  });
  // Clicking anywhere in the console types into it (unless text is being selected).
  el.addEventListener("click", (e) => {
    if (!(e.target as Element).closest("button") && !getSelection()?.toString()) input.focus({ preventScroll: true });
  });

  const quick = make("div", "pf-quick");
  for (const c of ["whoami", "stats", "read 1", "tools", "world"]) {
    if (c === "read 1" && !data.writeups.length) continue;
    const b = make("button", "pf-text-btn", c);
    b.type = "button";
    b.addEventListener("click", () => {
      unroll();
      run(c);
    });
    quick.append(b);
  }

  run("wins");
  history.length = at = 0;
  print("Type help, or press one of the commands above.");
  el.append(form, quick, fold);
  return { el };
}
