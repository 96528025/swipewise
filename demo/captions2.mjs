import { chromium } from "playwright-core";
const out = process.argv[2];
const b = await chromium.launch({ channel: "chrome", headless: true });
const page = await b.newPage({ viewport: { width: 1920, height: 1080 } });
for (const s of ["c1", "c2", "c3", "s1", "s2-1", "s2-2", "s2-3", "s2-4", "s3"]) { await page.goto(`file://${process.cwd()}/demo/captions2.html?s=${s}`); await page.screenshot({ path: `${out}/${s}.png` }); }
await b.close();
