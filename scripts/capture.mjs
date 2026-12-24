#!/usr/bin/env node
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { launchBrowser, ROOT, startServer } from '../tests/browser-utils.mjs';

const evidence = join(ROOT, 'evidence');
await mkdir(evidence, { recursive: true });

const server = await startServer();
const browser = await launchBrowser();
const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });

async function dismissHint() {
  await page.evaluate(() => document.getElementById('stage-hint')?.classList.add('is-hidden'));
}

async function setFrame(t, view = 'all') {
  await page.evaluate(({ t: time, view: nextView }) => {
    window.__film.pause();
    window.__film.setView(nextView);
    window.__film.seek(time);
    window.__film.repaint();
  }, { t, view });
  await page.waitForTimeout(180);
}

async function saveCanvas(name) {
  const dataUrl = await page.evaluate(() => document.getElementById('film-canvas').toDataURL('image/png'));
  const base64 = dataUrl.split(',')[1];
  await writeFile(join(evidence, name), Buffer.from(base64, 'base64'));
  console.log(`canvas ${name}`);
}

try {
  await page.goto(`${server.url}?debug=1`, { waitUntil: 'networkidle' });
  await page.waitForFunction(() => document.documentElement.dataset.ready === 'true');
  await dismissHint();
  await setFrame(0);
  await page.screenshot({ path: join(evidence, 'ui-01-title.png') });
  await saveCanvas('frame-00-title.png');

  await setFrame(141.5);
  await saveCanvas('frame-141-egret.png');

  await setFrame(151.2, 'lan');
  await page.screenshot({ path: join(evidence, 'ui-02-countdown-lan.png') });
  await saveCanvas('frame-151-countdown.png');

  await setFrame(170.5);
  await saveCanvas('frame-170-silence.png');

  await setFrame(180.8);
  await saveCanvas('frame-181-lamp-off.png');

  await setFrame(201);
  await saveCanvas('frame-201-end.png');

  await setFrame(151.2, 'shen');
  await saveCanvas('frame-151-shen.png');

  await page.goto(`${server.url}?debug=1&t=139.5&view=lan`, { waitUntil: 'networkidle' });
  await page.waitForFunction(() => document.documentElement.dataset.ready === 'true');
  await dismissHint();
  await page.screenshot({ path: join(evidence, 'ui-03-deeplink.png') });
  console.log('screenshots written');
} finally {
  await browser.close();
  server.stop();
}
