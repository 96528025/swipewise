// Check the bank once a day for newly posted purchases.
//   npm run daily            # check now, then every 24 hours while this keeps running
//   npm run daily -- 0.01    # same, every 0.01 hours (for a demo)
// Nothing is auto-approved here: proposed updates and claims wait for you in the app or over iMessage.
// For a real deployment, run `npm run chore -- reconcile-rewards` from cron or launchd instead of keeping this open.
import { runChore } from "@/lib/agent/run";

const hours = Number(process.argv[2] ?? 24);
for (;;) {
  const run = await runChore("reconcile-rewards");
  console.log(`${new Date().toISOString()} ${run.status}: ${(run.summary ?? run.error ?? "").slice(0, 300)}`);
  await new Promise((r) => setTimeout(r, hours * 3600_000));
}
