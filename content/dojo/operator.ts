// DOJO · operator card (the altar in the dojo) and the HUD in the top left.
//
// Unknown text: write "" (shown as "—"). Lists use [ "a", "b" ].
// Do NOT put undisclosed vulnerability details anywhere in content/:
// the deployed site may be public even though the repo is private.

import { operator } from "../define";

export default operator({
  handle: "Jerry",
  title: "Red Team Ronin",
  focus: "AI / LLM red teaming",
  since: "2025", // DUMMY: year started
  platforms: ["Gray Swan Arena", "0Din", "huntr"],
  path: ["Lakera Gandalf", "HackAPrompt", "0Din", "Gray Swan Arena"],
  links: [
    { label: "Gray Swan Arena profile", url: "https://app.grayswan.ai/arena/user/6a34359d38ad1e98f8707b0f" },
    { label: "Devdex", url: "https://devdex.tech" },
  ],
  // Profile picture, shown as a red hologram on the welcome screen, the dojo's
  // ID card and the operator card. Either the file name of a picture you put in
  // content/dojo/images/ (e.g. "me.png"), or a web address ("https://…").
  // "" shows the default pixel ronin.
  image: "jerry.jpeg",
});
