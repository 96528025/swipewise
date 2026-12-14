// Record the REAL setup screen being used: real upload, real issuer lookups in Notte, real save.
// Frames are taken every 200 ms while something is happening and every 1.6 s while waiting, so waits play 8x faster.
import { chromium } from "playwright-core";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
const out = process.argv[2], token = process.env.APP_TOKEN;
fs.mkdirSync(out, { recursive: true });
const dl = path.join(os.homedir(), "Downloads");
const shots = fs.readdirSync(dl).filter((f) => /^Screenshot 2026-12-13 at 2\.4[34]/.test(f)).map((f) => path.join(dl, f));
const browser = await chromium.launch({ channel: "chrome", headless: true });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1.5 });
let n = 0, every = 200, stop = false;
const loop = (async () => { while (!stop) { const t = Date.now(); await page.screenshot({ path: `${out}/f${String(n++).padStart(5, "0")}.jpg`, type: "jpeg", quality: 88 }).catch(() => {}); await new Promise((r) => setTimeout(r, Math.max(0, every - (Date.now() - t)))); } })();
const sleep = (ms) => page.waitForTimeout(ms);
const log = (m) => console.log(`[${n}] ${m}`);
// Start from a clean first-time state: no imported wallet, no earlier lookup on screen.
for (const u of ["/api/wallet", "/api/setup"]) await fetch(`http://localhost:3000${u}`, { method: "DELETE", headers: { cookie: `app_token=${token}` } });
await page.goto(`http://localhost:3000/setup?token=${token}`);
await page.waitForSelector(".su-hero");
await sleep(3500);
await page.click(".su-ask button"); await sleep(2200);
log("upload " + shots.length);
await page.setInputFiles("#wallet-file", shots);
await sleep(4000); every = 1600;
await page.waitForFunction(() => document.querySelector(".su-cards") && !/Reading your screenshot/.test(document.body.innerText), null, { timeout: 150000 }); every = 200; await sleep(2500);
// Answer "which card is this?" the way the owner did earlier.
for (let i = 0; i < 12; i++) {
  const q = page.locator(".question").first();
  if (!(await q.count())) break;
  await q.scrollIntoViewIfNeeded();
  const seen = (await q.locator("p").innerText()).toLowerCase();
  const pick = async (re) => { const b = q.locator("button", { hasText: re }).first(); if (await b.count()) { await b.hover(); await sleep(500); await b.click(); return true; } return false; };
  let done = false;
  if (/hilton/.test(seen)) done = await pick(/^Amex Hilton Honors$/);
  else if (/chase/.test(seen) && /(silver|grey|gray)/.test(seen)) done = await pick(/IHG Traveler/);
  if (!done) await pick(/Not a credit card/);
  log("answered: " + seen.slice(0, 60));
  await sleep(1300);
}
await sleep(1500);
await page.locator("#step2").scrollIntoViewIfNeeded(); await page.evaluate(() => document.getElementById("step2").scrollIntoView({ behavior: "smooth", block: "start" })); await sleep(1500);
await page.hover("#start-lookup"); await sleep(600); await page.click("#start-lookup"); log("lookup started");
await sleep(1500); await page.evaluate(() => document.getElementById("step2").scrollIntoView({ behavior: "smooth", block: "start" })); await sleep(2500); every = 1000;
await page.waitForFunction(() => { const l = [...document.querySelectorAll(".su-line")]; return l.length > 0 && l.every((x) => x.classList.contains("done") || x.classList.contains("failed")); }, null, { timeout: 420000 });
every = 200; log("lookup finished"); await sleep(2500);
await page.evaluate(() => document.getElementById("step3").scrollIntoView({ behavior: "smooth", block: "start" })); await sleep(3000);
await page.waitForSelector("#save-rules", { timeout: 30000 });
const h = await page.evaluate(() => document.documentElement.scrollHeight);
for (let y = await page.evaluate(() => scrollY); y < h - 720; y += 90) { await page.evaluate((v) => scrollTo({ top: v }), y); await sleep(220); }
await page.locator("#save-rules").scrollIntoViewIfNeeded(); await sleep(1200);
await page.hover("#save-rules"); await sleep(700); await page.click("#save-rules"); log("saved");
await page.waitForSelector("#done", { timeout: 30000 }); await page.locator("#done").scrollIntoViewIfNeeded(); await sleep(4500);
stop = true; await loop; await browser.close();
console.log("frames", n);
