// Render demo/film.html to frames with the installed Chrome, then ffmpeg joins them into an mp4.
import { chromium } from "playwright-core";
import fs from "node:fs";
const out = process.argv[2], fps = 10, end = 75;
fs.mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ channel: "chrome", headless: true });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1.5 });
await page.goto(`file://${process.cwd()}/demo/film.html?render`);
for (let f = 0; f < end * fps; f++) {
  await page.evaluate((t) => window.seek(t), f / fps);
  await page.screenshot({ path: `${out}/f${String(f).padStart(4, "0")}.jpg`, type: "jpeg", quality: 90 });
}
await browser.close();
