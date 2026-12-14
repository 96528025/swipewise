// Bottom caption bars for the setup part, rendered as transparent PNGs.
import { chromium } from "playwright-core";
const out = process.argv[2];
const lines = [
  "I have eight credit cards. Every quarter the 5% categories change. At the register I never remember which card to use. Swipewise tells me, and proves it.",
  "Setup takes one screenshot of my Apple Wallet. It reads card names only, and asks me when it is not sure.",
  "It reads each issuer’s own page in a Notte cloud browser and keeps the exact sentence.",
  "I confirm every rate. No rule, no number.",
];
const b = await chromium.launch({ channel: "chrome", headless: true });
const page = await b.newPage({ viewport: { width: 1920, height: 1080 } });
for (let i = 0; i < lines.length; i++) {
  await page.setContent(`<body style="margin:0;background:transparent"><div style="position:absolute;left:0;right:0;bottom:0;min-height:120px;background:rgba(25,25,33,.93);color:#fff;font:600 34px/1.3 system-ui;display:flex;align-items:center;justify-content:center;text-align:center;padding:18px 120px;box-sizing:border-box">${lines[i]}</div></body>`);
  await page.screenshot({ path: `${out}/sub${i}.png`, omitBackground: true });
}
await b.close();
