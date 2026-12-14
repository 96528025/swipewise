// Demo helper: rewind to the saved "two days later" snapshot, then start the daily check the way a scheduler would.
// The agent messages the human by itself; nobody asks it anything.
//   npm run demo:day
import fs from "node:fs";
import path from "node:path";
const dir = process.env.DATA_DIR ?? path.join(process.cwd(), ".data");
const snap = path.join(dir, "demo-snapshot.json");
if (!fs.existsSync(snap)) throw new Error("No snapshot at " + snap);
fs.copyFileSync(snap, path.join(dir, "db.json"));
const r = await fetch("http://localhost:3000/api/runs", { method: "POST", headers: { "Content-Type": "application/json", cookie: `app_token=${process.env.APP_TOKEN ?? ""}` }, body: JSON.stringify({ choreId: "reconcile-rewards" }) });
console.log(r.ok ? "Daily check started. Watch your phone: messages arrive in about a minute." : `Could not start: ${r.status}`);
