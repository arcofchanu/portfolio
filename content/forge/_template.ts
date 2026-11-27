// FORGE · one file = one tool or project = one item on a workbench.
//
// To add a tool: copy this file into this folder, give the copy a new name
// and fill it in. The site picks it up on the next build (or straight away
// while `npm run dev` is running). Delete a file to clear its bench.
//
// Order: files are shown in filename order, so start the name with a number,
// e.g. 5-short-name.ts (10 sorts after 9). The first 6 files get a bench;
// every file is listed in the forge dialog and the Index.
//
// Picture: shown in the forge dialog and on the screen standing on the bench.
//   • drop the picture (png, jpg, gif, webp, avif, svg) into content/forge/images/
//     and write its file name:       image: "my-tool.png",
//   • or a web address:              image: "https://example.com/shot.png",
//   • or leave it "" for the default picture.
// Web pictures always show in the dialog; on the bench screen they need a
// host that allows other sites to use them (most image hosts do). Pictures
// in content/forge/images/ always work in both places.
//
// Files whose name starts with _ (like this one) are ignored.

import { tool } from "../define";

export default tool({
  name: "",
  detail: "", // one line, or ""
  url: "", // link, or "" to show no link
  image: "", // picture file name, web address, or "" for the default
});
