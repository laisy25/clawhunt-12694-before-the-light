#!/usr/bin/env node
import { launchBrowser, startServer } from '../tests/browser-utils.mjs';
import { existsSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';

const outPath = process.argv[2]
  ? resolve(process.argv[2])
  : resolve(tmpdir(), 'before-the-light-full-check.webm');
const server = await startServer();
const browser = await launchBrowser();
const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
const page = await context.newPage();
page.on('pageerror', (error) => console.log('pageerror', error.message));
page.on('console', (message) => {
  if (message.type() === 'error') console.log('console-error', message.text());
});
try {
  await page.goto(`${server.url}?debug=1`, { waitUntil: 'networkidle' });
  await page.waitForFunction(() => document.documentElement.dataset.ready === 'true');
  await page.locator('#play-button').click();
  await page.waitForFunction(() => window.__film.getState().playing === true);
  await page.waitForTimeout(400);
  await page.locator('#play-button').click();
  await page.waitForFunction(() => window.__film.getState().playing === false);

  await page.locator('#export-button').click();
  await page.waitForFunction(() => document.getElementById('export-dialog').open === true);
  const started = Date.now();
  await page.locator('#export-full').click();
  await page.waitForFunction(() => document.getElementById('export-result').hidden === false, null, { timeout: 260000 });
  const result = await page.evaluate(() => window.__film.getState().lastExport);
  console.log('full export metadata:', result, 'elapsed', Math.round((Date.now() - started) / 1000), 's');
  const downloadPromise = page.waitForEvent('download', { timeout: 30000 });
  await page.locator('#export-save').click();
  const download = await downloadPromise;
  await download.saveAs(outPath);
  console.log('saved:', outPath, existsSync(outPath) ? statSync(outPath).size : 'missing');
} catch (error) {
  console.error('FULL EXPORT FAILED:', error.message);
  process.exitCode = 1;
} finally {
  await context.close();
  await browser.close();
  server.stop();
}
