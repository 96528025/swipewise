// Wallet import: upload screenshots of Apple Wallet. A vision model reads which card PRODUCTS are in it
// (e.g. "Chase Freedom Unlimited") and we match them to the catalog of known reward rules.
// When the product is not clear from the card face, the agent asks the user instead of guessing.
// Privacy: only product names are kept. Images are not stored. The model is told not to return
// card numbers, last-four digits, names or expiry dates, and digit runs are stripped before saving.
import { generateText, Output } from "ai";
import { z } from "zod";
import { model } from "@/lib/llm";
import { cards, unknownCard, walletCards, type Card } from "@/lib/cards/cards";
import { update, id } from "@/lib/store";

export const runtime = "nodejs";

const clean = (s: string) => s.replace(/[•*·.]*\s*\d{3,}/g, "").replace(/\s+/g, " ").trim().slice(0, 140);

export async function GET() {
  return Response.json({ cards: walletCards().map((c) => c.name) });
}

export async function DELETE() {
  update((db) => {
    delete db.wallet;
    delete db.walletQuestions;
  });
  return Response.json({ ok: true });
}

/** Answer to "which card is this?": a catalog product, "other" (credit card without known rules) or "skip". */
async function answer(body: { id?: string; choice?: string }) {
  const result = update((db) => {
    const q = (db.walletQuestions ?? []).find((x) => x.id === body.id);
    if (!q) return undefined;
    db.walletQuestions = db.walletQuestions!.filter((x) => x.id !== q.id);
    if (body.choice === "skip") return { added: null };
    const card = cards.find((c) => c.name === body.choice) ?? unknownCard(q.seen);
    db.wallet ??= [];
    if (!db.wallet.some((w) => w.id === card.id)) db.wallet.push(card);
    return { added: card.name };
  });
  return result ? Response.json(result) : Response.json({ error: "Unknown question." }, { status: 404 });
}

export async function POST(req: Request) {
  if (req.headers.get("content-type")?.includes("application/json")) return answer(await req.json());
  const files = (await req.formData()).getAll("image").filter((f): f is File => f instanceof File && f.type.startsWith("image/"));
  if (!files.length) return Response.json({ error: "Upload an image." }, { status: 400 });
  if (files.length > 4 || files.some((f) => f.size > 8_000_000)) return Response.json({ error: "Up to 4 images, 8 MB each." }, { status: 400 });
  try {
    const { output } = await generateText({
      model: model(),
      output: Output.object({
        schema: z.object({
          cards: z.array(z.object({
            seen: z.string().describe("Issuer and what is visible on the card face, e.g. 'Chase, silver card, no product name visible'. No digits."),
            isCreditCard: z.enum(["yes", "no", "unsure"]),
            product: z.string().describe("Exact name from the known list ONLY if the card face clearly shows that product. Otherwise empty."),
            candidates: z.array(z.string()).describe("Known products it could plausibly be, when product is empty. Exact names from the known list."),
          })),
        }),
      }),
      messages: [{
        role: "user",
        content: [
          { type: "text", text: `These are screenshots of one phone wallet (they may overlap: list each card once).
List the payment cards. Skip transit cards, passes, tickets, IDs and cash balances such as Apple Cash.
Debit cards: isCreditCard "no". If you cannot tell whether a card is credit or debit: "unsure".
Known credit card products: ${cards.map((c) => c.name).join("; ")}.
Set "product" only when the card face clearly shows that exact product (for example the words "freedom UNLIMITED" on a Chase card).
If only the issuer is visible (for example a plain "CHASE" or "Capital One" card), leave product empty and list the known products from that issuer as candidates. Do not guess.
Never include card numbers, last-four digits, names of people or expiry dates anywhere in your answer.` },
          ...(await Promise.all(files.map(async (f) => ({ type: "image" as const, image: new Uint8Array(await f.arrayBuffer()), mediaType: f.type })))),
        ],
      }],
    });
    const wallet: Card[] = [];
    const questions: { id: string; seen: string; options: string[] }[] = [];
    for (const c of output.cards) {
      if (c.isCreditCard === "no") continue;
      const known = cards.find((k) => k.name === c.product);
      if (known && c.isCreditCard === "yes") {
        if (!wallet.some((w) => w.id === known.id)) wallet.push(known);
        continue;
      }
      const options = [...new Set([...(known ? [known.name] : []), ...c.candidates])].filter((n) => cards.some((k) => k.name === n)).slice(0, 5);
      questions.push({ id: id("q"), seen: clean(c.seen), options });
    }
    if (!wallet.length && !questions.length) return Response.json({ error: "I couldn't find any credit cards in that image." }, { status: 422 });
    update((db) => {
      db.wallet = wallet;
      db.walletQuestions = questions;
    });
    return Response.json({ cards: wallet.map((c) => c.name), questions: questions.length, ask: questions.map((q) => q.seen) });
  } catch (e) {
    console.error("[wallet]", e instanceof Error ? e.message : e);
    return Response.json({ error: "Couldn't read that image. Try a clearer screenshot." }, { status: 500 });
  }
}
