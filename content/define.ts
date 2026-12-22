// ============================================================================
//  Helpers for the content files. You do not need to edit this file.
//
//  Each helper just hands back what you give it, but wrapping an entry in one
//  (win({ ... }), tool({ ... }) and so on) lets the build check its shape:
//  a missing field or a misspelt key fails `npm run build` and names the line.
// ============================================================================

import type { Gsa, Operator, Tool, Win } from "../src/types";

/** content/dojo/operator.ts: the operator card in the dojo and the HUD. */
export const operator = (o: Operator): Operator => o;

/** content/dojo/last-active.ts: date of the last red-team activity (YYYY-MM-DD). */
export const lastActive = (date: string): string => date;

/** content/arena/stats.ts: the arena scoreboard. */
export const gsa = (g: Gsa): Gsa => g;

/** content/shrine/*.ts: one katana per file. */
export const win = (w: Win): Win => w;

// content/archive/ holds Markdown (.md) files instead, checked by the build. See _template.md there.

/** content/forge/*.ts: one workbench item per file. `image` is optional. */
export const tool = (t: Tool): Tool => t;

/**
 * content/sealed/ is no longer shown in the world: the cave (content/cave/,
 * Markdown files) took its place. This only keeps old goal files valid.
 */
export const goal = <T extends { title: string; note: string; done: boolean; doneDate: string }>(g: T): T => g;
