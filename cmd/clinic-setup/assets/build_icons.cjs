// Build-only. Reuse the exact icon library already installed for the web app.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { createRequire } = require('node:module');
const webRequire = createRequire(path.resolve(__dirname, '../../../web/package.json'));
const React = webRequire('react');
const { renderToStaticMarkup } = webRequire('react-dom/server');
const lucide = webRequire('lucide-react');
const { chromium } = webRequire('@playwright/test');
const packageRoot = path.dirname(webRequire.resolve('lucide-react/package.json'));
const packageInfo = JSON.parse(fs.readFileSync(path.join(packageRoot, 'package.json'), 'utf8'));
const icons = { languages: 'Languages', sun: 'Sun', moon: 'Moon', copy: 'Copy', check: 'Check', eye: 'Eye', 'eye-off': 'EyeOff' };
const output = path.join(__dirname, 'icons');
const hash = value => crypto.createHash('sha256').update(value).digest('hex');

async function main() {
  if (packageInfo.version !== '0.468.0') throw new Error(`Inspect new lucide version ${packageInfo.version} before rebuilding native assets`);
  fs.mkdirSync(output, { recursive: true });
  const license = fs.readFileSync(path.join(packageRoot, 'LICENSE'));
  fs.writeFileSync(path.join(output, 'LICENSE.txt'), license);
  const provenance = { package: 'lucide-react', version: packageInfo.version, license: packageInfo.license, renderer: 'existing Playwright Chromium', playwrightVersion: webRequire('@playwright/test/package.json').version, renderedBundle: 'web/node_modules/lucide-react/dist/cjs/lucide-react.js', renderedBundleSHA256: hash(fs.readFileSync(webRequire.resolve('lucide-react'))), sourceSize: 24, pngSize: 128, strokeWidth: 2, assets: [] };
  const browser = await chromium.launch({ headless: true });
  provenance.chromiumVersion = browser.version();
  try {
    const page = await browser.newPage({ viewport: { width: 128, height: 128 }, deviceScaleFactor: 1 });
    for (const [name, exportName] of Object.entries(icons)) {
      const source = path.join(packageRoot, `dist/esm/icons/${name}.js`);
      const sourceData = fs.readFileSync(source);
      const svg = renderToStaticMarkup(React.createElement(lucide[exportName], { size: 128, color: '#000000', strokeWidth: 2 }));
      fs.writeFileSync(path.join(output, `${name}.svg`), svg + '\n');
      await page.setContent(`<html><head><style>html,body{margin:0;background:transparent}svg{display:block}</style></head><body>${svg}</body></html>`);
      const png = await page.screenshot({ omitBackground: true, clip: { x: 0, y: 0, width: 128, height: 128 } });
      fs.writeFileSync(path.join(output, `${name}.png`), png);
      provenance.assets.push({ name, export: exportName, source: `web/node_modules/lucide-react/dist/esm/icons/${name}.js`, sourceSHA256: hash(sourceData), svgSHA256: hash(Buffer.from(svg + '\n')), pngSHA256: hash(png), bytes: png.length });
    }
  } finally { await browser.close(); }
  fs.writeFileSync(path.join(__dirname, 'icon-provenance.json'), JSON.stringify(provenance, null, 2) + '\n');
  process.stdout.write(`Generated ${Object.keys(icons).length} licensed Lucide icon masks from ${packageInfo.name} ${packageInfo.version}\n`);
}
main().catch(error => { process.stderr.write(String(error) + '\n'); process.exitCode = 1; });
