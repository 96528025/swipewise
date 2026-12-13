"use client";
import { Viewer } from "./Viewer";
import { useCallback, useEffect, useState } from "react";

type Chore = { id: string; title: string; loginUrl: string };
type Step = { at: string; tool: string; input: unknown; output: unknown; blocked?: boolean };
type Run = { id: string; choreId: string; status: string; viewerUrl?: string; summary?: string; error?: string; steps: Step[]; stepCount?: number };
type Approval = { id: string; action: string; payee: string; amountUsd: number; reason: string };
type State = {
  aspectRatio: string;
  chores: Chore[];
  sites: { id: string; connectedAt?: string }[];
  runs: Run[];
  lessons: { text: string }[];
  messages: { channel: string; direction: string; text: string; mocked?: boolean }[];
  limits: { maxPerPaymentUsd: number; maxDailyUsd: number };
  merchantFacts: { merchant: string; category: string; evidence?: string; approvedBy?: string }[];
  audits: { month: string; at: string; predictedUsd: number; creditedUsd: number; gapUsd: number; lines: { merchant: string; gapUsd: number; cause: string; evidence: string }[] }[];
  proposals: { id: string; display: string; fromCategory: string; toCategory: string; evidence: string; oldAdvice: string; newAdvice: string }[];
  wallet: { name: string; kind: string; verified: boolean }[];
  rules: number;
  ruleProposals: { card: string; pct: number; label: string; start?: string; end?: string; quote: string; source: string }[];
  walletImported: boolean;
  walletQuestions: { id: string; seen: string; options: string[] }[];
};
type Rec = { card: string; pct: number; category: string; source: string; text: string; reason: string; evidence: string[]; runnerUp?: { card: string; pct: number } };

const post = (url: string, body: unknown) =>
  fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).then((r) => {
    if (!r.ok) throw new Error("Request failed");
    return r.json();
  });

export default function Home() {
  const [state, setState] = useState<State>();
  const [choreId, setChoreId] = useState<string>();
  const [login, setLogin] = useState<{ sessionId: string; viewerUrl: string; aspectRatio: string }>();
  const [run, setRun] = useState<Run>();
  const [approval, setApproval] = useState<Approval>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [merchant, setMerchant] = useState("");
  const [rec, setRec] = useState<Rec>();
  const [importing, setImporting] = useState("");
  async function importWallet(e: React.ChangeEvent<HTMLInputElement>) {
    const files = [...(e.target.files ?? [])];
    if (!files.length) return;
    setImporting("Reading your wallet…");
    const body = new FormData();
    for (const f of files) body.append("image", f);
    const r = await fetch("/api/wallet", { method: "POST", body }).then((x) => x.json()).catch(() => ({ error: "Upload failed." }));
    setImporting(r.error ?? `Added ${r.cards.length} cards.${r.questions ? ` I need you to confirm ${r.questions} more.` : ""}`);
    e.target.value = "";
    await refresh();
  }
  async function decideProposal(id: string, approve: boolean) {
    await post(`/api/proposals/${id}`, { approve });
    await refresh();
  }
  const [ruleMsg, setRuleMsg] = useState("");
  const [askCard, setAskCard] = useState<{ file: File; options: string[] } | null>(null);
  async function sendRule(file: File, card?: string) {
    setAskCard(null);
    setRuleMsg("Reading the screenshot…");
    const body = new FormData();
    body.append("image", file);
    if (card) body.append("card", card);
    const r = await fetch("/api/rules", { method: "POST", body }).then((x) => x.json()).catch(() => ({ error: "Upload failed." }));
    setRuleMsg(r.error ?? `Found ${r.rules} rule${r.rules > 1 ? "s" : ""} for ${r.card}. Check the quote below.`);
    if (r.askCard) setAskCard({ file, options: r.askCard });
    await refresh();
  }
  async function uploadRule(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (file) await sendRule(file);
  }
  async function decideRules(approve: boolean) {
    await post("/api/rules", { approve });
    setRuleMsg(approve ? "Saved with the screenshot as evidence." : "Discarded. Nothing saved.");
    await refresh();
  }
  async function answer(id: string, choice: string) {
    await post("/api/wallet", { id, choice });
    await refresh();
  }
  async function ask(e: React.FormEvent) {
    e.preventDefault();
    if (!merchant.trim()) return;
    setRec(await fetch(`/api/recommend?merchant=${encodeURIComponent(merchant)}`).then((r) => r.json()));
  }

  const refresh = useCallback(() => fetch("/api/state").then((r) => r.json()).then(setState), []);
  useEffect(() => void refresh(), [refresh]);
  useEffect(() => { const t = setInterval(refresh, 4000); return () => clearInterval(t); }, [refresh]);
  useEffect(() => {
    if (!choreId && state?.chores[0]) setChoreId(state.chores.find(c => c.id === state.runs[0]?.choreId)?.id ?? state.chores[0].id);
  }, [state, choreId]);
  // Pick up the latest run after a reload (or one started from Photon / the CLI).
  useEffect(() => {
    const latest = state?.runs[0];
    if (!run && latest) fetch(`/api/runs/${latest.id}`).then((r) => r.json()).then((r) => { setRun(r.run); setApproval(r.approval); });
  }, [state, run]);

  // Poll the active run.
  useEffect(() => {
    if (!run || run.status === "succeeded" || run.status === "failed") return;
    const t = setInterval(async () => {
      const r = await fetch(`/api/runs/${run.id}`).then((x) => x.json());
      setRun(r.run);
      setApproval(r.approval);
      if (r.run.status === "succeeded" || r.run.status === "failed") refresh();
    }, 1500);
    return () => clearInterval(t);
  }, [run, refresh]);

  async function perform(action: () => Promise<void>, failure: string) {
    setBusy(true);
    setError("");
    try {
      await action();
    } catch {
      setError(failure);
    } finally {
      setBusy(false);
    }
  }

  function connect() {
    return perform(async () => {
      setLogin(await post("/api/connect", { choreId }));
    }, "Couldn’t open the browser. Check your Notte key and try again.");
  }

  function save() {
    if (!login) return;
    return perform(async () => {
      await post("/api/connect/done", { sessionId: login.sessionId, choreId });
      setLogin(undefined);
      await refresh();
    }, "Couldn’t confirm the connection. Check the browser session.");
  }

  function start() {
    return perform(async () => {
      setRun(await post("/api/runs", { choreId }));
    }, "Couldn’t start the run. Check your connection and try again.");
  }

  function decide(approve: boolean) {
    if (!approval) return;
    return perform(async () => {
      await post(`/api/approvals/${approval.id}`, { approve });
      setApproval(undefined);
    }, "Couldn’t confirm your decision. Check the run status.");
  }

  if (!state) return <main>Loading workspace…</main>;
  const live = run && run.status !== "succeeded" && run.status !== "failed";
  const chore = state.chores.find(c => c.id === choreId);
  const connected = state.sites.some(s => s.id === choreId);
  const src = login?.viewerUrl ?? (live ? run.viewerUrl : undefined);
  const ratio = login?.aspectRatio ?? state.aspectRatio;
  const result = run?.choreId === choreId && !login ? run : undefined;

  return (
    <main>
      <header>
        <div className="brand"><span className="mark" aria-hidden="true" /> Swipewise · the card agent that reads your statement</div>
        <span className="muted">Powered by <strong>Notte</strong></span>
      </header>
      <section className="hero" aria-label="The problem">
        <div className="shop" aria-hidden="true">
          <div className="sign">TRADER JOE&rsquo;S</div>
          <div className="awning" />
          <div className="front"><span className="window" /><span className="door" /><span className="window" /></div>
        </div>
        <div className="qmark" aria-hidden="true">?</div>
        <div className="fan" aria-hidden="true">
          {state.wallet.slice(0, 8).map((c, i, all) => <div className="pcard" key={c.name} style={{ transform: `rotate(${(i - (all.length - 1) / 2) * 5}deg) translateY(${Math.abs(i - (all.length - 1) / 2) ** 2 * 3}px)`, background: ["#9994fa", "#f47868", "#ffca5f", "#77c779", "#6fb7f0", "#f3a6d0", "#c9c9d2", "#191921"][i % 8], color: i % 8 === 7 ? "white" : undefined }}>
            <i /><b>{c.name}</b>
          </div>)}
        </div>
        <div className="pitch">
          <h1>I&rsquo;m at Trader Joe&rsquo;s. I have {state.wallet.length} cards. Which one do I use?</h1>
          <p>Swipewise answers with the issuer&rsquo;s own words as evidence, checks the answer against your statement, and asks you before it changes what it believes.</p>
          <button onClick={() => { setMerchant("Trader Joe's"); document.getElementById("workspace")?.scrollIntoView({ behavior: "smooth" }); }}>Ask Swipewise <span>↓</span></button>
        </div>
      </section>
      <div className="workspace" id="workspace">
        <section className="browser" aria-label="Browser">
          <div className="bar">
            <span className="title"><span className="host">{chore && new URL(chore.loginUrl).hostname}</span></span>
            {src ? <a href={src} target="_blank" rel="noreferrer">Open full screen ↗</a>
              : <span className="size">{ratio.replace(" / ", " × ")}</span>}
          </div>
          {src ? <Viewer src={src} ratio={ratio} /> : (
            <div className="stage" style={{ aspectRatio: ratio }}>
              <div className="welcome">
                <svg width="108" height="90" viewBox="0 0 36 30" shapeRendering="crispEdges" aria-hidden="true">
                  <path fill="#dcdcef" d="M5 28h29v2H5z"/>
                  <g stroke="currentColor" strokeWidth="1">
                    <path fill="#bdbdc8" d="M9.5 20.5h17v5h-17z"/>
                    <rect x="7.5" y="1.5" width="21" height="22" rx="2" fill="#f4f4ee"/>
                    <rect x="10.5" y="4.5" width="15" height="12" rx="1" fill="#b8b7fa"/>
                    <path fill="#efefed" d="M7.5 25.5h21l2 3h-25z"/>
                    <path d="M14.5 8v3m7-3v3m-6 1v1.5h5V12M19 20.5h6M10 27.5h16" fill="none"/>
                  </g>
                  <path fill="#a7a7b2" d="M26 2h1v1h1v19h-1v1H9v-1h17z"/>
                  <path fill="#fff" d="M11 5h13v1H12v9h-1z"/>
                  <path fill="#008275" d="M11 19h2v2h-2z"/>
                </svg>
                <h1>{live ? "Starting browser…" : connected ? "Ready to run" : "Connect your account"}</h1>
                <p>{live ? "The live view will appear here." : connected ? "Watch the agent work here. You’ll review each payment before it goes through." : "Sign in once in a remote browser. Your agent will reuse the saved session."}</p>
                {!live && <button disabled={busy || !chore} onClick={connected ? start : connect}>
                  {busy ? "Opening…" : connected ? (result ? "Run again" : "Run chore") : "Open browser"} <span>→</span>
                </button>}
              </div>
            </div>
          )}
        </section>

        <aside>
          <div className="bar"><span className="title">Control panel</span></div>
          <section>
            <label htmlFor="chore">Chore</label>
            <select id="chore" value={choreId} disabled={busy || !!login || live}
              onChange={e => { setChoreId(e.target.value); setError(""); }}>
              {state.chores.map(c => <option key={c.id} value={c.id}>{c.title}</option>)}
            </select>
            <div className="row">
              <span className={connected ? "connected" : "muted"}>● {login ? "Signing in" : connected ? "Connected" : "Not connected"}</span>
              {connected && !login && !live && <button className="link" disabled={busy} onClick={connect}>Reconnect</button>}
            </div>
            {login && <div className="stack">
              <p>Click the live view to take control. Sign in, then save your session here. On a phone, open full screen and rotate to landscape.</p>
              <button onClick={save} disabled={busy}>{busy ? "Saving…" : "Save login"}</button>
            </div>}
            {error && <p role="alert">{error}</p>}
          </section>
          {approval && <section className="approval" aria-live="polite">
            <h2>Approval needed</h2>
            <strong>{approval.action}: ${approval.amountUsd.toFixed(2)} · {approval.payee}?</strong>
            <p>{approval.reason}</p>
            <div className="row">
              <button className="ghost" disabled={busy} onClick={() => decide(false)}>Deny</button>
              <button disabled={busy} onClick={() => decide(true)}>Approve</button>
            </div>
          </section>}
          <section>
            <h2>My wallet</h2>
            <ul className="wallet">{state.wallet.map(c => <li key={c.name}>{c.name}{c.kind === "points" ? <em> · points, not compared</em> : !c.verified && <em> · no verified rule yet</em>}</li>)}</ul>
            <label className="upload">{state.walletImported ? "Re-import from a Wallet screenshot" : "Import from a Wallet screenshot"}
              <input type="file" accept="image/*" multiple onChange={importWallet} />
            </label>
            <label className="upload">Add a rule from a bank app or email screenshot
              <input type="file" accept="image/*" onChange={uploadRule} />
            </label>
            <p>{ruleMsg || `${state.rules} reward rules on file, all from official sources. No rule, no number.`}</p>
            {askCard && <div className="actions">{askCard.options.map((o) => <button key={o} onClick={() => sendRule(askCard.file, o)}>{o}</button>)}</div>}
            {state.walletQuestions.map(q => <div className="question" key={q.id}>
              <strong>Which card is this?</strong>
              <p>I see: {q.seen}</p>
              <div className="choices">
                {q.options.map(o => <button key={o} className="ghost" onClick={() => answer(q.id, o)}>{o}</button>)}
                <button className="ghost" onClick={() => answer(q.id, "other")}>Another credit card</button>
                <button className="ghost" onClick={() => answer(q.id, "skip")}>Not a credit card</button>
              </div>
            </div>)}
            <p>{importing || (state.walletImported ? "Imported from your screenshot. Only card names are kept." : "Showing demo cards. Upload a screenshot of Apple Wallet; only card names are read, never numbers.")}</p>
          </section>
          <section>
            <h2>Which card?</h2>
            <form className="ask" onSubmit={ask}>
              <input value={merchant} onChange={e => setMerchant(e.target.value)} placeholder="Where are you shopping?" aria-label="Merchant" />
              <button type="submit">Ask</button>
            </form>
            {rec && <div className="rec" aria-live="polite">
              <strong>{rec.card ? `${rec.card} · ${rec.pct}%` : "No verified rule"}</strong>
              <p>Why: {rec.reason}.</p>
              <ul className="evidence">{rec.evidence.map((e, i) => <li key={i}>{e}</li>)}</ul>
              <p>{rec.source === "learned" ? "✓ From your statement" : "? Best guess"}: codes as “{rec.category.replace("_", " ")}”.{rec.runnerUp && ` Next best: ${rec.runnerUp.card} (${rec.runnerUp.pct}%).`}</p>
            </div>}
            {state.merchantFacts.length > 0 && <details><summary>What I know, with evidence ({state.merchantFacts.length})</summary>
              <ul className="evidence">{state.merchantFacts.map(f => <li key={f.merchant}><strong>{f.merchant}</strong> = {f.category.replace("_", " ")}{f.approvedBy && " · approved by you"}<br />{f.evidence}</li>)}</ul>
            </details>}
          </section>
          {state.ruleProposals.length > 0 && <section className="approval" aria-live="polite">
            <h2>New rules to confirm · {state.ruleProposals.length}</h2>
            <p>Read from what you sent me. Nothing is saved until you approve.</p>
            {state.ruleProposals.map((r, i) => <div className="proposal" key={i}>
              <strong>{r.card}: {r.pct}% on {r.label}</strong>
              {r.end && <p>{r.start} to {r.end}</p>}
              <p><em>Quote:</em> “{r.quote}”</p>
              <p><em>Source:</em> {r.source}</p>
            </div>)}
            <div className="row">
              <button className="ghost" onClick={() => decideRules(false)}>Discard</button>
              <button onClick={() => decideRules(true)}>Save rules</button>
            </div>
          </section>}
          {state.proposals.length > 0 && <section className="approval" aria-live="polite">
            <h2>Proposed updates · {state.proposals.length}</h2>
            <p>The statement disagrees with what I believed. Nothing changes until you approve.</p>
            {state.proposals.map(p => <div className="proposal" key={p.id}>
              <strong>{p.display}</strong>
              <p>Posts as “{p.toCategory.replace("_", " ")}”, not “{p.fromCategory.replace("_", " ")}”.</p>
              <p><em>Evidence:</em> {p.evidence}</p>
              <p><em>Advice:</em> {p.oldAdvice} → <strong>{p.newAdvice}</strong></p>
              <div className="row">
                <button className="ghost" onClick={() => decideProposal(p.id, false)}>Reject</button>
                <button onClick={() => decideProposal(p.id, true)}>Approve update</button>
              </div>
            </div>)}
          </section>}
          {state.audits.length > 0 && <section>
            <h2>Cash back audit · {state.audits[0].month}</h2>
            <div className="row"><span>I predicted</span><strong>${state.audits[0].predictedUsd.toFixed(2)}</strong></div>
            <div className="row"><span>Bank credited</span><strong>${state.audits[0].creditedUsd.toFixed(2)}</strong></div>
            <div className="row"><span>Gap</span><strong>${state.audits[0].gapUsd.toFixed(2)}</strong></div>
            <ul className="evidence">{state.audits[0].lines.map((l, i) => <li key={i}><strong>${l.gapUsd.toFixed(2)} {l.merchant}</strong>: {l.cause}<br />{l.evidence}</li>)}</ul>
            {state.audits.length > 1 && <p>Gap by audit, oldest first: {[...state.audits].reverse().map(a => `$${a.gapUsd.toFixed(2)}`).join(" → ")}</p>}
          </section>}
          <details className="more"><summary>Limits, agent activity, lessons, messages</summary>
          <section>
            <h2>Spending limits</h2>
            <div className="row"><span>Per payment</span><strong>${state.limits.maxPerPaymentUsd}</strong></div>
            <div className="row"><span>Per day</span><strong>${state.limits.maxDailyUsd}</strong></div>
          </section>
          <section>
            <h2>Activity</h2>
            {result ? <>
              <div className="row"><strong>{result.status.replace("_", " ")}</strong><span>{result.steps.length} steps</span></div>
              {(result.summary || result.error) && <p>{result.summary ?? result.error}</p>}
              <ol>{result.steps.slice(-8).map((s, i) => (
                <li key={i}>{s.tool}{s.blocked && " · blocked"} <code>{JSON.stringify(s.input)?.slice(0, 40)}</code></li>
              ))}</ol>
              <code>{result.id}</code>
            </> : <p>{login ? "Waiting for you to save your login." : "Agent steps and payment requests will appear here."}</p>}
          </section>
          {state.lessons.length > 0 && <section><h2>What it learned</h2>
            {state.lessons.map((l, i) => <p key={i}>{l.text}</p>)}
          </section>}
          {state.messages.length > 0 && <section><h2>Messages</h2>
            {state.messages.map((m, i) => <p key={i}>
              <strong>{m.channel}{m.mocked && " · mock"}</strong> {m.direction === "in" ? "← " : "→ "}{m.text.slice(0, 140)}
            </p>)}
          </section>}
          </details>
        </aside>
      </div>
    </main>
  );
}
