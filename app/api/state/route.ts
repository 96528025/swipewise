import { viewerAspectRatio } from "@/lib/notte";
import { read } from "@/lib/store";
import { chores } from "@/lib/agent/chores";
import { config } from "@/lib/config";
import { walletCards, hasRules } from "@/lib/cards/cards";

export const runtime = "nodejs";

export async function GET() {
  const db = read();
  return Response.json({
    aspectRatio: viewerAspectRatio(),
    chores: chores.filter((c) => !c.template).map(({ id, title, loginUrl }) => ({ id, title, loginUrl })),
    sites: db.sites,
    runs: db.runs.slice(-5).reverse().map(({ steps, ...r }) => ({ ...r, stepCount: steps.length })),
    lessons: db.lessons.slice(-8).reverse(),
    messages: db.messages.slice(-6).reverse(),
    audits: (db.audits ?? []).slice(-4).reverse(),
    proposals: (db.proposals ?? []).filter((p) => p.status === "pending"),
    merchantFacts: (db.merchantFacts ?? []).slice(-12).reverse(),
    wallet: walletCards().map((c) => ({ name: c.name, kind: c.kind, verified: hasRules(c) })),
    rules: (db.rules ?? []).length,
    ruleProposals: (db.ruleProposals ?? []).map((r) => ({ card: walletCards().find((c) => c.id === r.cardId)?.name ?? r.cardId, pct: r.pct, label: r.label + (r.cap ? ` · cap: $${r.cap.earnedUsd} of $${r.cap.maxUsd} earned` : "") + (r.activated === true ? " · activated" : r.activated === false ? " · not activated yet" : ""), start: r.start, end: r.end, quote: r.quote, source: r.source })),
    walletQuestions: db.walletQuestions ?? [],
    walletImported: Boolean(db.wallet?.length),
    limits: { maxPerPaymentUsd: config.trust.maxPerPaymentUsd, maxDailyUsd: config.trust.maxDailyUsd },
  });
}
