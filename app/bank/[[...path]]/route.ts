// CardHub: a fake card portal for the demo, served by this app so the agent has a safe target.
// Plain server-rendered HTML with real forms, a login cookie and a missing-rewards claim flow. No real money, no real accounts.
import { postedTransactions, pendingTransactions, bonusProgress, advanceClock, disputes, fileDispute, resetBank } from "@/lib/bank/data";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
const usd = (n: number) => `$${n.toFixed(2)}`;

const page = (title: string, body: string, status = 200) =>
  new Response(
    `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)} · CardHub (demo)</title>
<style>
body{margin:0;font:15px/1.5 system-ui,sans-serif;background:#f3f1ea;color:#1c1b22}
header{background:#1c1b22;color:#fff;padding:14px 28px;display:flex;justify-content:space-between;align-items:center}
header b{font-size:18px;letter-spacing:-.4px} header span{font:12px ui-monospace,monospace;opacity:.75}
main{max-width:1080px;margin:28px auto;padding:0 20px}
.card{background:#fff;border:2px solid #1c1b22;border-radius:8px;padding:24px;box-shadow:4px 4px #1c1b22}
table{width:100%;border-collapse:collapse;font-size:14px} th,td{text-align:left;padding:9px 8px;border-bottom:1px solid #ddd}
th{font:600 12px ui-monospace,monospace;text-transform:uppercase;color:#555}
td.n{text-align:right;font-variant-numeric:tabular-nums}
label{display:block;font-weight:600;margin:14px 0 4px} input,select,textarea{font:inherit;padding:9px;border:1px solid #1c1b22;border-radius:4px;width:100%;max-width:420px}
button{font:inherit;font-weight:650;margin-top:18px;padding:10px 20px;background:#ffca5f;border:2px solid #1c1b22;border-radius:4px;box-shadow:2px 2px #1c1b22;cursor:pointer}
.tag{font:12px ui-monospace,monospace;background:#eee;padding:2px 6px;border-radius:3px} .ok{background:#d6f5df;padding:16px;border-radius:6px;border:1px solid #2c8a4b}
.muted{color:#666}
</style></head><body><header><b>CardHub</b><span>DEMO BANK · FAKE DATA · NO REAL MONEY</span></header><main>${body}</main></body></html>`,
    { status, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } },
  );

const redirect = (to: string, cookie?: string) =>
  new Response(null, { status: 303, headers: { Location: to, ...(cookie ? { "Set-Cookie": cookie } : {}) } });

const loggedIn = (req: Request) => /(?:^|;\s*)cardhub_session=demo/.test(req.headers.get("cookie") ?? "");

const loginPage = (error = "") =>
  page(
    "Sign in",
    `<div class="card" style="max-width:480px"><h1>Sign in to CardHub</h1>
<p class="muted">Demo portal. Username <b>demo</b>, password <b>demo</b>.</p>${error ? `<p style="color:#a32411">${esc(error)}</p>` : ""}
<form method="post" action="/bank/login"><label for="username">Username</label><input id="username" name="username" autocomplete="off">
<label for="password">Password</label><input id="password" name="password" type="password">
<button type="submit">Sign in</button></form></div>`,
  );

export async function GET(req: Request) {
  const url = new URL(req.url);
  const path = url.pathname.replace(/\/$/, "");
  if (path === "/bank/logout") return redirect("/bank", "cardhub_session=; Path=/bank; Max-Age=0");
  if (!loggedIn(req)) return path === "/bank" ? loginPage() : redirect("/bank");
  if (path === "/bank") return redirect("/bank/activity");

  if (path === "/bank/activity") {
    const filed = disputes();
    const transactions = postedTransactions();
    const pending = pendingTransactions();
    const rows = transactions
      .map((t) => {
        const d = filed.find((x) => x.txId === t.id);
        return `<tr><td>${t.date}</td><td>${esc(t.merchant)}</td><td>${esc(t.card)}</td><td class="n">${usd(t.amountUsd)}</td>
<td><span class="tag">${esc(t.category)}</span></td><td class="n">${t.rewardPct}%</td>
<td>${d ? `Claim filed · ${d.caseNumber}` : `<a href="/bank/problem?tx=${t.id}">Report a rewards problem</a>`}</td></tr>`;
      })
      .join("");
    return page(
      "Posted activity",
      `<div class="card"><h1>Posted activity</h1><p class="muted">All cards · December 2026 · ${transactions.length} posted transactions. "Rewards" is the effective rate the issuer credited for the category it assigned.</p>
<table><thead><tr><th>Date</th><th>Merchant</th><th>Card</th><th>Amount</th><th>Posted category</th><th>Rewards</th><th>Help</th></tr></thead><tbody>${rows}</tbody></table>
<h2 style="margin-top:28px">5% bonus progress · Oct - Dec</h2><p class="muted">Cash back earned at the 5% rate this quarter. Each card earns 5% on up to $1,500 of combined purchases, which is $75.00.</p>
<table id="bonus"><thead><tr><th>Card</th><th>5% categories</th><th>Earned / Maximum</th><th>Status</th></tr></thead><tbody>${bonusProgress().map((b) => `<tr><td>${esc(b.card)}</td><td>${esc(b.categories)}</td><td class="n">${usd(b.earnedUsd)} / ${usd(b.maxUsd)}</td><td>${b.earnedUsd >= b.maxUsd ? "Activated · maximum reached" : "Activated"}</td></tr>`).join("")}</tbody></table>
${pending.length ? `<h2 style="margin-top:28px">Pending</h2><p class="muted">Not posted yet. Category and rewards appear when the purchase posts, usually in 1-2 days.</p>
<table><thead><tr><th>Date</th><th>Merchant</th><th>Card</th><th>Amount</th><th>Status</th></tr></thead><tbody>${pending.map((t) => `<tr><td>${t.date}</td><td>${esc(t.merchant)}</td><td>${esc(t.card)}</td><td class="n">${usd(t.amountUsd)}</td><td>Pending</td></tr>`).join("")}</tbody></table>
<form method="post" action="/bank/advance"><button type="submit" style="background:#eee">Demo: skip ahead 2 days</button></form>` : ""}
<p class="muted" style="margin-top:16px"><a href="/bank/logout">Sign out</a></p></div>`,
    );
  }

  if (path === "/bank/problem") {
    const t = postedTransactions().find((x) => x.id === url.searchParams.get("tx"));
    if (!t) return page("Not found", `<div class="card"><h1>Transaction not found</h1><a href="/bank/activity">Back to activity</a></div>`, 404);
    const d = disputes().find((x) => x.txId === t.id);
    if (d) return page("Rewards claim filed", `<div class="card"><div class="ok"><h1>Rewards claim already filed</h1><p>Case number <b>${d.caseNumber}</b> for ${esc(t.merchant)}, ${usd(t.amountUsd)}.</p></div><p><a href="/bank/activity">Back to activity</a></p></div>`);
    return page(
      "Missing rewards claim",
      `<div class="card"><h1>Missing rewards claim</h1><p class="muted">Use this when a purchase earned less than your card's rate for its posted category.</p>
<table><tbody><tr><th>Transaction</th><td>${t.id}</td></tr><tr><th>Date</th><td>${t.date}</td></tr><tr><th>Merchant</th><td>${esc(t.merchant)}</td></tr>
<tr><th>Card</th><td>${esc(t.card)}</td></tr><tr><th>Amount</th><td>${usd(t.amountUsd)}</td></tr><tr><th>Posted category</th><td>${esc(t.category)}</td></tr>
<tr><th>Rewards credited</th><td>${t.rewardPct}% (${usd((t.amountUsd * t.rewardPct) / 100)})</td></tr></tbody></table>
<form method="post" action="/bank/problem"><input type="hidden" name="tx" value="${t.id}">
<label for="reason">Reason</label><select id="reason" name="reason"><option value="">Choose a reason</option><option>Bonus category rate not applied</option><option>Wrong category assigned</option><option>Rewards missing entirely</option><option>Other</option></select>
<label for="claim">Cash back you are claiming (USD)</label><input id="claim" name="claim" inputmode="decimal" placeholder="0.00">
<label for="details">Details</label><textarea id="details" name="details" rows="3" placeholder="Which rate should have applied, and why?"></textarea>
<div><button type="submit">Submit claim</button></div></form><p><a href="/bank/activity">Back to activity</a></p></div>`,
    );
  }
  return page("Not found", `<div class="card"><h1>Page not found</h1><a href="/bank/activity">Back to activity</a></div>`, 404);
}

export async function POST(req: Request) {
  const path = new URL(req.url).pathname.replace(/\/$/, "");
  const form = await req.formData();
  if (path === "/bank/login") {
    if (form.get("username") === "demo" && form.get("password") === "demo")
      return redirect("/bank/activity", "cardhub_session=demo; Path=/bank; HttpOnly; SameSite=Lax; Max-Age=86400");
    return loginPage("Wrong username or password.");
  }
  if (path === "/bank/advance") {
    advanceClock();
    return redirect("/bank/activity");
  }
  if (path === "/bank/reset") {
    resetBank();
    return redirect("/bank/activity");
  }
  if (!loggedIn(req)) return redirect("/bank");
  if (path === "/bank/problem") {
    const t = postedTransactions().find((x) => x.id === form.get("tx"));
    const reason = String(form.get("reason") ?? "");
    if (!t) return page("Not found", `<div class="card"><h1>Transaction not found</h1></div>`, 404);
    if (!reason) return page("Missing rewards claim", `<div class="card"><h1>Choose a reason</h1><p>A reason is required. <a href="/bank/problem?tx=${t.id}">Go back</a></p></div>`, 400);
    const claim = Number(String(form.get("claim") ?? "").replace(/[$,\s]/g, ""));
    if (!Number.isFinite(claim) || claim <= 0 || claim > t.amountUsd)
      return page("Missing rewards claim", `<div class="card"><h1>Enter the cash back you are claiming</h1><p>It must be more than $0 and no more than the purchase amount. <a href="/bank/problem?tx=${t.id}">Go back</a></p></div>`, 400);
    const d = disputes().find((x) => x.txId === t.id) ?? fileDispute(t.id, reason, String(form.get("details") ?? ""), claim);
    return page(
      "Rewards claim filed",
      `<div class="card"><div class="ok"><h1>Rewards claim filed</h1><p>Your claim for <b>${usd(d.claimUsd)}</b> of missing cash back on <b>${esc(t.merchant)}</b> (${esc(t.card)}) was submitted. Reason: ${esc(d.reason)}.</p>
<p>Case number <b>${d.caseNumber}</b>. If approved, the cash back posts in 1-2 billing cycles.</p></div><p><a href="/bank/activity">Back to activity</a></p></div>`,
    );
  }
  return redirect("/bank");
}
