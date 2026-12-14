// Turn an inbound chat message into an action. Used by the Photon webhook; reuse it for any channel.
import { read, update } from "./store";
import { chores } from "./agent/chores";
import { decide } from "./trust/approvals";
import { parseApprovalReply } from "./adapters/webhooks";
import { startRunInBackground } from "./runner";
import { recommend, pendingProposals, decideProposal, pendingRuleProposals, proposeRules, decideRuleProposals } from "./cards/engine";
import { walletCards, rulesOf, cards as catalog } from "./cards/cards";
import { writeMemory } from "./cards/engine";
import { extractRules } from "./cards/extract";
import { generateText, Output } from "ai";
import { z } from "zod";
import { model } from "./llm";

/** Pull the store name out of a free-form message in any language. Falls back to a simple pattern if the model call fails. */
async function merchantFromText(text: string): Promise<string | undefined> {
  try {
    const { output } = await generateText({
      model: model(),
      output: Output.object({ schema: z.object({ merchant: z.string().describe("Store or merchant name only, empty if none is mentioned") }) }),
      prompt: `Extract the store or merchant the person is shopping at from this message. Return only its name, with normal spelling and capitalization. Message: ${JSON.stringify(text.slice(0, 300))}`,
    });
    if (output.merchant.trim()) return output.merchant.trim();
  } catch (e) {
    console.error("[inbound] merchant extraction failed:", e instanceof Error ? e.message : e);
  }
  return text.match(/\b(?:at|for|in)\s+([^,.?!]+)/i)?.[1]?.trim();
}

const today = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Los_Angeles" });

export async function handleInboundText(text: string, by: string): Promise<string> {
  const reply = parseApprovalReply(text);
  if (reply) {
    const pending = read().approvals.filter((a) => a.status === "pending");
    const target = reply.id ? pending.find((a) => a.id.endsWith(reply.id!)) : pending.length === 1 ? pending[0] : undefined;
    // Cap progress the user just texted ("$75/$75"): save it on that card's current limited-period rate.
    const cap = read().capProposal;
    if (cap && !pending.length) {
      update((db) => {
        delete db.capProposal;
        if (!reply.approve) return;
        const top = Math.max(0, ...(db.rules ?? []).filter((r) => r.cardId === cap.cardId && r.end && r.start! <= today() && today() <= r.end).map((r) => r.pct));
        for (const r of db.rules ?? []) if (r.cardId === cap.cardId && r.end && r.start! <= today() && today() <= r.end && r.pct === top) r.cap = { earnedUsd: cap.earnedUsd, maxUsd: cap.maxUsd, asOf: today(), quote: cap.quote, source: cap.source };
      });
      writeMemory();
      if (!reply.approve) return "Okay, I saved nothing.";
      const left = cap.maxUsd - cap.earnedUsd;
      return left <= 0
        ? `Saved, approved by you. ${cap.card}: $${cap.earnedUsd} of $${cap.maxUsd} earned, the bonus cap is used up. I will stop recommending its bonus rate until the period ends.`
        : `Saved, approved by you. ${cap.card}: $${cap.earnedUsd} of $${cap.maxUsd} earned, $${left.toFixed(2)} of bonus cash back left this period.`;
    }
    const rulesWaiting = pendingRuleProposals();
    // A statement correction the agent just asked about comes before any rules waiting to be saved.
    if (!pending.length && rulesWaiting.length && !pendingProposals().length) {
      const done = decideRuleProposals(reply.approve, by);
      return reply.approve ? `Saved ${done.length} rule${done.length > 1 ? "s" : ""} with the email as evidence. I will use ${done.length > 1 ? "them" : "it"} from now on.` : "Okay, I saved nothing from that email.";
    }
    const props = pendingProposals();
    if (!target && !pending.length && props.length) {
      // "yes" / "no" approves or rejects every proposed update; "yes <id>" just one.
      const chosen = reply.id ? props.filter((p) => p.id.endsWith(reply.id!)) : props;
      if (!chosen.length) return `Which one? ${props.map((p) => p.id.slice(-6)).join(", ")}`;
      for (const p of chosen) decideProposal(p.id, reply.approve, by);
      return reply.approve
        ? `Updated my notes:\n${chosen.map((p) => `- ${p.display}: now "${p.toCategory.replace("_", " ")}", use ${p.newAdvice}`).join("\n")}`
        : `Okay, I changed nothing (${chosen.length} update${chosen.length > 1 ? "s" : ""} rejected).`;
    }
    if (!target) return pending.length ? `Which one? ${pending.map((a) => a.id.slice(-6)).join(", ")}` : "Nothing is waiting for approval.";
    const a = decide(target.id, reply.approve, by);
    return a?.status === "approved" ? `Approved. Paying $${a.amountUsd.toFixed(2)} to ${a.payee}.` : "Denied. I won't pay.";
  }
  // "My Chase Freedom is at $75/$75": cap progress read off the bank app by the user. Ask before saving.
  const capM = text.length <= 280 ? text.match(/\$\s?(\d+(?:\.\d+)?)\s*(?:\/|of|out of)\s*\$\s?(\d+(?:\.\d+)?)/i) : null;
  if (capM) {
    const lower = text.toLowerCase();
    const card = walletCards().filter((c) => c.kind === "cash").sort((a, b) => b.name.length - a.name.length).find((c) => lower.includes(c.name.toLowerCase()));
    if (!card) return `Which card is that for? Send it again with the card name, e.g. "Chase Freedom is at ${capM[0]}".`;
    const period = rulesOf(card).filter((r) => r.end && r.start! <= today() && today() <= r.end).sort((a, b) => b.pct - a.pct)[0];
    if (!period) return `I have no limited-period bonus rate on file for ${card.name}, so there is no cap to track.`;
    const earnedUsd = Number(capM[1]), maxUsd = Number(capM[2]);
    update((db) => void (db.capProposal = { cardId: card.id, card: card.name, earnedUsd, maxUsd, quote: capM[0], source: `your message on ${today()}` }));
    return `From your message, for ${card.name}: $${earnedUsd} of $${maxUsd} cash back earned at ${period.pct}% this period (${period.start} to ${period.end})${earnedUsd >= maxUsd ? ". That means the cap is used up" : ""}.\nI have NOT saved this. Reply "yes" to save it, or "no" to discard.`;
  }
  if (/^status\b/i.test(text.trim())) {
    const r = read().runs.at(-1);
    return r ? `Last run: ${r.choreId}, ${r.status}. ${r.summary ?? ""}` : "No runs yet.";
  }
  // A forwarded issuer email (long text, or marked as forwarded): extract rules from it and ask before saving.
  if (text.length > 280 || /^\s*(fwd?:|-+\s*forwarded message)/i.test(text)) {
    const wallet = walletCards();
    const { card, rules, dropped } = await extractRules({ text, cardNames: wallet.map((c) => c.name), source: `email you forwarded on ${new Date().toLocaleDateString("en-CA", { timeZone: "America/Los_Angeles" })}` });
    const match = wallet.find((c) => c.name === card) ?? catalog.find((c) => c.name === card);
    if (!match) return "I read that message but could not tell which of your cards it is about, so I saved nothing. Tell me the card name and send it again.";
    if (!rules.length) return `I read that message about ${match.name} but found no earn rate stated in it${dropped ? " that I could match word for word" : ""}, so I saved nothing.`;
    proposeRules(rules.map((r) => ({ ...r, cardId: match.id })));
    return `From that email I understood, for ${match.name}:\n${rules.map((r) => `- ${r.pct}% on ${r.label}${r.end ? ` (${r.start} to ${r.end})` : ""}\n  Quote: "${r.quote.slice(0, 180)}"`).join("\n")}${rules.some((r) => r.start && r.start > new Date().toLocaleDateString("en-CA", { timeZone: "America/Los_Angeles" })) ? "\nRates with a future start date only apply from that date; until then I keep using the current ones." : ""}\nI have NOT saved this. Reply "yes" to save it as a rule, or "no" to discard. I cannot verify the sender, so please check the quote.`;
  }
  // "I'm at Trader Joe's, which card should I use?" / "我在 sheng kee bakery 用哪张卡" -> card advice.
  if (/card|卡/i.test(text)) {
    const merchant = await merchantFromText(text);
    if (merchant) {
      const r = recommend(merchant);
      if (!r.card) return `${merchant}: ${r.text}\n- ${r.evidence.join("\n- ")}`;
      return `${merchant}: use ${r.card} (${r.pct}% back).\nWhy: ${r.reason}.\nEvidence:\n- ${r.evidence.join("\n- ")}${r.runnerUp ? `\nNext best: ${r.runnerUp.card} (${r.runnerUp.pct}%).` : ""}`;
    }
    return "Which store are you at? e.g. \"which card at Trader Joe's\"";
  }
  const words = text.toLowerCase();
  const runnable = chores.filter((c) => !c.template);
  const chore = runnable.find((c) => words.includes(c.id)) ?? (/\b(reconcile|rewards|statement|claim|cash ?back|check)\b/.test(words) ? runnable.find((c) => c.id === "reconcile-rewards") : /\b(pay|bill)\b/.test(words) ? runnable.find((c) => c.id === "pay-electric-bill") : undefined);
  if (!chore) return `I can do: ${runnable.map((c) => c.title).join("; ")}. Say "status" any time.`;
  await startRunInBackground(chore.id);
  return `On it: ${chore.title}.`;
}
