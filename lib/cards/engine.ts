// "Which card should I use at X?" and "what did the statement teach us?"
//
// recommend(): category = what the bank actually posted for this merchant if we have seen it,
// otherwise a naive guess from the merchant's name. Then pick the card with the best rate.
// reconcile(): compare posted transactions against the guess. Every mismatch becomes a learned
// merchant -> category fact, so the next recommendation is based on how the bank really codes it.
import { walletCards, rateFor, findCard, ruleFor, rulesOf, capReached, hasRules, CATEGORIES, type Card, type Category, type SourcedRule } from "./cards";
import fs from "node:fs";
import path from "node:path";
import { config } from "../config";
import { read, update, now, id, type Proposal, type Audit } from "../store";

/** The agent's notes in plain Markdown, so a human can read exactly what it believes and why. Rewritten on every change. */
export function writeMemory() {
  const db = read();
  const facts = db.merchantFacts ?? [];
  const lines = [
    "# Swipewise memory",
    "",
    "What I believe about how your bank codes each merchant. Every line rests on a statement row.",
    "Lines marked APPROVED changed my earlier belief and were approved by you. Lines marked CONFIRMED matched my guess.",
    "",
    "## Merchants",
    ...facts.map((f) => `- **${f.merchant}** = ${f.category.replace("_", " ")} · ${f.approvedBy ? `APPROVED by ${f.approvedBy}` : f.autoRecorded ? "RECORDED (differs from my guess, but the best card is the same, so I did not ask)" : "CONFIRMED"} · ${f.at.slice(0, 10)}\n  - Evidence: ${f.evidence ?? "posted statement"}`),
    "",
    "## Reward rules (official sources only)",
    ...(db.rules ?? []).map((r) => `- **${r.cardId}**: ${r.pct}% on ${r.label}${r.end ? ` · ${r.start} to ${r.end}` : ""}\n  - Quote: "${r.quote}"\n  - Source: ${r.source} (read ${r.fetchedAt.slice(0, 10)})${r.approvedBy ? ` · approved by ${r.approvedBy}` : ""}`),
    "",
    "## Checks (cash back I predicted vs what was credited, new transactions only)",
    ...(db.audits ?? []).map((a) => `- ${a.month} · checked ${a.at.slice(0, 16).replace("T", " ")} · predicted $${a.predictedUsd.toFixed(2)}, credited $${a.creditedUsd.toFixed(2)}, gap $${a.gapUsd.toFixed(2)}${a.lines.map((l) => `\n  - $${l.gapUsd.toFixed(2)} ${l.merchant}: ${l.cause}. Evidence: ${l.evidence}`).join("")}`),
    "",
    "## Waiting for your decision",
    ...((db.proposals ?? []).filter((p) => p.status === "pending").map((p) => `- ${p.display}: "${p.fromCategory}" -> "${p.toCategory}"\n  - Evidence: ${p.evidence}`)),
    "",
    "## Rejected (not applied)",
    ...((db.proposals ?? []).filter((p) => p.status === "rejected").map((p) => `- ${p.display}: "${p.fromCategory}" -> "${p.toCategory}" · rejected by ${p.decidedBy}`)),
    "",
  ];
  fs.mkdirSync(path.resolve(config.dataDir), { recursive: true });
  fs.writeFileSync(path.resolve(config.dataDir, "memory.md"), lines.join("\n"));
}

export const normalizeMerchant = (raw: string) =>
  raw
    .toLowerCase()
    .replace(/&amp;/g, "&")
    .replace(/[#*]\s*\d+.*/g, "") // store numbers and everything after: "TRADER JOE'S #123 SAN FRANCISCO"
    .replace(/\s+(store\s+)?\d{3,}.*/g, "") // "TARGET 00021", "STARBUCKS STORE 0912"
    .replace(/[^a-z0-9& ]+/g, "")
    .replace(/\s+/g, " ")
    .trim();

/** What a person would assume from the name alone. Deliberately naive: this is the baseline we improve on. */
const PRIORS: Array<[RegExp, Category]> = [
  [/bakery|cafe|coffee|starbucks|boba|tea|restaurant|kitchen|grill|pizza|sushi|ramen|noodle|diner|bbq|taqueria|burger|din tai fung/, "dining"],
  [/trader joe|whole foods|safeway|market|grocer|costco|target|walmart|sprouts|ranch|h mart|foods/, "grocery"],
  [/shell|chevron|exxon|arco|76|gas|fuel/, "gas"],
  [/walgreens|cvs|pharmacy|rite aid/, "drugstore"],
  [/airlines?|hotel|hilton|ihg|marriott|uber|lyft|airbnb|amtrak/, "travel"],
  [/amazon|\.com/, "online"],
];

export function priorCategory(merchant: string): Category {
  const m = normalizeMerchant(merchant);
  return PRIORS.find(([re]) => re.test(m))?.[1] ?? "other";
}

export function toCategory(raw: string): Category {
  const r = raw.toLowerCase();
  if (/bakery|bakeries/.test(r)) return "bakery";
  if (/wholesale|warehouse/.test(r)) return "wholesale";
  if (/discount|department|superstore/.test(r)) return "discount_store";
  if (/grocer|supermarket/.test(r)) return "grocery";
  if (/restaurant|dining|food ?& ?drink|fast food/.test(r)) return "dining";
  if (/gas|fuel|service station/.test(r)) return "gas";
  if (/drug|pharmac/.test(r)) return "drugstore";
  if (/travel|airline|hotel|lodging/.test(r)) return "travel";
  if (/online|internet/.test(r)) return "online";
  return (CATEGORIES as string[]).includes(r) ? (r as Category) : "other";
}

export function learnedFact(merchant: string) {
  // Compare without spaces so "shengkee bakery" matches "SHENG KEE BAKERY".
  const squash = (x: string) => x.replace(/ /g, "");
  const m = squash(normalizeMerchant(merchant));
  const facts = read().merchantFacts ?? [];
  // Exact match first, then prefix either way ("costco" vs "costco wholesale").
  const hit = facts.find((f) => squash(f.merchant) === m) ?? facts.find((f) => m.length >= 4 && (squash(f.merchant).startsWith(m) || m.startsWith(squash(f.merchant))));
  return hit;
}
export const learnedCategory = (merchant: string): Category | undefined => learnedFact(merchant)?.category;

/** Rank the wallet for a category using sourced rules only. Cards with no sourced rule, and points cards, are left out. */
export function bestCards(category: Category): Array<{ card: Card; pct: number }> {
  return walletCards()
    .filter((card) => card.kind === "cash" && hasRules(card))
    .map((card) => ({ card, pct: rateFor(card, category) }))
    .sort((a, b) => b.pct - a.pct);
}

/** Wallet cards the agent refuses to put a number on, and why. */
export function notCompared(): string[] {
  return walletCards()
    .filter((c) => c.kind === "points" || !hasRules(c))
    .map((c) => `${c.name} (${c.kind === "points" ? "earns points; no official dollar value per point" : "no verified rule yet"})`);
}

export const ruleEvidence = (r: SourcedRule) => `"${r.quote.replace(/[®™]/g, "")}" · ${r.source}, read ${r.fetchedAt.slice(0, 10)}${r.approvedBy ? `, approved by ${r.approvedBy}` : ""}`;
/** How much of a capped rate is left, from the figure the issuer's own app showed. */
export const capNote = (r: SourcedRule) => {
  if (!r.cap) return "";
  const left = Math.max(0, r.cap.maxUsd - r.cap.earnedUsd);
  return left === 0
    ? `Cap reached: $${r.cap.earnedUsd} of $${r.cap.maxUsd} cash back at ${r.pct}% is used up ("${r.cap.quote}", ${r.cap.source ?? r.source}, as of ${r.cap.asOf})`
    : `Cap: $${r.cap.earnedUsd} of $${r.cap.maxUsd} earned at ${r.pct}% so far ("${r.cap.quote}", ${r.cap.source ?? r.source}, as of ${r.cap.asOf}). $${left.toFixed(2)} left, about $${Math.round(left / (r.pct / 100))} more spending at ${r.pct}%`;
};

export type Recommendation = {
  merchant: string;
  category: Category;
  source: "learned" | "guess";
  card: string;
  pct: number;
  runnerUp?: { card: string; pct: number };
  /** Why this card: the quarterly promotion with its dates, or the card's standing rate. */
  reason: string;
  /** Where each claim comes from: issuer page for the rate, statement row for the merchant's category. */
  evidence: string[];
  text: string;
};

const fmtDate = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });

export function recommend(merchant: string, opts: { useLearned?: boolean } = {}): Recommendation {
  const fact = opts.useLearned === false ? undefined : learnedFact(merchant);
  const learned = fact?.category;
  const category = learned ?? priorCategory(merchant);
  const [best, second] = bestCards(category);
  const source = learned ? "learned" : "guess";
  const label = category.replace("_", " ");
  const categoryEvidence = fact
    ? `Category: ${fact.evidence ?? "posted statement"}${fact.approvedBy ? " (you approved this update)" : ""}`
    : `Category: no statement yet. "${label}" is a guess from the name; I will check when the charge posts`;
  const skipped = notCompared();
  const skippedLine = skipped.length ? [`Not compared: ${skipped.join("; ")}`] : [];
  if (!best) {
    const reason = "I have no verified reward rule for any card in your wallet, so I will not guess";
    return { merchant, category, source, card: "", pct: 0, reason, evidence: [categoryEvidence, ...skippedLine], text: `${reason}. Run the rules lookup or forward me an official email from your card issuer.` };
  }
  const rule = ruleFor(best.card, category)!;
  const ruleLabel = rule.label.replace(/[®™]/g, "");
  const reason = rule.end
    ? `${best.card.name} pays ${rule.pct}% on ${ruleLabel} from ${fmtDate(rule.start ?? rule.end)} to ${fmtDate(rule.end)}`
    : rule.categories.includes(category)
      ? `${best.card.name} pays ${rule.pct}% on ${ruleLabel}`
      : `no card I have verified rules for has a bonus on ${label}; ${best.card.name} has the highest rate on everything else (${rule.pct}%, ${ruleLabel})`;
  // Rates I am NOT using for this category, and why: cap used up, or period not activated.
  const t = new Date().toLocaleDateString("en-CA", { timeZone: "America/Los_Angeles" });
  const unusable = walletCards().flatMap((c) => rulesOf(c)
    .filter((r) => r.categories.includes(category) && (!r.start || r.start <= t) && (!r.end || t <= r.end) && (capReached(r) || r.activated === false))
    .map((r) => capReached(r) ? `Not using ${c.name} ${r.pct}%. ${capNote(r)}` : `Not using ${c.name} ${r.pct}%: the source says this period is not activated yet (${r.source})`));
  const evidence = [`Rate: ${ruleEvidence(rule)}`, ...(rule.cap ? [capNote(rule)] : []), ...new Set(unusable), categoryEvidence, ...skippedLine];
  return {
    merchant,
    category,
    source,
    card: best.card.name,
    pct: best.pct,
    runnerUp: second && { card: second.card.name, pct: second.pct },
    reason,
    evidence,
    text: `Use ${best.card.name} at ${merchant}: ${best.pct}% back. Why: ${reason}.`,
  };
}

export type PostedTx = { merchant: string; card: string; amountUsd: number; postedCategory: string; rewardPct: number; date?: string };
export type Finding = {
  merchant: string;
  card: string;
  amountUsd: number;
  expectedCategory: Category;
  postedCategory: Category;
  expectedPct: number;
  postedPct: number;
  lostUsd: number;
  newCard: string;
  newPct: number;
  text: string;
};

/** The bank credited less than the card's own rate for the category it posted: money owed, not a lesson. */
export type Shortfall = { merchant: string; card: string; amountUsd: number; postedCategory: Category; owedPct: number; creditedPct: number; missingUsd: number; why: string };

/** Compare posted transactions with what we predicted, store what the bank really does, and re-optimize. */
const txKey = (t: PostedTx) => [t.date ?? "", normalizeMerchant(t.merchant), t.card.toLowerCase(), t.amountUsd.toFixed(2)].join("|");

export function reconcile(all: PostedTx[], runId?: string): { checked: number; matched: number; findings: Finding[]; shortfalls: Shortfall[]; audit: Audit; alreadyChecked: number } {
  // Daily checks are incremental: only rows that posted since the last check are examined.
  const seen = new Set(read().seenTx ?? []);
  const txs = all.filter((t) => !seen.has(txKey(t)));
  const alreadyChecked = all.length - txs.length;
  const findings: Finding[] = [];
  const shortfalls: Shortfall[] = [];
  const cents = (n: number) => Math.round(n * 100) / 100;
  const audit: Audit = { month: (txs.find((t) => t.date)?.date ?? now()).slice(0, 7), runId, at: now(), predictedUsd: 0, creditedUsd: 0, gapUsd: 0, lines: [] };
  let matched = 0;
  for (const tx of txs) {
    const expectedCategory = learnedCategory(tx.merchant) ?? priorCategory(tx.merchant);
    const postedCategory = toCategory(tx.postedCategory);
    const used = findCard(tx.card);
    // No sourced rule for the card that was used = no prediction. I do not audit what I cannot source.
    const expectedPct = used && hasRules(used) ? rateFor(used, expectedCategory, { ignoreCap: true }) : NaN;
    const merchant = normalizeMerchant(tx.merchant);
    const row = `statement ${tx.date ?? ""}: "${tx.merchant}" posted as "${tx.postedCategory}", ${tx.rewardPct}% credited on ${tx.card}`.replace("  ", " ");
    // A posted row that agrees with what we already believe is saved as confirmation. A row that
    // contradicts it changes nothing yet: it becomes a proposal the human has to approve (below).
    if (expectedCategory === postedCategory)
      update((db) => {
        db.merchantFacts ??= [];
        const existing = db.merchantFacts.find((f) => f.merchant === merchant);
        if (existing) Object.assign(existing, { at: now(), evidence: existing.approvedBy ? existing.evidence : row });
        else db.merchantFacts.push({ merchant, category: postedCategory, at: now(), fromRunId: runId, evidence: row });
      });
    // Month-end audit: what I predicted this purchase would earn (my belief + the card's rules) vs what was credited.
    const predictedPct = Number.isFinite(expectedPct) ? expectedPct : tx.rewardPct;
    audit.predictedUsd += (tx.amountUsd * predictedPct) / 100;
    audit.creditedUsd += (tx.amountUsd * tx.rewardPct) / 100;
    if (predictedPct > tx.rewardPct)
      audit.lines.push({
        merchant: tx.merchant,
        gapUsd: cents((tx.amountUsd * (predictedPct - tx.rewardPct)) / 100),
        cause: expectedCategory === postedCategory ? "bank credited less than its own rate" : "my belief was wrong",
        evidence: `${row}; I predicted ${predictedPct}% because I believed it was "${expectedCategory}"`,
      });
    // Underpaid? The posted category itself earns more on this card than what was credited.
    const owedRule = used ? ruleFor(used, postedCategory) : undefined;
    const owedPct = owedRule?.pct ?? NaN;
    if (used && owedRule && owedPct > tx.rewardPct)
      shortfalls.push({
        merchant: tx.merchant, card: tx.card, amountUsd: tx.amountUsd, postedCategory, owedPct, creditedPct: tx.rewardPct,
        missingUsd: Math.round(tx.amountUsd * (owedPct - tx.rewardPct)) / 100,
        why: `${used.name} pays ${owedRule.pct}% on ${owedRule.label.replace(/[®™]/g, "")}${owedRule.end ? ` from ${owedRule.start} to ${owedRule.end}` : ""}. Issuer's words: ${ruleEvidence(owedRule)}`,
      });
    if (expectedCategory === postedCategory) {
      matched++;
      continue;
    }
    const [best] = bestCards(postedCategory);
    const finding: Finding = {
      merchant: tx.merchant,
      card: tx.card,
      amountUsd: tx.amountUsd,
      expectedCategory,
      postedCategory,
      expectedPct,
      postedPct: tx.rewardPct,
      lostUsd: Number.isFinite(expectedPct) ? Math.max(0, Math.round(tx.amountUsd * (expectedPct - tx.rewardPct)) / 100) : 0,
      newCard: best?.card.name ?? "",
      newPct: best?.pct ?? 0,
      text: `${tx.merchant} posted as "${postedCategory}", not "${expectedCategory}": earned ${tx.rewardPct}% on ${tx.card}${Number.isFinite(expectedPct) ? ` instead of ${expectedPct}%` : ""}.${best ? ` Next time use ${best.card.name} (${best.pct}%).` : ""}`,
    };
    findings.push(finding);
    const before = bestCards(expectedCategory)[0];
    // Only interrupt the human when the correction changes which card I would recommend.
    // If the best card is the same either way, record the posted category with its evidence and move on.
    if (!before || !best || before.card.id === best.card.id) {
      update((db) => {
        db.merchantFacts ??= [];
        const fact = { merchant, category: postedCategory, at: now(), fromRunId: runId, evidence: row, autoRecorded: true };
        const i = db.merchantFacts.findIndex((f) => f.merchant === merchant);
        if (i >= 0) db.merchantFacts[i] = fact;
        else db.merchantFacts.push(fact);
      });
      continue;
    }
    update((db) => {
      db.proposals ??= [];
      if (db.proposals.some((p) => p.merchant === merchant && p.toCategory === postedCategory && p.status !== "rejected")) return;
      db.proposals.push({
        id: id("prop"), merchant, display: tx.merchant, fromCategory: expectedCategory, toCategory: postedCategory, evidence: row,
        oldAdvice: `${before!.card.name} (expected ${before!.pct}%)`, newAdvice: `${best!.card.name} (${best!.pct}%)`,
        status: "pending", runId, at: now(),
      });
    });
  }
  audit.predictedUsd = cents(audit.predictedUsd);
  audit.creditedUsd = cents(audit.creditedUsd);
  audit.gapUsd = cents(audit.predictedUsd - audit.creditedUsd);
  update((db) => {
    if (txs.length) (db.audits ??= []).push(audit);
    db.seenTx = [...(db.seenTx ?? []), ...txs.map(txKey)];
  });
  writeMemory();
  return { checked: txs.length, matched, findings, shortfalls, audit, alreadyChecked };
}

export const pendingProposals = (): Proposal[] => (read().proposals ?? []).filter((p) => p.status === "pending");

/** Human decision on a proposed correction. Only an approval changes what the agent believes. */
export function decideProposal(proposalId: string, approve: boolean, by: string): Proposal | undefined {
  const decided = decideProposalInner(proposalId, approve, by);
  writeMemory();
  return decided;
}
function decideProposalInner(proposalId: string, approve: boolean, by: string): Proposal | undefined {
  return update((db) => {
    const p = (db.proposals ?? []).find((x) => x.id === proposalId || x.id.endsWith(proposalId));
    if (!p || p.status !== "pending") return p;
    p.status = approve ? "approved" : "rejected";
    p.decidedBy = by;
    if (approve) {
      db.merchantFacts ??= [];
      const fact = { merchant: p.merchant, category: p.toCategory, at: now(), fromRunId: p.runId, evidence: p.evidence, approvedBy: by };
      const i = db.merchantFacts.findIndex((f) => f.merchant === p.merchant);
      if (i >= 0) db.merchantFacts[i] = fact;
      else db.merchantFacts.push(fact);
      db.lessons.push({ choreId: "reconcile-rewards", text: `${p.display} posts as "${p.toCategory}", not "${p.fromCategory}". Use ${p.newAdvice}. Evidence: ${p.evidence}. Approved by ${by}.`, fromRunId: p.runId ?? "manual", at: now() });
    }
    return p;
  });
}

export const proposalText = (p: Proposal) =>
  `Update my notes? ${p.display}: posts as "${p.toCategory.replace("_", " ")}", not "${p.fromCategory.replace("_", " ")}". Evidence: ${p.evidence}. I would switch my advice from ${p.oldAdvice} to ${p.newAdvice}.`;


// ---- Rules from an official email the user forwarded -------------------------------------------------
export const pendingRuleProposals = (): SourcedRule[] => read().ruleProposals ?? [];

export function proposeRules(rules: SourcedRule[]) {
  // Add to whatever is already waiting; never drop a pending rule the human has not decided on.
  update((db) => {
    const key = (r: SourcedRule) => [r.cardId, r.categories.join(), r.pct, r.start ?? "", r.end ?? ""].join("|");
    const have = new Set((db.ruleProposals ?? []).map(key));
    db.ruleProposals = [...(db.ruleProposals ?? []), ...rules.filter((r) => !have.has(key(r)))];
  });
  writeMemory();
}

/** Human decision on rules extracted from a forwarded email. Only an approval saves them. */
export function decideRuleProposals(approve: boolean, by: string): SourcedRule[] {
  const decided = update((db) => {
    const pending = db.ruleProposals ?? [];
    db.ruleProposals = [];
    if (approve) {
      db.rules ??= [];
      for (const r of pending) {
        // A newer statement of the same rate window replaces the older one.
        db.rules = db.rules.filter((x) => !(x.cardId === r.cardId && x.start === r.start && x.end === r.end && x.categories.join() === r.categories.join() && x.label === r.label));
        db.rules.push({ ...r, approvedBy: by });
        // A cap or activation status belongs to the card's whole period, so it also applies to that period's other rules at the same rate.
        if (r.cap || r.activated !== undefined) for (const x of db.rules) if (x.cardId === r.cardId && x.start === r.start && x.end === r.end && x.pct === r.pct) { if (r.cap) x.cap = r.cap; if (r.activated !== undefined) x.activated = r.activated; }
      }
    }
    return pending;
  });
  writeMemory();
  return decided;
}


// ---- Bonus cap progress the agent reads from the bank's own rewards page ---------------------------
/** Save each card's 5% progress with the bank page as evidence. Returns one alert per cap that has just been used up. */
export function recordBonusProgress(rows: { card: string; earnedUsd: number; maxUsd: number; shown: string }[]): { recorded: string[]; alerts: string[] } {
  const t = new Date().toLocaleDateString("en-CA", { timeZone: "America/Los_Angeles" });
  const recorded: string[] = [], newlyReached: { card: Card; pct: number; cats: Category[]; shown: string; end: string }[] = [];
  update((db) => {
    for (const row of rows) {
      const card = findCard(row.card);
      if (!card || !(row.maxUsd > 0)) continue;
      const period = (db.rules ?? []).filter((r) => r.cardId === card.id && r.end && r.start! <= t && t <= r.end);
      const top = Math.max(0, ...period.map((r) => r.pct));
      const hit = period.filter((r) => r.pct === top);
      if (!hit.length) continue;
      const was = hit.every((r) => r.cap && r.cap.earnedUsd >= r.cap.maxUsd);
      for (const r of hit) r.cap = { earnedUsd: row.earnedUsd, maxUsd: row.maxUsd, asOf: t, quote: row.shown, source: "your bank's rewards page, read by the agent" };
      recorded.push(`${card.name}: $${row.earnedUsd} of $${row.maxUsd} at ${top}%`);
      if (!was && row.earnedUsd >= row.maxUsd) newlyReached.push({ card, pct: top, cats: [...new Set(hit.flatMap((r) => r.categories.filter((c): c is Category => c !== "all")))], shown: row.shown, end: hit[0].end! });
    }
  });
  writeMemory();
  const alerts = newlyReached.map((n) => {
    const next = n.cats.map((c) => { const b = bestCards(c)[0]; return b ? `${c.replace("_", " ")}: ${b.card.name} (${b.pct}%)` : ""; }).filter(Boolean);
    return `Heads up: your ${n.card.name} ${n.pct}% bonus is used up for this quarter. Your bank's rewards page shows "${n.shown}" today, so it now earns only its base rate until ${fmtDate(n.end)}.\nFrom now on use, for ${next.join("; ")}.\nI found this myself while checking your posted transactions. You did not need to tell me.`;
  });
  return { recorded, alerts };
}
