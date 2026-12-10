#!/usr/bin/env node
// يولّد أيقونات PNG من SVG (يحتاج Playwright/Chromium المثبت). الناتج في app/icons ويُضاف للمستودع.
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const OUT = resolve(dirname(fileURLToPath(import.meta.url)), '../app/icons');

const svg = (pad) => `
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
  <rect width="512" height="512" fill="#8a4f12"/>
  <g transform="translate(256 256) scale(${pad}) translate(-256 -256)">
    <path d="M96 236L256 112l160 124v176a12 12 0 0 1-12 12H108a12 12 0 0 1-12-12z" fill="#fbe7c6"/>
    <path d="M256 216c-34 0-64 56-64 102a64 64 0 0 0 128 0c0-46-30-102-64-102z" fill="#8a4f12"/>
    <path d="M70 248L256 104l186 144" fill="none" stroke="#fbe7c6" stroke-width="28" stroke-linecap="round" stroke-linejoin="round"/>
  </g>
</svg>`;

const targets = [
  ['icon-192.png', 192, 1],
  ['icon-512.png', 512, 1],
  ['icon-maskable-512.png', 512, 0.78],
  ['apple-touch-icon.png', 180, 0.92],
];
const browser = await chromium.launch();
for (const [name, size, pad] of targets) {
  const page = await browser.newPage({ viewport: { width: size, height: size }, deviceScaleFactor: 1 });
  await page.setContent(`<style>html,body{margin:0}svg{display:block;width:${size}px;height:${size}px}</style>${svg(pad)}`);
  await page.screenshot({ path: resolve(OUT, name), clip: { x: 0, y: 0, width: size, height: size } });
  await page.close();
  console.log('wrote', name);
}
await browser.close();
