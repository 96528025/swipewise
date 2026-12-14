// Read each wallet card's earn rates from the issuer's own pages, in a Notte browser, and report progress.
// Used by the setup screen. Rules only become proposals; nothing is saved until the human approves.
import { notte, stopSession, embedUrl } from "../notte";
import { walletCards, type SourcedRule } from "./cards";
import { extractRules } from "./extract";
import { proposeRules } from "./engine";

export type LookupStep = { url: string; cards: string[]; status: "waiting" | "reading" | "done" | "failed"; rules: number };
type Lookup = { running: boolean; steps: LookupStep[]; startedAt?: string; viewerUrl?: string; sessionId?: string };
const g = globalThis as unknown as { __lookup?: Lookup };
export const lookupState = (): Lookup => (g.__lookup ??= { running: false, steps: [] });

export async function runLookup() {
  const st = lookupState();
  if (st.running) return;
  const wallet = walletCards().filter((c) => c.kind === "cash" && c.rulesUrls.length);
  const urls = [...new Set(wallet.flatMap((c) => c.rulesUrls))];
  st.running = true;
  st.startedAt = new Date().toISOString();
  st.steps = urls.map((url) => ({ url, cards: wallet.filter((c) => c.rulesUrls.includes(url)).map((c) => c.name), status: "waiting", rules: 0 }));
  let sessionId: string | undefined;
  try {
    const s = await notte().sessions.start({ viewport_width: 1280, viewport_height: 800, idle_timeout_minutes: 3, max_duration_minutes: 12, tags: { purpose: "rules" } });
    sessionId = s.session_id;
    st.sessionId = s.session_id;
    st.viewerUrl = s.viewer_url ? embedUrl(s.viewer_url) : undefined;
    for (const step of st.steps) {
      step.status = "reading";
      try {
        await notte().sessions.execute(sessionId, { type: "goto", url: step.url });
        const text = String(((await notte().sessions.scrape(sessionId, {})) as { markdown?: string }).markdown ?? "");
        const forCards = wallet.filter((c) => c.rulesUrls.includes(step.url));
        const { rules } = await extractRules({ text, cardNames: forCards.map((c) => c.name), source: step.url });
        const found: SourcedRule[] = [];
        for (const c of forCards) for (const r of rules) found.push({ ...r, id: `${r.id}_${c.id}`, cardId: c.id });
        proposeRules(found);
        step.rules = found.length;
        step.status = "done";
      } catch (e) {
        console.error("[lookup]", step.url, e instanceof Error ? e.message.slice(0, 160) : e);
        step.status = "failed";
      }
    }
  } finally {
    if (sessionId) await stopSession(sessionId).catch(() => {});
    st.running = false;
    st.viewerUrl = undefined;
  }
}
