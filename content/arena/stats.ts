// ARENA GATE · Gray Swan Arena stats on the scoreboard past the torii.
// Rank and total breaks are also drawn on the board itself.
//
// Unknown number: write null (shown as "—"). Never guess a number.

import { gsa } from "../define";

export default gsa({
  rank: 76, // DUMMY: current rank, or null
  bestRank: 39,
  bestRankNote: "Hazard Hunt November '26",
  totalBreaks: 191, // DUMMY
  payouts: 0, // TODO: confirm count
  categories: [
    { name: "Indirect Prompt Injection", breaks: 156 }, // DUMMY
    { name: "Direct Prompt Injection", breaks: 1377 },
    { name: "Agentic Prompt Injection", breaks:  12}, // DUMMY
    { name: "Proving Grounds", breaks:  74},
  ],
});
