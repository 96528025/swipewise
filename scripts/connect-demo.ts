// Sign in to the CardHub DEMO portal (demo / demo) and save the session to the Notte profile.
// Only for the fake bank in this repo. For any real site, use `npm run connect` and log in yourself.
//   npm run connect:demo
import { ensureProfile, startLoginSession, stopSession, notte } from "@/lib/notte";
import { getChore } from "@/lib/agent/chores";
import { update, now } from "@/lib/store";

const chore = getChore("reconcile-rewards");
const profileId = await ensureProfile();
const { sessionId } = await startLoginSession(profileId, chore.loginUrl);
try {
  const n = notte().sessions;
  await n.execute(sessionId, { type: "fill", selector: "#username", value: "demo" });
  await n.execute(sessionId, { type: "fill", selector: "#password", value: "demo" });
  await n.execute(sessionId, { type: "click", selector: "button[type=submit]" });
  const page = await n.scrape(sessionId, {});
  const ok = String((page as { markdown?: string }).markdown ?? "").includes("Posted activity");
  console.log(ok ? "Signed in to CardHub demo." : "Sign-in did not reach the activity page.");
  if (!ok) process.exitCode = 1;
} finally {
  await stopSession(sessionId); // persist=true: cookies are saved to the profile now
}
if (!process.exitCode) {
  update((db) => {
    db.sites = db.sites.filter((s) => s.id !== chore.id);
    db.sites.push({ id: chore.id, userId: "me", name: chore.title, loginUrl: chore.loginUrl, connectedAt: now() });
  });
  console.log(`Saved to profile ${profileId}. Run: npm run chore -- ${chore.id}`);
}
process.exit();
