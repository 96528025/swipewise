// Turn official text (an issuer page, or an email the user forwarded) into sourced rules.
// The model may only report rates that the text states, each with the exact sentence it came from.
// A rule whose quote is not literally in the text is dropped, so the model cannot fill gaps from memory.
import { generateText, Output } from "ai";
import { z } from "zod";
import { model } from "../llm";
import { CATEGORIES, type Category, type SourcedRule } from "./cards";
import { id, now } from "../store";

const CATS = [...CATEGORIES.filter((c) => c !== "other"), "all"] as unknown as [string, ...string[]];
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9%$.]+/g, " ").trim();

export async function extractRules(opts: { text: string; cardNames: string[]; source: string }): Promise<{ card: string; rules: Omit<SourcedRule, "cardId">[]; dropped: number }> {
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "America/Los_Angeles" });
  const { output } = await generateText({
    model: model(),
    output: Output.object({
      schema: z.object({
        card: z.string().describe("Which of the listed cards this text is about, copied exactly, or empty if unclear"),
        rules: z.array(z.object({
          label: z.string().describe("What earns this rate, in the issuer's wording, including conditions such as 'with Apple Pay' or exclusions"),
          quote: z.string().describe("One exact sentence or line copied character for character from the text that states this rate"),
          categories: z.array(z.enum(CATS)).describe("'all' for the rate on all other purchases"),
          pct: z.number().describe("Cash back percent"),
          start: z.string().describe("YYYY-MM-DD if the rate is limited to a period, else empty"),
          end: z.string().describe("YYYY-MM-DD if the rate is limited to a period, else empty"),
          capEarnedUsd: z.number().describe("Cash back already earned at this rate in this period, in dollars, if the text shows progress such as $55/$75. Else -1"),
          capMaxUsd: z.number().describe("Maximum cash back at this rate in this period, in dollars, from the same progress figure. Else -1"),
          capQuote: z.string().describe("The exact progress text copied from the source, for example $55/$75. Else empty"),
          activation: z.enum(["activated", "not_activated", "not_stated"]).describe("Whether the text says this period is activated, or still has to be activated"),
        })),
      }),
    }),
    prompt: `Today is ${today}. Extract the cash back earn rates that the TEXT below states.
Cards: ${opts.cardNames.join("; ")}.
Rules:
- Use ONLY the text. Do not use anything you know about these cards. If the text does not state a rate, do not report it.
- Every rule needs a quote copied exactly from the text.
- Skip welcome, sign-up, intro and first-year offers, and anything that is not an ongoing or current-period earn rate.
- For limited periods (for example a quarterly 5% category), report the period that contains today and any upcoming period the text announces, each with its own start and end dates. Skip periods that have already ended.
- If a period is given as months without a year, use the occurrence that contains today or comes next after today.
- Report cap progress and activation only if the text shows them for that same period. Never estimate them.
- Leave out any rate that applies only at named merchants (for example "at Apple", "at Walgreens") or only through the issuer's own booking portal (for example "through Chase Travel"). Those are not general spending categories.
- Map spending categories to: ${CATS.join(", ")}. Leave out categories that do not map. "all" means every other purchase.

TEXT:
${opts.text.slice(0, 30_000)}`,
  });
  const haystack = norm(opts.text);
  const kept = output.rules.filter((r) => r.categories.length && r.pct > 0 && r.pct <= 30 && norm(r.quote).length > 8 && haystack.includes(norm(r.quote)));
  return {
    card: output.card,
    dropped: output.rules.length - kept.length,
    rules: kept.map((r) => ({
      id: id("rule"), categories: r.categories as (Category | "all")[], pct: r.pct, label: r.label, quote: r.quote.replace(/\s+/g, " ").trim().slice(0, 300),
      source: opts.source, fetchedAt: now(), ...(r.start && r.end ? { start: r.start, end: r.end } : {}),
      ...(r.capMaxUsd > 0 && r.capEarnedUsd >= 0 && r.capQuote && haystack.includes(norm(r.capQuote)) ? { cap: { earnedUsd: r.capEarnedUsd, maxUsd: r.capMaxUsd, asOf: now().slice(0, 10), quote: r.capQuote.trim() } } : {}),
      ...(r.activation === "activated" ? { activated: true } : r.activation === "not_activated" ? { activated: false } : {}),
    })),
  };
}

/** Copy out the text of a screenshot (bank app, issuer email) exactly as shown, so rules can be quoted from it. */
export async function transcribe(image: Uint8Array, mediaType: string): Promise<string> {
  const { text } = await generateText({
    model: model(),
    messages: [{
      role: "user",
      content: [
        { type: "text", text: "Transcribe all text in this screenshot exactly as written, line by line. Do not add, summarize or correct anything. Leave out card numbers, account numbers and people's names." },
        { type: "image", image, mediaType },
      ],
    }],
  });
  return text;
}
