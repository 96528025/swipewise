// One chore run: Notte session on the user's profile -> LLM tool loop -> verify -> stop session -> learn.
import { generateText, stepCountIs, hasToolCall } from "ai";
import { model } from "../llm";
import { notte, ensureProfile, startAgentSession, stopSession } from "../notte";
import { initTracing, observe, updateCurrentTrace, getCurrentTraceId, flushTraces } from "../tracing";
import { read, update, id, now, type Run } from "../store";
import { getChore } from "./chores";
import { buildTools, type ToolCtx } from "./tools";
import { learnFromRun, lessonsFor } from "./learn";
import { notify } from "../adapters/notify";
import { config } from "../config";
import { pendingProposals, proposalText } from "../cards/engine";

const SYSTEM = `You are a careful personal agent that does chores in a real browser on the user's behalf.
- Start with observe. Only use targets exactly as listed by the latest observe (element ids or formFields selectors). Never invent selectors.
- Before clicking anything that sends money, submits a payment, cancels, or disputes, call request_approval with the exact payee and amount shown on the page. If it is not approved, stop.
- Never invent data. If you are logged out or blocked, call finish with success=false and say what the human must do.
- Finish with finish(success, summary). Be honest: success only if the page confirms it.`;

export type RunOptions = { userId?: string; maxSteps?: number; onStart?: (run: Run) => void };

export async function runChore(choreId: string, opts: RunOptions = {}): Promise<Run> {
  initTracing();
  const chore = getChore(choreId);
  const userId = opts.userId ?? "me";
  const profileId = await ensureProfile(userId);
  const run: Run = { id: id("run"), userId, choreId, status: "running", steps: [], startedAt: now() };
  update((db) => void db.runs.push(run));
  const patch = (p: Partial<Run>) =>
    update((db) => Object.assign(db.runs.find((r) => r.id === run.id)!, p));

  await observe({ name: `chore.${choreId}`, type: "agent", userId, sessionId: run.id }, async () => {
    patch({ traceId: getCurrentTraceId() });
    const { sessionId, viewerUrl } = await startAgentSession(profileId).catch((error) => {
      patch({ status: "failed", endedAt: now(), error: "Could not start the browser. Try again." });
      throw error;
    });
    patch({ sessionId, viewerUrl });
    updateCurrentTrace({ tags: [choreId], metadata: { notteSessionId: sessionId, profileId } });
    opts.onStart?.(read().runs.find((r) => r.id === run.id)!);
    await notify(`Starting "${chore.title}". Watch live: ${config.appUrl}`);

    const ctx: ToolCtx = { runId: run.id, sessionId, elements: new Map() };
    try {
      await notte().sessions.execute(sessionId, { type: "goto", url: chore.startUrl });
      const lessons = lessonsFor(choreId);
      const result = await generateText({
        model: model(),
        system: SYSTEM + (lessons.length ? `\n\nLessons from your previous runs of this chore:\n- ${lessons.join("\n- ")}` : ""),
        prompt: chore.task,
        tools: buildTools(ctx),
        stopWhen: [stepCountIs(opts.maxSteps ?? 30), hasToolCall("finish")],
      });
      // Don't trust the agent's word: ask Notte whether the final page confirms it.
      const { probability } = await notte().sessions.check(sessionId, { question: chore.successCheck });
      const verified = probability >= 0.5;
      // The page check is the source of truth. A model that pays but forgets to call finish still succeeded;
      // a model that claims success on a page that doesn't confirm it did not.
      const success = verified && ctx.finished?.success !== false;
      patch({
        status: success ? "succeeded" : "failed",
        summary: ctx.finished?.summary ?? result.text ?? "Stopped without calling finish.",
        error: ctx.finished?.success && !verified ? `Agent claimed success but the page check failed (p=${probability.toFixed(2)}).` : undefined,
      });
    } catch (e) {
      patch({ status: "failed", error: e instanceof Error ? e.message : String(e) });
    } finally {
      await stopSession(sessionId);
      patch({ endedAt: now() });
    }
  });

  const done = read().runs.find((r) => r.id === run.id)!;
  await notify(`${done.status === "succeeded" ? "Done" : "Failed"}: ${chore.title}. ${done.summary ?? done.error ?? ""}`);
  const audit = (read().audits ?? []).findLast((a) => a.runId === done.id);
  if (audit)
    await notify(`Cash back check (${audit.lines.length ? "found differences" : "all as predicted"}) for newly posted purchases: I predicted $${audit.predictedUsd.toFixed(2)}, your bank credited $${audit.creditedUsd.toFixed(2)}. Gap $${audit.gapUsd.toFixed(2)}.${audit.lines.map((l) => `\n- $${l.gapUsd.toFixed(2)} ${l.merchant}: ${l.cause}`).join("")}`);
  const props = pendingProposals().filter((p) => p.runId === done.id);
  if (props.length)
    await notify(`I found ${props.length} thing${props.length > 1 ? "s" : ""} on your statement that differ from what I believed. I have NOT changed anything yet.\n${props.map((p, i) => `${i + 1}. ${proposalText(p)}`).join("\n")}\nReply "yes" to approve all, "no" to reject, or open ${config.appUrl}`);
  await learnFromRun(done).catch((e) => console.error("[learn]", e instanceof Error ? e.message : e));
  await flushTraces();
  return read().runs.find((r) => r.id === run.id)!;
}
