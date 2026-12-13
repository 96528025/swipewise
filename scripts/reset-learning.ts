// Forget what the agent learned from statements (merchant facts and lessons) and clear the demo bank's disputes,
// so the before/after eval can be repeated from scratch. Keeps the wallet, the sourced rules and run history.
//   npm run reset:learning
import { update } from "@/lib/store";
import { resetBank } from "@/lib/bank/data";
import { writeMemory } from "@/lib/cards/engine";
update((db) => {
  db.merchantFacts = [];
  db.proposals = [];
  db.audits = [];
  db.seenTx = [];
  db.lessons = db.lessons.filter((l) => l.choreId !== "reconcile-rewards");
});
resetBank();
writeMemory();
console.log("Learning reset.");
