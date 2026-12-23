import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { chromium, type Browser } from 'playwright-core';
import { env } from '../../config/env.js';
import { buildIdCardDocumentHtml, type CardLayoutConfig, type IdCardData } from './id-card-template.js';

const require = createRequire(import.meta.url);
let cachedFontCss: string | null = null;
let sharedBrowser: Browser | null = null;

function loadGujaratiFontFacesCss(): string {
  if (cachedFontCss !== null) return cachedFontCss;
  const weights = [400, 500, 600, 700] as const;
  const rules: string[] = [];
  for (const w of weights) {
    try {
      const fontPath = require.resolve(`@fontsource/noto-sans-gujarati/files/noto-sans-gujarati-gujarati-${w}-normal.woff2`);
      const b64 = fs.readFileSync(fontPath).toString('base64');
      rules.push(`@font-face { font-family: 'Noto Sans Gujarati'; font-weight: ${w}; font-style: normal; font-display: block; src: url('data:font/woff2;base64,${b64}') format('woff2'); }`);
    } catch {
      // Latin subset fallback or missing weight
    }
    try {
      const latinPath = require.resolve(`@fontsource/noto-sans-gujarati/files/noto-sans-gujarati-latin-${w}-normal.woff2`);
      const b64 = fs.readFileSync(latinPath).toString('base64');
      rules.push(`@font-face { font-family: 'Noto Sans Gujarati'; font-weight: ${w}; font-style: normal; font-display: block; src: url('data:font/woff2;base64,${b64}') format('woff2'); }`);
    } catch {
      // Optional
    }
  }
  cachedFontCss = rules.join('\n');
  return cachedFontCss;
}

function findChromiumExecutable(): string | undefined {
  if (env.CHROMIUM_EXECUTABLE_PATH && fs.existsSync(env.CHROMIUM_EXECUTABLE_PATH)) {
    return env.CHROMIUM_EXECUTABLE_PATH;
  }
  const candidates = [
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/usr/bin/google-chrome',
  ];
  return candidates.find((p) => fs.existsSync(p));
}

async function getBrowser(): Promise<Browser> {
  if (sharedBrowser && sharedBrowser.isConnected()) return sharedBrowser;
  const executablePath = findChromiumExecutable();
  sharedBrowser = await chromium.launch({
    headless: true,
    ...(executablePath ? { executablePath } : {}),
    args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage'],
  });
  return sharedBrowser;
}

export async function closePdfBrowser(): Promise<void> {
  if (sharedBrowser) {
    await sharedBrowser.close();
    sharedBrowser = null;
  }
}

export async function renderIdCardsPdf(
  cards: IdCardData[],
  layout: CardLayoutConfig = { preset: 'A6_4UP_A4', widthMm: 105, heightMm: 148 },
  bulkSheet = false,
): Promise<Buffer> {
  const html = buildIdCardDocumentHtml(cards, layout, loadGujaratiFontFacesCss(), bulkSheet);
  const browser = await getBrowser();
  const page = await browser.newPage();
  try {
    await page.setContent(html, { waitUntil: 'load' });
    await page.evaluate(async () => {
      await document.fonts.ready;
    });
    const pdfBytes = await page.pdf({
      printBackground: true,
      preferCSSPageSize: true,
      margin: { top: '0mm', right: '0mm', bottom: '0mm', left: '0mm' },
    });
    return Buffer.from(pdfBytes);
  } finally {
    await page.close();
  }
}

/** Utility used in tests/QA to render a PDF preview PNG (without external poppler). */
export async function renderIdCardsPreviewPng(cards: IdCardData[], outPath: string): Promise<void> {
  const html = buildIdCardDocumentHtml(cards, { preset: 'A6_4UP_A4', widthMm: 105, heightMm: 148 }, loadGujaratiFontFacesCss(), false);
  const browser = await getBrowser();
  const page = await browser.newPage({ viewport: { width: 460, height: 620 }, deviceScaleFactor: 2 });
  try {
    await page.setContent(html, { waitUntil: 'load' });
    await page.evaluate(async () => {
      await document.fonts.ready;
    });
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    await page.screenshot({ path: outPath, fullPage: true });
  } finally {
    await page.close();
  }
}
