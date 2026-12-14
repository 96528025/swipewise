import { chromium } from "playwright-core";
const out = process.argv[2];
const b = await chromium.launch({ channel: "chrome", headless: true });
const page = await b.newPage({ viewport: { width: 1920, height: 1080 } });
for (const n of [1, 2, 3, 4]) { await page.goto(`file://${process.cwd()}/demo/captions.html?p=${n}`); await page.screenshot({ path: `${out}/cap${n}.png` }); }
await b.close();
