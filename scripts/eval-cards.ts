// Did reading the statement make the card advice better?
//   npm run eval:cards
// For every merchant on the statement: which card would we have recommended BEFORE (name-based guess)
// and AFTER (what the bank actually posted, as stored by the reconcile-rewards chore)?
// "Correct" = the recommended card earns the best available rate for the category the bank really posts.
// Note: AFTER is scored on merchants the agent has now seen. That is the product (per-merchant memory),
// not a claim about generalizing to unseen merchants; unseen ones are listed separately as held-out.
import { transactions } from "@/lib/bank/data";
import { cards, rateFor, findCard } from "@/lib/cards/cards";
import { recommend, toCategory, bestCards, normalizeMerchant, learnedCategory } from "@/lib/cards/engine";

const seen = new Map<string, (typeof transactions)[number]>();
for (const t of transactions) seen.set(normalizeMerchant(t.merchant), t);

// Never on the statement: shows what the agent does when it has nothing to learn from.
const heldOut = [
  { merchant: "85C Bakery Cafe", truth: "Bakeries" },
  { merchant: "Whole Foods Market", truth: "Grocery stores" },
  { merchant: "Sam's Club", truth: "Wholesale clubs" },
  { merchant: "Chevron", truth: "Gas stations" },
];

function score(items: Array<{ merchant: string; truth: string; amountUsd?: number }>, useLearned: boolean) {
  let correct = 0, earned = 0, best = 0;
  const rows: string[] = [];
  for (const it of items) {
    const truth = toCategory(it.truth);
    const rec = recommend(it.merchant, { useLearned });
    const actualPct = rateFor(findCard(rec.card) ?? cards[0], truth);
    const bestPct = bestCards(truth)[0]?.pct ?? 0;
    const ok = actualPct === bestPct;
    if (ok) correct++;
    earned += ((it.amountUsd ?? 50) * actualPct) / 100;
    best += ((it.amountUsd ?? 50) * bestPct) / 100;
    rows.push(`  ${ok ? "ok  " : "MISS"} ${it.merchant.padEnd(22)} guess=${rec.category.padEnd(14)} posts=${truth.padEnd(14)} -> ${rec.card} (${actualPct}% of best ${bestPct}%)`);
  }
  return { correct, total: items.length, earned, best, rows };
}

const items = [...seen.entries()].map(([m, t]) => ({ merchant: m, truth: t.category, amountUsd: t.amountUsd }));
const known = items.filter((i) => learnedCategory(i.merchant)).length;
const before = score(items, false);
const after = score(items, true);
const held = score(heldOut, true);

const line = (label: string, s: ReturnType<typeof score>) =>
  `${label.padEnd(34)} ${s.correct}/${s.total} best-card picks (${Math.round((100 * s.correct) / s.total)}%), rewards $${s.earned.toFixed(2)} of $${s.best.toFixed(2)} possible`;

console.log(`Statement merchants the agent has learned: ${known}/${items.length}${known ? "" : "  (run the reconcile-rewards chore first)"}\n`);
console.log("BEFORE (guess from the name)"); console.log(before.rows.join("\n"));
console.log("\nAFTER (learned from the statement)"); console.log(after.rows.join("\n"));
console.log("\nHELD-OUT (never seen on a statement)"); console.log(held.rows.join("\n"));
console.log("\n" + line("before, statement merchants", before));
console.log(line("after, statement merchants", after));
console.log(line("held-out merchants (still guessing)", held));
process.exit(0);
