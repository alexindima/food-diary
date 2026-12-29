import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { chromium } from '@playwright/test';

const assets = new URL('../src/phone/', import.meta.url);
const mark = readFileSync(new URL('../assets/images/header/logo-mask.svg', import.meta.url), 'utf8')
    .replace('<svg ', '<svg x="124" y="74" width="264" height="264" ')
    .replaceAll('fill="#000"', 'fill="#fff"');
// Outline DEV to keep the lettering independent of local fonts, within Android's maskable circle.
const icon = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
  <defs>
    <linearGradient id="orange" x2="0" y2="1">
      <stop stop-color="#ff8c23"/>
      <stop offset="1" stop-color="#e3470c"/>
    </linearGradient>
  </defs>
  <rect width="512" height="512" fill="url(#orange)"/>
  ${mark.trim()}
  <rect x="140" y="339" width="232" height="88" rx="44" fill="#fff"/>
  <g fill="#c23c07" transform="translate(169 355)">
    <path fill-rule="evenodd" d="M0 0h22Q51 0 51 28T22 56H0ZM16 14v28h6q13 0 13-14T22 14Z"/>
    <path d="M59 0h45v14H75v7h25v13H75v8h29v14H59Z"/>
    <path d="M109 0h18l13 38 13-38h18l-21 56h-20Z"/>
  </g>
</svg>`;
mkdirSync(new URL('images/header/', assets), { recursive: true });
mkdirSync(new URL('pwa/', assets), { recursive: true });
writeFileSync(new URL('images/header/logo.svg', assets), `${icon}\n`);

const browser = await chromium.launch({ channel: 'chrome', headless: true });
try {
    const page = await browser.newPage({ deviceScaleFactor: 1 });
    for (const size of [180, 192, 512]) {
        const filename = size === 180 ? 'app-icon-180x180.png' : `local-${size}.png`;
        await page.setViewportSize({ width: size, height: size });
        await page.setContent(`<style>body{margin:0}svg{display:block}</style>${icon}`);
        await page.screenshot({ path: fileURLToPath(new URL(`pwa/${filename}`, assets)) });
    }
} finally {
    await browser.close();
}
