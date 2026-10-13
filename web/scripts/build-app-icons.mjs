import { readFileSync, mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const web = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const styles = readFileSync(resolve(web, "src/style.css"), "utf8");
const frame = styles.match(/^\.brand-symbol-frame \{[\s\S]*?^\}/m)?.[0];
const symbol = styles.match(/^\.brand-symbol \{[\s\S]*?^\}/m)?.[0];
if (!frame || !symbol) throw new Error("Missing canonical system brand styles");
const artwork = readFileSync(
  resolve(web, "public/brand/praxisrx-symbol-light.png"),
);
const output = resolve(web, "public/brand");
mkdirSync(output, { recursive: true });

// Export the existing light header tile, including its border, bevel and shadow.
// The original artwork stays untouched; transparent padding leaves room for the
// shadow instead of adding a second background around the rounded frame.
const html = `<!doctype html><html><head><style>
  * { box-sizing: border-box; }
  html, body { margin: 0; background: transparent; }
  .app-icon { width: 56px; height: 56px; display: grid; place-items: center; }
  ${frame}
  ${symbol}
</style></head><body><div class="app-icon"><span class="brand-symbol-frame">
  <img class="brand-symbol" src="data:image/png;base64,${artwork.toString("base64")}" alt="">
</span></div></body></html>`;

const browser = await chromium.launch({ headless: true });
try {
  for (const size of [192, 512]) {
    const page = await browser.newPage({
      viewport: { width: 1280, height: 900 },
      deviceScaleFactor: size / 56,
    });
    try {
      await page.setContent(html);
      await page.locator("img").evaluate((image) => image.decode());
      const bytes = await page.locator(".app-icon").screenshot({
        omitBackground: true,
        path: resolve(output, `praxisrx-app-icon-${size}.png`),
      });
      if (bytes.readUInt32BE(16) !== size || bytes.readUInt32BE(20) !== size)
        throw new Error(`Unexpected installation icon dimensions: ${size}`);
      console.log(
        `Exported ${size}x${size} installation icon from header styles`,
      );
    } finally {
      await page.close();
    }
  }
} finally {
  await browser.close();
}
