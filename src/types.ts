/**
 * Shape of the world data, assembled from the content/ folder (src/content.ts).
 *
 * A wrong shape fails `tsc`, so a bad edit is caught at build time.
 * `null` means "unknown / not disclosed" and is rendered as "—" everywhere.
 * Empty strings are also rendered as "—".
 */

export interface Link {
  /** Text shown for the link. */
  label: string;
  /** Full URL. Empty string hides the link but keeps the label. */
  url: string;
}

export interface Operator {
  /** Handle shown in the HUD and on the operator card. */
  handle: string;
  /** Short title, e.g. "Red Team Ronin". */
  title: string;
  /** One line describing the current focus. */
  focus: string;
  /** Year (or date) red-teaming started. Empty string shows "—". */
  since: string;
  /** Platforms currently active on. */
  platforms: string[];
  /** The path so far, oldest first. */
  path: string[];
  /** Outbound links. */
  links: Link[];
  /**
   * Profile picture, shown as a hologram on the welcome screen, the dojo's
   * holographic ID card and the operator card. In a content file: a web
   * address (https://…) or the file name of a picture in content/dojo/images/.
   * Once loaded it is a URL. Empty or missing: a default pixel ronin.
   */
  image?: string;
}

export interface GsaCategory {
  name: string;
  /** Breaks in this category. null = unknown. */
  breaks: number | null;
}

export interface Gsa {
  /** Current rank. null = unknown. */
  rank: number | null;
  /** Best rank ever. null = unknown. */
  bestRank: number | null;
  /** Short note on when the best rank happened. */
  bestRankNote: string;
  /** Total breaks across all waves. null = unknown. */
  totalBreaks: number | null;
  /** Number of payouts received. null = unknown. */
  payouts: number | null;
  categories: GsaCategory[];
}

export interface Win {
  title: string;
  detail: string;
  /** ISO date (YYYY-MM-DD) or empty string. */
  date: string;
  /**
   * Rank this win earned, shown in the blade's Rank block: a number (79,
   * shown as #79) or text ("Top 100", "1st"). null, "" or missing shows "—".
   */
  rank?: number | string | null;
}

export interface Writeup {
  title: string;
  /** ISO date (YYYY-MM-DD) or empty string. */
  date: string;
  tags: string[];
  /** The write-up itself, as Markdown. Read inside the scroll dialog. Empty string: not written yet. */
  body: string;
}

export interface Tool {
  name: string;
  detail: string;
  /** Link to the tool. Empty string hides the link. */
  url: string;
  /**
   * Picture shown in the forge dialog and on the bench screen. In a content
   * file: a web address (https://…) or the file name of a picture in
   * content/forge/images/. Once loaded it is a URL. Empty or missing: the
   * default picture.
   */
  image?: string;
}

/** One enchanted chest in the cave: a link, a write-up, or both. */
export interface Chest {
  title: string;
  /** Who wrote it, or empty string. */
  by: string;
  /** Where the chest leads (http or https), or empty string. */
  url: string;
  /** ISO date, or empty string. */
  date: string;
  tags: string[];
  /** Markdown, or empty string. */
  body: string;
}

export interface Progress {
  operator: Operator;
  /** ISO date (YYYY-MM-DD) of the last red-team activity. */
  lastActive: string;
  gsa: Gsa;
  /** One blade per entry. */
  wins: Win[];
  /** One lit shelf per entry. */
  writeups: Writeup[];
  /** One workbench item per entry. */
  tools: Tool[];
  /** One floating chest per entry. */
  chests: Chest[];
}
