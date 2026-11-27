// SHRINE OF BLADES · one file = one win = one katana on a stand.
//
// To add a win: copy this file into this folder, give the copy a new name
// and fill it in. The site picks it up on the next build (or straight away
// while `npm run dev` is running). Delete a file to remove its blade.
//
// Order: files are shown in filename order, so start the name with the date,
// e.g. 2026-11-20-short-name.ts. The first 7 files get a stand; every file
// is listed in the shrine dialog and the Index.
//
// Files whose name starts with _ (like this one) are ignored.

import { win } from "../define";

export default win({
  title: "",
  detail: "", // one line, or ""
  date: "", // "YYYY-MM-DD", or ""
  rank: null, // rank this win earned: a number like 79 (shown as #79), text like "Top 100", or null
});
