// Card products the agent can recognize, the user's wallet, and the reward rules it is allowed to use.
//
// HARD RULE: this file contains NO reward rates. Every rate the agent uses is a SourcedRule in the store,
// and a SourcedRule only exists if it was (a) read from the issuer's own page in a Notte browser
// (`npm run rules`), or (b) extracted from an official email the user forwarded and then approved.
// Each rule keeps the exact sentence it came from. A card with no sourced rule is never given a number.
import { read } from "../store";

export type Category = "grocery" | "dining" | "gas" | "drugstore" | "travel" | "wholesale" | "bakery" | "discount_store" | "online" | "other";
export const CATEGORIES: Category[] = ["grocery", "dining", "gas", "drugstore", "travel", "wholesale", "bakery", "discount_store", "online", "other"];

export type Card = {
  id: string;
  name: string;
  /** cash = cash back in %. points = loyalty points: there is no official dollar value per point, so these are not ranked. */
  kind: "cash" | "points";
  /** The issuer's own pages that state this card's earn rates. */
  rulesUrls: string[];
  note?: string;
};

/** One earn rate, with where it came from. "all" = the card's rate on every other purchase. */
export type SourcedRule = {
  id: string;
  cardId: string;
  categories: (Category | "all")[];
  pct: number;
  /** Set for limited-time rates such as a quarterly 5% category (YYYY-MM-DD, inclusive). */
  start?: string;
  end?: string;
  /** The rate's conditions as worded by the issuer. */
  label: string;
  /** Issuer URL, or "email you forwarded on <date>". */
  source: string;
  /** Exact sentence from the source that states this rate. */
  quote: string;
  fetchedAt: string;
  approvedBy?: string;
  /** Limit on this rate, as the issuer's app shows it: cash back earned so far against the maximum for the period. */
  cap?: { earnedUsd: number; maxUsd: number; asOf: string; quote: string; source?: string };
  /** false when the source says the period still has to be activated. Such a rule is not used. */
  activated?: boolean;
};
export const capReached = (r: SourcedRule) => Boolean(r.cap && r.cap.earnedUsd >= r.cap.maxUsd);

const CHASE_5 = "https://www.chase.com/personal/credit-cards/freedom/freedomfive";

export const cards: Card[] = [
  { id: "discover-it", name: "Discover it", kind: "cash", rulesUrls: ["https://www.discover.com/credit-cards/cash-back/cashback-calendar.html", "https://www.discover.com/credit-cards/cash-back/it-card.html"] },
  { id: "chase-freedom-unlimited", name: "Chase Freedom Unlimited", kind: "cash", rulesUrls: ["https://creditcards.chase.com/cash-back-credit-cards/freedom/unlimited"] },
  { id: "chase-freedom-flex", name: "Chase Freedom Flex", kind: "cash", rulesUrls: [CHASE_5, "https://creditcards.chase.com/cash-back-credit-cards/freedom/flex"] },
  { id: "amex-hilton", name: "Amex Hilton Honors", kind: "points", rulesUrls: [] },
  { id: "chase-ihg", name: "Chase IHG Premier", kind: "points", rulesUrls: [] },
  { id: "chase-ihg-traveler", name: "Chase IHG Traveler", kind: "points", rulesUrls: [] },
  { id: "chase-freedom", name: "Chase Freedom", kind: "cash", rulesUrls: [CHASE_5] },
  { id: "chase-sapphire-preferred", name: "Chase Sapphire Preferred", kind: "points", rulesUrls: [] },
  { id: "bilt", name: "Bilt Mastercard", kind: "points", rulesUrls: [] },
  { id: "apple-card", name: "Apple Card", kind: "cash", rulesUrls: ["https://www.apple.com/apple-card/"] },
  { id: "capital-one-quicksilver", name: "Capital One Quicksilver", kind: "cash", rulesUrls: ["https://www.capitalone.com/credit-cards/quicksilver/"] },
  { id: "capital-one-savorone", name: "Capital One SavorOne", kind: "cash", rulesUrls: ["https://www.capitalone.com/credit-cards/savor/"] },
  { id: "capital-one-venture", name: "Capital One Venture", kind: "points", rulesUrls: [] },
  { id: "amex-hilton-surpass", name: "Amex Hilton Honors Surpass", kind: "points", rulesUrls: [] },
];

/** Cards the user actually holds. Set by the wallet import; until then, the first three demo cards. */
export function walletCards(): Card[] {
  const saved = read().wallet;
  // Saved entries are snapshots; always use the catalog's current entry for known products.
  return saved?.length ? saved.map((c) => cards.find((k) => k.id === c.id) ?? { ...c, rulesUrls: c.rulesUrls ?? [] }) : cards.slice(0, 3);
}

/** A card recognized by name that is not in the catalog. It has no rules until one is sourced. */
export const unknownCard = (name: string): Card => ({
  id: `custom-${name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`,
  name,
  kind: "cash",
  rulesUrls: [],
  note: "No verified reward rules yet. Forward an official email from the issuer to add them.",
});

export function findCard(name: string): Card | undefined {
  const n = name.toLowerCase();
  const exact = cards.find((c) => c.id === n || c.name.toLowerCase() === n);
  if (exact) return exact;
  const custom = (read().wallet ?? []).find((c) => c.name.toLowerCase() === n);
  if (custom) return { ...custom, rulesUrls: custom.rulesUrls ?? [] };
  return cards.find((c) => n.includes(c.name.toLowerCase()) || c.name.toLowerCase().includes(n));
}

const today = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Los_Angeles" }); // YYYY-MM-DD

export const rulesOf = (card: Card): SourcedRule[] => (read().rules ?? []).filter((r) => r.cardId === card.id);
export const hasRules = (card: Card) => rulesOf(card).length > 0;

/** The sourced rule that applies to this card and category today, or undefined if there is none. */
export function ruleFor(card: Card, category: Category, opts: { ignoreCap?: boolean } = {}): SourcedRule | undefined {
  const t = today();
  // A rate whose cap is used up, or that still needs activating, no longer applies: fall back to the next rule.
  const active = rulesOf(card).filter((r) => (!r.start || r.start <= t) && (!r.end || t <= r.end) && (opts.ignoreCap || !capReached(r)) && r.activated !== false);
  const top = (rs: SourcedRule[]) => rs.sort((a, b) => b.pct - a.pct)[0];
  const specific = top(active.filter((r) => r.categories.includes(category)));
  const base = top(active.filter((r) => r.categories.includes("all")));
  return specific && (!base || specific.pct >= base.pct) ? specific : base;
}

/** % back from sourced rules only. 0 means "no verified rule", never an assumption. */
export const rateFor = (card: Card, category: Category, opts: { ignoreCap?: boolean } = {}) => ruleFor(card, category, opts)?.pct ?? 0;
