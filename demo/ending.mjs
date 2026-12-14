import { chromium } from "playwright-core";
const out = process.argv[2];
const b = await chromium.launch({ channel: "chrome" });
const p = await b.newPage({ viewport: { width: 1920, height: 1080 } });
for (const n of [1, 2, 3]) {
  await p.goto(`file://${process.cwd()}/demo/ending.html#${n}`);
  await p.reload(); await p.waitForTimeout(700);
  await p.screenshot({ path: `${out}/e${n}.png` });
}
await b.close();
