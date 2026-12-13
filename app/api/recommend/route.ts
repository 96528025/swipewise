import { recommend } from "@/lib/cards/engine";

export const runtime = "nodejs";

export async function GET(req: Request) {
  const merchant = new URL(req.url).searchParams.get("merchant")?.trim();
  if (!merchant) return Response.json({ error: "merchant is required" }, { status: 400 });
  return Response.json(recommend(merchant));
}
