"use client";
// Setup, the way a new user goes through it: what cards do you have -> the agent reads each issuer's page -> you confirm.
import { useCallback, useEffect, useState } from "react";
import "./setup.css";

type State = {
  wallet: { name: string; kind: string; verified: boolean }[];
  walletImported: boolean;
  walletQuestions: { id: string; seen: string; options: string[] }[];
  rules: number;
  ruleProposals: { card: string; pct: number; label: string; start?: string; end?: string; quote: string; source: string }[];
};
type Lookup = { running: boolean; viewerUrl?: string; sessionId?: string; steps: { url: string; cards: string[]; status: string; rules: number }[] };

const FACE: Record<string, { b: string; sub?: string; plain?: boolean; bg: string; fg: string; streak: string; sub2?: string; net: string; sm?: boolean }> = {
  "Apple Card": { b: "Apple Card", plain: true, bg: "linear-gradient(135deg,#ffffff,#ececf1)", fg: "#3a3a40", streak: "rgba(0,0,0,.04)", net: "mc" },
  "Discover it": { b: "DISCOVER", sub: "it  CASH BACK", plain: true, bg: "linear-gradient(120deg,#20242c,#3c4250 55%,#14161b)", fg: "#fff", streak: "rgba(245,130,32,.75)", sub2: "#ffb066", net: "DISCOVER", sm: true },
  "Bilt Mastercard": { b: "BILT", sub: "REWARDS", plain: true, bg: "linear-gradient(135deg,#232327,#000)", fg: "#fff", streak: "rgba(255,255,255,.10)", net: "mc" },
  "Chase Freedom Unlimited": { b: "freedom", sub: "UNLIMITED", bg: "linear-gradient(120deg,#06245c,#0d4aa8 55%,#061d4a)", fg: "#fff", streak: "rgba(120,190,255,.45)", sub2: "#8fd14f", net: "VISA" },
  "Chase Freedom": { b: "freedom", bg: "linear-gradient(120deg,#1670c4,#5db4ee 55%,#0f5aa6)", fg: "#fff", streak: "rgba(255,255,255,.40)", net: "VISA" },
  "Chase Freedom Flex": { b: "freedom", sub: "FLEX", bg: "linear-gradient(120deg,#8e97a6,#e6e9ee 50%,#7c8696)", fg: "#12305f", streak: "rgba(255,255,255,.65)", sub2: "#1f6fd0", net: "mc" },
  "Amex Hilton Honors": { b: "Hilton Honors", sub: "AMERICAN EXPRESS", plain: true, bg: "linear-gradient(120deg,#eef1f6,#ffffff 50%,#c4cfe0)", fg: "#0b3a7a", streak: "rgba(11,58,122,.14)", net: "AMEX", sm: true },
  "Chase IHG Traveler": { b: "IHG One Rewards", sub: "TRAVELER", plain: true, bg: "linear-gradient(120deg,#083e47,#12838c 55%,#0a2a31)", fg: "#fff", streak: "rgba(140,235,235,.40)", net: "mc" },
};
const DEFAULT_FAN = Object.keys(FACE);
const host = (u: string) => u.replace(/^https?:\/\/(www\.)?/, "").split("/")[0];

export default function Setup() {
  const [state, setState] = useState<State>();
  const [lookup, setLookup] = useState<Lookup>({ running: false, steps: [] });
  const [msg, setMsg] = useState("");
  const [saved, setSaved] = useState(0);
  // Previews live only in this browser tab; the screenshots are never stored.
  const [previews, setPreviews] = useState<string[]>([]);
  const refresh = useCallback(async () => {
    setState(await fetch("/api/state").then((r) => r.json()));
    setLookup(await fetch("/api/setup").then((r) => r.json()));
  }, []);
  useEffect(() => { refresh(); const t = setInterval(refresh, 1500); return () => clearInterval(t); }, [refresh]);
  if (!state) return <main className="su" />;

  async function upload(e: React.ChangeEvent<HTMLInputElement>) {
    const files = [...(e.target.files ?? [])];
    if (!files.length) return;
    setPreviews(files.map((f) => URL.createObjectURL(f)));
    setMsg("Reading your screenshot. I only read card names, never numbers…");
    const body = new FormData();
    for (const f of files) body.append("image", f);
    const r = await fetch("/api/wallet", { method: "POST", body }).then((x) => x.json()).catch(() => ({ error: "Upload failed." }));
    setMsg(r.error ?? "");
    e.target.value = "";
    await refresh();
  }
  const json = (url: string, body: unknown) => fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).then((r) => r.json());
  const answer = async (id: string, choice: string) => { await json("/api/wallet", { id, choice }); await refresh(); };
  const start = async () => { await fetch("/api/setup", { method: "POST" }); await refresh(); };
  const save = async () => { const n = state!.ruleProposals.length; await json("/api/rules", { approve: true }); setSaved(n); await refresh(); };

  const fan = (state.walletImported ? state.wallet.map((c) => c.name) : DEFAULT_FAN).slice(0, 8);
  const cash = state.wallet.filter((c) => c.kind === "cash");
  const points = state.wallet.filter((c) => c.kind !== "cash");
  const walletReady = state.walletImported && state.walletQuestions.length === 0;
  const lookedUp = lookup.steps.length > 0 && !lookup.running;
  const byCard = new Map<string, State["ruleProposals"]>();
  for (const r of state.ruleProposals) byCard.set(r.card, [...(byCard.get(r.card) ?? []), r]);

  return (
    <main className="su">
      <section className="su-hero">
        <div className="su-fan" aria-hidden="true">
          {fan.map((name, i) => {
            const f = FACE[name] ?? { b: name, plain: true, bg: "linear-gradient(135deg,#555,#222)", fg: "#fff", streak: "rgba(255,255,255,.2)", net: "" };
            const d = i - (fan.length - 1) / 2;
            return <div className="cc" key={name} style={{ left: 428 + d * 121, top: d * d * 5, background: f.bg, color: f.fg, transform: `rotate(${d * 5.5}deg)`, ["--streak" as string]: f.streak, ["--sub" as string]: f.sub2 ?? "inherit" }}>
              <div className={`brand ${f.plain ? "plain" : ""}`}>{f.b}<small>{f.sub}</small></div>
              <span className="chipx" /><span className="nm">A. SAMPLE</span>
              <span className={`net ${f.net === "mc" ? "mc" : ""} ${f.sm ? "sm" : ""}`}>{f.net === "mc" ? "" : f.net}</span>
            </div>;
          })}
        </div>
        <div className="su-q" aria-hidden="true">?</div>
        <div className="su-ask">
          <h1>Which card should I use at checkout?</h1>
          <button onClick={() => document.getElementById("step1")?.scrollIntoView({ behavior: "smooth" })}>Set up SwipeWise <span>↓</span></button>
        </div>
      </section>

      <div className="su-body">
        <section className="su-step" id="step1">
          <span className="su-n">STEP 1</span>
          <h2>Welcome to SwipeWise. What credit cards do you have?</h2>
          <p>Send a screenshot of your Apple Wallet. I only read card names. I never read or keep card numbers.</p>
          <div className="su-actions">
            <label className="upload">{state.walletImported ? "Upload again" : "Upload Wallet screenshot"}<input id="wallet-file" type="file" accept="image/*" multiple onChange={upload} /></label>
            {msg && <p>{msg}</p>}
          </div>
          {previews.length > 0 && <div className="su-shots">{previews.map((src, i) => <figure key={i}><img src={src} alt={`Wallet screenshot ${i + 1}`} /><figcaption>digits hidden</figcaption></figure>)}</div>}
          {state.walletImported && (previews.length === 0 || !msg) && <>
            <p><strong>I found {state.wallet.length} cards.</strong> {cash.length} earn cash back. {points.length} earn points; a point has no official dollar value, so I do not compare those.</p>
            <div className="su-cards">{cash.map((c) => <span className="su-chip" key={c.name}>{c.name}</span>)}{points.map((c) => <span className="su-chip pts" key={c.name}>{c.name} · points</span>)}</div>
          </>}
          {state.walletQuestions.map((q) => <div className="question" key={q.id}>
            <strong>I am not sure about this one. Which card is it?</strong>
            <p>I see: {q.seen}</p>
            <div className="choices">
              {q.options.map((o) => <button key={o} className="ghost" onClick={() => answer(q.id, o)}>{o}</button>)}
              <button className="ghost" onClick={() => answer(q.id, "other")}>Another credit card</button>
              <button className="ghost" onClick={() => answer(q.id, "skip")}>Not a credit card</button>
            </div>
          </div>)}
        </section>

        <section className={`su-step ${walletReady ? "" : "off"}`} id="step2">
          <span className="su-n">STEP 2</span>
          <h2>I read your cash back rates from each issuer’s own website.</h2>
          <p>In a cloud browser (Notte). I never answer a rate from memory: every rate must come with the exact sentence from the issuer’s page.</p>
          {lookup.steps.length === 0 && <div className="su-actions"><button id="start-lookup" disabled={!walletReady} onClick={start}>Read my cards’ rates</button></div>}
          <div className={lookup.steps.length ? "su-split" : ""}>
          {lookup.steps.length > 0 && <div className="su-live">
            <div className="su-livebar"><span className={lookup.running ? "dot on" : "dot"} />Notte cloud browser · {lookup.running ? "live" : "session closed"}{lookup.sessionId && <code>session {lookup.sessionId.slice(0, 8)}</code>}</div>
            {lookup.viewerUrl ? <iframe src={lookup.viewerUrl} title="Notte live browser" allow="clipboard-read; clipboard-write" /> : <div className="su-liveoff">{lookup.running ? "Starting the browser…" : "Done. The browser session is closed."}</div>}
          </div>}
          <div className="su-lines">
          {lookup.steps.map((s) => <div className={`su-line ${s.status}`} key={s.url}>
            <span>{s.status === "done" ? "✓" : s.status === "reading" ? "…" : s.status === "failed" ? "✕" : "·"}</span>
            <span><strong>{s.cards.join(", ")}</strong><br /><code>{s.url.replace(/^https?:\/\//, "")}</code></span>
            <span>{s.status === "done" ? `${s.rules} rates found` : s.status === "reading" ? "reading the page…" : s.status === "failed" ? "could not read" : "waiting"}</span>
          </div>)}
          </div>
          </div>
        </section>

        <section className={`su-step ${state.ruleProposals.length || saved ? "" : "off"}`} id="step3">
          <span className="su-n">STEP 3</span>
          <h2>Here is what I found. Please confirm.</h2>
          <p>Nothing is saved until you approve. Check each rate against the issuer’s sentence.</p>
          {[...byCard].map(([card, rules]) => <div className="su-rule" key={card}>
            <strong>{card}</strong>
            {rules.map((r, i) => <div key={i} style={{ marginTop: 8 }}>
              <strong>{r.pct}%</strong> on {r.label}{r.end ? ` · ${r.start} to ${r.end}` : ""}
              <q>“{r.quote}”</q><code>{host(r.source)}</code>
            </div>)}
          </div>)}
          {state.ruleProposals.length > 0 && lookedUp && <div className="su-actions"><button id="save-rules" onClick={save}>Confirm and save {state.ruleProposals.length} rates</button></div>}
          {saved > 0 && state.ruleProposals.length === 0 && <div className="su-done" id="done">✓ Saved {saved} rates, approved by you. You are set. Text me before you pay: “I’m at Trader Joe’s. Which card should I use?”</div>}
        </section>
      </div>
    </main>
  );
}
