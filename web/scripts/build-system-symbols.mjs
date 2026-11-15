import { readFileSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const web = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const output = resolve(web, "src/assets");
mkdirSync(output, { recursive: true });

// The shell displays the original artwork at 40 CSS pixels. Keep three device
// pixels per CSS pixel and bundle it inline so a cold load has no image round trip.
const browser = await chromium.launch({ headless: true });
try {
  const page = await browser.newPage();
  for (const theme of ["light", "dark"]) {
    const name = `praxisrx-symbol-${theme}.png`;
    const source = readFileSync(resolve(web, "public/brand", name));
    const data = await page.evaluate(async (base64) => {
      const image = new Image();
      image.src = `data:image/png;base64,${base64}`;
      await image.decode();
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = 120;
      const context = canvas.getContext("2d");
      context.imageSmoothingQuality = "high";
      context.drawImage(image, 0, 0, 120, 120);
      return canvas.toDataURL("image/png").split(",")[1];
    }, source.toString("base64"));
    const bytes = Buffer.from(data, "base64");
    writeFileSync(resolve(output, name), bytes);
    console.log(`${name}: ${source.length} -> ${bytes.length} bytes`);
  }
} finally {
  await browser.close();
}
