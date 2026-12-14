// Turn an inbound chat message into an action. Used by the Photon webhook; reuse it for any channel.
import { read } from "./store";
import { chores } from "./agent/chores";
import { decide } from "./trust/approvals";
import { parseApprovalReply } from "./adapters/webhooks";
import { startRunInBackground } from "./runner";
import { recommend, pendingProposals, decideProposal, pendingRuleProposals, proposeRules, decideRuleProposals } from "./cards/engine";
import { walletCards, cards as catalog } from "./cards/cards";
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

export async function handleInboundText(text: string, by: string): Promise<string> {
  const reply = parseApprovalReply(text);
  if (reply) {
    const pending = read().approvals.filter((a) => a.status === "pending");
    const target = reply.id ? pending.find((a) => a.id.endsWith(reply.id!)) : pending.length === 1 ? pending[0] : undefined;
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
