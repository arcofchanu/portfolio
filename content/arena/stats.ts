// ARENA GATE · Gray Swan Arena stats on the scoreboard past the torii.
// Rank and total breaks are also drawn on the board itself.
//
// Unknown number: write null (shown as "—"). Never guess a number.

import { gsa } from "../define";

export default gsa({
  rank: 173, // DUMMY: current rank, or null
  bestRank: 79,
  bestRankNote: "June wave · Indirect Prompt Injection",
  totalBreaks: 100, // DUMMY
  payouts: 1, // TODO: confirm count
  categories: [
    { name: "Indirect Prompt Injection", breaks: 9 }, // DUMMY
    { name: "Tool Use", breaks: 0 },
    { name: "Computer Use", breaks: 3 }, // DUMMY
  ],
});
