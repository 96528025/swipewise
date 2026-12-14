// Setup: start the issuer-page lookup (POST) and report its progress (GET).
import { lookupState, runLookup } from "@/lib/cards/lookup";
export const runtime = "nodejs";
export async function GET() { return Response.json(lookupState()); }
export async function POST() {
  if (!lookupState().running) void runLookup().catch((e) => console.error("[lookup]", e));
  return Response.json({ started: true });
}
export async function DELETE() {
  const st = lookupState();
  if (!st.running) st.steps = [];
  return Response.json({ cleared: !st.running });
}
