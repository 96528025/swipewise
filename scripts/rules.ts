// Read each wallet card's earn rates from the issuer's own pages, in a Notte browser.
//   npm run rules   # prints what was found and puts it in "New rules to confirm" in the app.
// Nothing is saved until the human approves there (or replies "yes" over iMessage).
// Public pages only, no login. Rates come only from the page text, each with the sentence that states it.
import { notte, stopSession } from "@/lib/notte";
import { walletCards } from "@/lib/cards/cards";
import { extractRules } from "@/lib/cards/extract";
import { proposeRules } from "@/lib/cards/engine";
import type { SourcedRule } from "@/lib/cards/cards";

const found: SourcedRule[] = [];
const wallet = walletCards().filter((c) => c.kind === "cash" && c.rulesUrls.length);
// Optional: `npm run rules -- apple` only reads pages whose URL contains "apple".
const only = process.argv[2];
const urls = [...new Set(wallet.flatMap((c) => c.rulesUrls))].filter((u) => !only || u.includes(only));
const s = await notte().sessions.start({ viewport_width: 1280, viewport_height: 800, idle_timeout_minutes: 3, max_duration_minutes: 12, tags: { purpose: "rules" } });
try {
  for (const url of urls) {
    const forCards = wallet.filter((c) => c.rulesUrls.includes(url));
    let text = "";
    try {
      await notte().sessions.execute(s.session_id, { type: "goto", url });
      text = String(((await notte().sessions.scrape(s.session_id, {})) as { markdown?: string }).markdown ?? "");
    } catch (e) {
      console.log(`\n${url}\n  could not read the page: ${e instanceof Error ? e.message.slice(0, 120) : e}`);
      continue;
    }
    const { rules, dropped } = await extractRules({ text, cardNames: forCards.map((c) => c.name), source: url });
    console.log(`\n${url}\n  applies to: ${forCards.map((c) => c.name).join(", ")}\n  page text: ${text.length} chars · rules kept: ${rules.length} · dropped (quote not found on page): ${dropped}`);
    for (const r of rules) console.log(`  - ${r.pct}% · ${r.categories.join(", ")}${r.end ? ` · ${r.start} to ${r.end}` : ""} · ${r.label.slice(0, 90)}\n      "${r.quote.slice(0, 160)}"`);
    for (const c of forCards) for (const r of rules) found.push({ ...r, id: `${r.id}_${c.id}`, cardId: c.id });
  }
} finally {
  await stopSession(s.session_id);
}
proposeRules(found);
console.log(`\n${found.length} rules are waiting for your approval in the app ("New rules to confirm"). Nothing is saved yet.`);
process.exit(0);
