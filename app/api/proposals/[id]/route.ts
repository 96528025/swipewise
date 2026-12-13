import { decideProposal } from "@/lib/cards/engine";

export const runtime = "nodejs";

// Human decision on a proposed correction to the agent's notes.
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const { approve } = await req.json();
  const p = decideProposal(id, Boolean(approve), "web");
  return p ? Response.json(p) : Response.json({ error: "Unknown proposal." }, { status: 404 });
}
