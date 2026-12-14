// Chores the agent knows how to do. Add yours here: a target site, a task, and how to check it worked.
//
// The example runs end to end against ParaBank (https://parabank.parasoft.com), a public demo bank
// built for test automation. Money there is fake. Never point a chore at a real account or a real card.

export type Chore = {
  id: string;
  title: string;
  /** Where the human logs in during "Connect a site". */
  loginUrl: string;
  /** Where the agent starts. */
  startUrl: string;
  task: string;
  /** What the agent will try to pay. Used for the spend check and to verify the page before approval. */
  payment?: { payee: string; amountUsd: number };
  /** Yes/no question answered by Notte on the final page. The run only counts as a success if this passes. */
  successCheck: string;
  /** Templates have no safe public target yet: bring your own test site. */
  template?: boolean;
};

// The fake card portal served by this app at /bank. A Notte cloud browser needs a public URL,
// so set BANK_URL to your tunnel (e.g. https://xxxx.trycloudflare.com).
const BANK = (process.env.BANK_URL || process.env.APP_URL || "http://localhost:3000").replace(/\/$/, "");

export const chores: Chore[] = [
  {
    id: "reconcile-rewards",
    title: "Daily cash back check: predicted vs credited on newly posted purchases (CardHub demo)",
    loginUrl: `${BANK}/bank`,
    startUrl: `${BANK}/bank/activity`,
    task: [
      "You are my cash back agent. Your only goal is that I earn the most cash back I am entitled to.",
      "0. FIRST read the '5% bonus progress' table on the activity page and call record_bonus_progress once with every row",
      "   (card, earned, maximum, and the Earned / Maximum cell exactly as shown). Do this on every run, before anything else.",
      "1. Read EVERY posted transaction in the activity table and call record_posted_transactions once with all rows",
      "   (date, merchant exactly as shown, card, amount, posted category, rewards percent).",
      "   Only use the Posted activity table. Ignore the Pending section: pending purchases have no rewards yet.",
      "   The tool only examines rows that posted since my last check. If newTransactionsChecked is 0, nothing new posted: finish with success=true and say so.",
      "2. The tool returns two different things. Treat them differently:",
      "   - categoryMismatches: the bank codes that merchant differently than I guessed. That is not an error. Do NOT file anything. The tool sends each one to me as a proposed update with the statement row as evidence; you just list them.",
      "   - underpaid: the bank posted a category that earns a bonus on that card but credited a lower rate. That is cash back I am owed.",
      "3. For the underpaid purchase with the largest claimUsd (at most one per run): open its 'Report a rewards problem' link,",
      "   choose the reason 'Bonus category rate not applied', enter claimUsd in the claim field, and explain in one or two sentences which rate should have applied and why (use the tool's `why`).",
      "   Then call request_approval (action 'claim missing cash back', payee = the merchant exactly as shown on the page, amountUsd = claimUsd) and only then click 'Submit claim'. Report the case number.",
      "   If nothing is underpaid, file nothing and finish with success=true.",
      "If you see a sign-in form instead of the activity table, stop and tell me to reconnect the site. Never guess credentials.",
      "Finish summary: if a 5% maximum was reached, say so first. Then give the audit of the new transactions (cash back I predicted vs what was credited, and what explains the gap), then the proposed updates waiting for my approval (with the evidence), the amount claimed and the case number. Every statement you make must cite the row or rule it rests on.",
    ].join("\n"),
    successCheck: "Does the page either confirm that a rewards claim was filed with a case number, or show the posted activity table of the card portal?",
  },
  {
    id: "pay-electric-bill",
    title: "Pay the electric bill (ParaBank demo)",
    loginUrl: "https://parabank.parasoft.com/parabank/index.htm",
    startUrl: "https://parabank.parasoft.com/parabank/billpay.htm",
    task: [
      "Pay my electricity bill using the Bill Pay form.",
      "Payee: Bay Power & Light, 77 Grid St, San Francisco, CA 94107, phone 4155550100, account number 556677.",
      "Amount: 42.50. Pay from my first account.",
      "If you see a login form instead of Bill Pay, stop and tell me to reconnect the site. Never guess credentials.",
    ].join("\n"),
    payment: { payee: "Bay Power & Light", amountUsd: 42.5 },
    successCheck: "Does the page confirm that the bill payment to Bay Power & Light was completed?",
  },
  {
    id: "cancel-membership",
    title: "Cancel a membership (template)",
    loginUrl: "https://example.com/",
    startUrl: "https://example.com/account",
    task: "Cancel my gym membership. Decline every retention offer. Report the cancellation confirmation number.",
    successCheck: "Does the page confirm the membership is cancelled?",
    template: true,
  },
  {
    id: "dispute-charge",
    title: "Dispute a charge (template)",
    loginUrl: "https://example.com/",
    startUrl: "https://example.com/transactions",
    task: "Find the $19.99 charge from STREAMFLIX on Dec 2 and file a dispute: I cancelled on Nov 28. Report the case number.",
    successCheck: "Does the page confirm a dispute was filed?",
    template: true,
  },
];

export function getChore(id: string): Chore {
  const c = chores.find((x) => x.id === id);
  if (!c) throw new Error(`Unknown chore "${id}". Known: ${chores.map((x) => x.id).join(", ")}`);
  return c;
}
