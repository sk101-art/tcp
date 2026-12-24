// Screenshots of the deployed replay demo. Usage: node screenshots.mjs <base-url> <out-dir>
import { chromium } from "@playwright/test";
const [base, out] = process.argv.slice(2);
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: 1360, height: 900 } });
await p.goto(base + "/", { waitUntil: "networkidle" });
await p.waitForSelector("#debate .turn");
await p.screenshot({ path: `${out}/overview.png`, fullPage: true });
await p.locator("#theater").screenshot({ path: `${out}/theater-s1.png` });
await p.selectOption("#scenario", "s3");
await p.waitForSelector("#debate .veto");
await p.waitForTimeout(500);
await p.locator("#theater").screenshot({ path: `${out}/theater-s3-veto.png` });
await b.close();
console.log("done");
