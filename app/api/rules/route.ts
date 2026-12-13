// Rules from a screenshot the user took in their bank app (or of an issuer email).
// Step 1: transcribe the screenshot. Step 2: extract rates from that text only, each with its quote.
// Step 3: nothing is saved until the user approves (POST {approve:true} here, or "yes" over iMessage).
import { extractRules, transcribe } from "@/lib/cards/extract";
import { walletCards, cards as catalog } from "@/lib/cards/cards";
import { proposeRules, decideRuleProposals, pendingRuleProposals } from "@/lib/cards/engine";

export const runtime = "nodejs";

export async function GET() {
  return Response.json({ pending: pendingRuleProposals() });
}

export async function POST(req: Request) {
  if (req.headers.get("content-type")?.includes("application/json")) {
    const { approve } = await req.json();
    return Response.json({ decided: decideRuleProposals(Boolean(approve), "web").length });
  }
  const form = await req.formData();
  const file = form.get("image");
  if (!(file instanceof File) || !file.type.startsWith("image/") || file.size > 8_000_000) return Response.json({ error: "Upload one image, up to 8 MB." }, { status: 400 });
  try {
    const text = await transcribe(new Uint8Array(await file.arrayBuffer()), file.type);
    const wallet = walletCards();
    const hint = String(form.get("card") ?? "");
    const { card, rules } = await extractRules({ text, cardNames: wallet.map((c) => c.name), source: `screenshot you uploaded on ${new Date().toLocaleDateString("en-CA", { timeZone: "America/Los_Angeles" })}` });
    const match = wallet.find((c) => c.name === (hint || card)) ?? catalog.find((c) => c.name === (hint || card));
    // The screenshot does not name the card: ask the human instead of guessing.
    if (!match) return Response.json({ error: "This screenshot does not say which card it is. Which card is it?", askCard: wallet.filter((c) => c.kind === "cash").map((c) => c.name) }, { status: 422 });
    if (!rules.length) return Response.json({ error: `I found no earn rate stated in that screenshot of ${match.name}. Nothing saved.` }, { status: 422 });
    proposeRules(rules.map((r) => ({ ...r, cardId: match.id })));
    return Response.json({ card: match.name, rules: rules.length });
  } catch (e) {
    console.error("[rules]", e instanceof Error ? e.message : e);
    return Response.json({ error: "Could not read that screenshot." }, { status: 500 });
  }
}
