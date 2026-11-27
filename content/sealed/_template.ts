// SEALED DISTRICTS · one file = one goal.
//
// The first three files (in filename order) are the three chained gates.
// Set  done: true  and a doneDate to open that gate and raise its banner.
// Further files still show in the Index and the informant's lines.
//
// To add a goal: copy this file into this folder, give the copy a new name
// starting with its gate number (e.g. 4-short-name.ts) and fill it in.
//
// Files whose name starts with _ (like this one) are ignored.

import { goal } from "../define";

export default goal({
  title: "",
  note: "", // one line, or ""
  done: false, // true opens the gate
  doneDate: "", // "YYYY-MM-DD" once done, else ""
});
