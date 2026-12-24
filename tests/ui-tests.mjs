#!/usr/bin/env node
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join, relative } from 'node:path';
import { launchBrowser, ROOT, sleep, startServer } from './browser-utils.mjs';

const evidence = join(ROOT, 'evidence');
await mkdir(evidence, { recursive: true });

const results = [];
async function check(name, fn) {
  const started = Date.now();
  try {
    const detail = await fn();
    results.push({ name, ok: true, ms: Date.now() - started, detail: detail === undefined ? null : detail });
    console.log(`PASS ${name}`);
  } catch (error) {
    results.push({ name, ok: false, ms: Date.now() - started, error: error.message });
    console.error(`FAIL ${name}\n  ${error.message}`);
  }
}

function externalRequests(requests, origin) {
  return requests.filter((url) => {
    if (url.startsWith('data:') || url.startsWith('blob:')) return false;
    try {
      return new URL(url).origin !== origin;
    } catch (error) {
      return true;
    }
  });
}

async function waitReady(page) {
  await page.waitForFunction(() => document.documentElement.dataset.ready === 'true', null, { timeout: 15000 });
}

async function getState(page) {
  return page.evaluate(() => window.__film.getState());
}

async function reset(page, t = 0, view = 'all') {
  await page.evaluate(({ time, nextView }) => {
    window.__film.pause();
    window.__film.seek(time);
    window.__film.setView(nextView);
    window.__film.setMuted(false);
    window.__film.repaint();
  }, { time: t, nextView: view });
  await page.waitForTimeout(80);
}

const server = await startServer();
const browser = await launchBrowser();
const report = {
  kind: 'browser-check',
  generatedAt: new Date().toISOString(),
  baseUrl: server.url,
  browser: browser.version(),
};

try {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    deviceScaleFactor: 1,
    acceptDownloads: true,
  });
  const page = await context.newPage();
  const consoleErrors = [];
  const pageErrors = [];
  const requests = [];
  const failedRequests = [];
  page.on('console', (message) => {
    if (message.type() === 'error') consoleErrors.push(message.text());
  });
  page.on('pageerror', (error) => pageErrors.push(error.message));
  page.on('request', (request) => requests.push(request.url()));
  page.on('requestfailed', (request) => failedRequests.push(`${request.url()} ${request.failure()?.errorText || ''}`));

  await page.goto(`${server.url}?debug=1`, { waitUntil: 'networkidle' });
  await waitReady(page);

  await check('initial page is paused at 00:00 with 29 lines and 7 chapters', async () => {
    const state = await getState(page);
    assert.equal(state.ready, true);
    assert.equal(state.t, 0);
    assert.equal(state.playing, false);
    assert.equal(state.duration, 204);
    assert.equal(state.lineCount, 29);
    assert.equal(state.chapterCount, 7);
    assert.equal(state.view, 'all');
    assert.equal(state.storyClock, '02:14:30');
    assert.equal(state.chapter.label, '熄灯令');
    assert.equal(state.width, 1920);
    assert.equal(state.height, 1080);
    assert.equal(state.canRecord, true);
    assert.equal(state.audioAvailable, true);
    assert.equal(state.audioState, null);
    return { duration: state.duration, storyClock: state.storyClock };
  });

  await check('no external network requests or failed resources on load', async () => {
    const external = externalRequests(requests, new URL(server.url).origin);
    assert.deepEqual(external, []);
    assert.deepEqual(failedRequests, []);
    return { requests: requests.length, external: external.length };
  });

  await check('the initial frame is rendered, not a blank canvas', async () => {
    const spread = await page.evaluate(() => {
      const canvas = document.getElementById('film-canvas');
      const ctx = canvas.getContext('2d');
      const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
      const seen = new Set();
      let bright = 0;
      for (let y = 0; y < canvas.height; y += 24) {
        for (let x = 0; x < canvas.width; x += 24) {
          const i = (y * canvas.width + x) * 4;
          const r = data[i];
          const g = data[i + 1];
          const b = data[i + 2];
          seen.add(`${r >> 3}-${g >> 3}-${b >> 3}`);
          if (r + g + b > 420) bright += 1;
        }
      }
      return { quantizedColors: seen.size, brightSamples: bright };
    });
    assert.ok(spread.quantizedColors > 12, `only ${spread.quantizedColors} quantized colors`);
    assert.ok(spread.brightSamples > 25, `only ${spread.brightSamples} bright text samples`);
    return spread;
  });

  await check('the page does not autoplay or create an AudioContext before a gesture', async () => {
    await sleep(450);
    const state = await getState(page);
    assert.equal(state.playing, false);
    assert.equal(state.audioState, null);
    assert.equal(state.t, 0);
  });

  await check('playback advances, pauses, and records an active Web Audio context', async () => {
    await page.locator('#play-button').click();
    await page.waitForFunction(() => window.__film.getState().playing === true);
    await sleep(700);
    const running = await getState(page);
    assert.equal(running.playing, true);
    assert.ok(running.t > 0.5, `playhead moved only to ${running.t}`);
    assert.equal(running.audioState, 'running');
    await page.locator('#play-button').click();
    await page.waitForFunction(() => window.__film.getState().playing === false);
    const pausedAt = (await getState(page)).t;
    await sleep(250);
    const still = await getState(page);
    assert.ok(Math.abs(still.t - pausedAt) < 0.06, 'playhead moved while paused');
    return { advancedTo: Number(pausedAt.toFixed(2)), audioState: running.audioState };
  });

  await check('timeline scrubbing and chapter jumps update state and rendered content', async () => {
    await page.evaluate(() => {
      const timeline = document.getElementById('timeline');
      timeline.value = '139.5';
      timeline.dispatchEvent(new Event('input', { bubbles: true }));
    });
    let state = await getState(page);
    assert.equal(state.t, 139.5);
    assert.equal(state.primaryLine.id, 'L24');
    assert.equal(state.chapter.label, '灯还亮着');

    await page.locator('.chapter-button[data-chapter-id="shutdown-order"]').click();
    state = await getState(page);
    assert.equal(state.t, 0);
    assert.equal(state.chapter.id, 'shutdown-order');
    assert.equal(state.primaryLine, null);

    await page.locator('.chapter-button[data-chapter-id="light-still-on"]').click();
    state = await getState(page);
    assert.equal(state.t, 128);
    assert.equal(state.primaryLine.id, 'L22');
  });

  await check('overlap windows preserve both speakers and select the latest line', async () => {
    await page.evaluate(() => window.__film.seek(28.9));
    let state = await getState(page);
    assert.deepEqual(state.activeLineIds, ['L04', 'L05']);
    assert.equal(state.primaryLine.id, 'L05');
    await page.evaluate(() => window.__film.seek(98.6));
    state = await getState(page);
    assert.deepEqual(state.activeLineIds, ['L16', 'L17']);
    assert.equal(state.primaryLine.id, 'L17');
    return { overlapA: ['L04', 'L05'], overlapB: ['L16', 'L17'] };
  });

  await check('the 02:17:28 beat, countdown, and lamp-off are exact', async () => {
    await page.evaluate(() => window.__film.seek(150));
    let state = await getState(page);
    assert.equal(state.storyClock, '02:17:00');
    assert.equal(state.countdown.seconds, 28);
    assert.equal(state.countdown.active, true);

    await page.evaluate(() => window.__film.seek(177.99));
    state = await getState(page);
    assert.equal(state.storyClock, '02:17:27');
    assert.equal(state.countdown.seconds, 1);
    assert.equal(state.primaryLine, null);

    await page.evaluate(() => window.__film.seek(178));
    state = await getState(page);
    assert.equal(state.storyClock, '02:17:28');
    assert.equal(state.countdown.seconds, 0);
    assert.equal(state.primaryLine.id, 'L27');
    assert.equal(state.lampPower, 1);

    await page.evaluate(() => window.__film.seek(181));
    state = await getState(page);
    assert.ok(state.lampPower < 0.01, `lampPower at 181 is ${state.lampPower}`);
    return { clock: '02:17:28', at150: 28, at178: 0, lampPowerAt181: Number(state.lampPower.toFixed(3)) };
  });

  await check('view modes change the non-verbal overlay without changing time or dialogue', async () => {
    await reset(page, 151.2, 'all');
    await page.locator('.view-button[data-view="lan"]').click();
    let state = await getState(page);
    assert.equal(state.view, 'lan');
    assert.equal(state.t, 151.2);
    assert.equal(state.primaryLine.id, 'L26');
    await page.locator('.view-button[data-view="shen"]').click();
    state = await getState(page);
    assert.equal(state.view, 'shen');
    assert.equal(state.primaryLine.id, 'L26');
    await page.locator('.view-button[data-view="all"]').click();
    state = await getState(page);
    assert.equal(state.view, 'all');
  });

  await check('keyboard shortcuts reach play, mute, view, seek, and the script dialog', async () => {
    await reset(page, 0, 'all');
    await page.locator('#film-canvas').focus();
    await page.keyboard.press('Space');
    await page.waitForFunction(() => window.__film.getState().playing === true);
    await page.keyboard.press('Space');
    await page.waitForFunction(() => window.__film.getState().playing === false);

    await page.locator('#film-canvas').focus();
    await page.keyboard.press('m');
    let state = await getState(page);
    assert.equal(state.muted, true);
    await page.keyboard.press('m');
    state = await getState(page);
    assert.equal(state.muted, false);

    await page.locator('#film-canvas').focus();
    await page.keyboard.press('v');
    state = await getState(page);
    assert.equal(state.view, 'shen');
    await page.keyboard.press('v');
    state = await getState(page);
    assert.equal(state.view, 'lan');
    await page.keyboard.press('v');
    state = await getState(page);
    assert.equal(state.view, 'all');

    await page.locator('#film-canvas').focus();
    await page.keyboard.press('ArrowRight');
    state = await getState(page);
    assert.ok(Math.abs(state.t - 2) < 0.05, `ArrowRight landed at ${state.t}`);

    await page.locator('#film-canvas').focus();
    await page.keyboard.press('c');
    await page.waitForFunction(() => document.getElementById('script-dialog').open === true);
    const lineCount = await page.locator('.script-line').count();
    assert.equal(lineCount, 29);
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => document.getElementById('script-dialog').open === false);
  });

  await check('the script drawer has all 29 lines and a line click seeks and plays', async () => {
    await reset(page, 0, 'all');
    await page.locator('#script-button').click();
    await page.waitForFunction(() => document.getElementById('script-dialog').open === true);
    assert.equal(await page.locator('.script-line').count(), 29);
    assert.equal(await page.locator('.chapter-button').count(), 7);
    const labels = await page.locator('.script-line').evaluateAll((buttons) => buttons.map((button) => button.innerText));
    assert.ok(labels[0].includes('系统自检完成'));
    assert.ok(labels[28].includes('灯关了，海还在'));
    await page.locator('.script-line[data-line-id="L14"]').click();
    await page.waitForFunction(() => window.__film.getState().playing === true);
    const state = await getState(page);
    assert.ok(state.t >= 82.5 && state.t < 84, `line click landed at ${state.t}`);
    assert.equal(state.primaryLine.id, 'L14');
    await page.locator('#play-button').click();
    await page.waitForFunction(() => window.__film.getState().playing === false);
  });

  await check('dragging the stage moves the beam, releases to canonical, and does not toggle playback', async () => {
    await reset(page, 100, 'all');
    const box = await page.locator('#film-canvas').boundingBox();
    assert.ok(box, 'canvas has no bounding box');
    const startX = box.x + box.width * 0.42;
    const y = box.y + box.height * 0.48;
    await page.mouse.move(startX, y);
    await page.mouse.down();
    await page.mouse.move(startX + box.width * 0.17, y, { steps: 12 });
    await page.mouse.up();
    await sleep(80);
    let state = await getState(page);
    assert.ok(Math.abs(state.manualOffset) > 0.08, `manual offset was ${state.manualOffset}`);
    assert.equal(state.playing, false);
    await sleep(1150);
    state = await getState(page);
    assert.ok(Math.abs(state.manualOffset) < 0.001, `manual offset did not settle: ${state.manualOffset}`);
    return { peakOffset: Number(state.manualOffset.toFixed(3)) };
  });

  await check('PNG export returns a 1920×1080 image blob', async () => {
    await reset(page, 139.5, 'all');
    const result = await page.evaluate(() => window.__film.exportPng(false));
    assert.ok(result, 'no PNG result');
    assert.equal(result.type, 'image/png');
    assert.equal(result.width, 1920);
    assert.equal(result.height, 1080);
    assert.ok(result.size > 100000, `PNG only ${result.size} bytes`);
    assert.match(result.filename, /^before-the-light-frame-02m19s\.png$/);
    return { size: result.size, filename: result.filename, dimensions: `${result.width}x${result.height}` };
  });

  let previewExport = null;
  await check('live video export records picture and synthesized audio', async () => {
    await reset(page, 0, 'all');
    // Start the AudioContext through a real click so no autoplay gate blocks recording.
    await page.locator('#play-button').click();
    await page.waitForFunction(() => window.__film.getState().playing === true);
    await sleep(350);
    await page.locator('#play-button').click();
    await page.waitForFunction(() => window.__film.getState().playing === false);

    await page.locator('#export-button').click();
    await page.waitForFunction(() => document.getElementById('export-dialog').open === true);
    const result = await page.evaluate(() => window.__film.recordClip(150, 2.2, { download: false }));
    if (!result) {
      const diagnostic = await page.evaluate(() => {
        const state = window.__film.getState();
        return {
          state: {
            t: state.t,
            playing: state.playing,
            exporting: state.exporting,
            canRecord: state.canRecord,
            audioState: state.audioState,
            view: state.view,
            exportPaintCount: state.exportPaintCount,
          },
          status: document.getElementById('export-status').textContent,
          dialogOpen: document.getElementById('export-dialog').open,
        };
      });
      throw new Error(`no export result: ${JSON.stringify(diagnostic)}`);
    }
    await page.waitForFunction(() => document.getElementById('export-result').hidden === false);
    await page.screenshot({ path: join(evidence, 'ui-04-export-result.png'), fullPage: false });
    const downloadPromise = page.waitForEvent('download', { timeout: 15000 });
    await page.locator('#export-save').click();
    const download = await downloadPromise;
    const extension = result.filename.endsWith('.mp4') ? 'mp4' : 'webm';
    const saved = join(evidence, `preview-2s.${extension}`);
    await download.saveAs(saved);
    assert.ok(result.size > 20000, `video only ${result.size} bytes`);
    assert.match(result.type, /^(video\/mp4|video\/webm)/);
    assert.equal(result.width, 1280);
    assert.equal(result.height, 720);
    assert.equal(result.hasAudio, true);
    assert.ok(Math.abs(result.seconds - 2.2) < 0.5, `clip seconds ${result.seconds}`);
    assert.match(download.suggestedFilename(), /^before-the-light-clip-02m30s\.(mp4|webm)$/);
    previewExport = { ...result, saved: relative(ROOT, saved), suggestedFilename: download.suggestedFilename(), extension };
    await page.locator('#export-close').click();
    await page.waitForFunction(() => document.getElementById('export-dialog').open === false);
    return { size: result.size, type: result.type, hasAudio: result.hasAudio, filename: download.suggestedFilename(), extension };
  });

  await check('the document has no horizontal overflow and all buttons have accessible names', async () => {
    const layout = await page.evaluate(() => {
      const unnamed = Array.from(document.querySelectorAll('button'))
        .filter((button) => !(button.innerText || '').trim() && !button.getAttribute('aria-label'))
        .length;
      return {
        overflow: document.documentElement.scrollWidth - window.innerWidth,
        unnamed,
        buttons: document.querySelectorAll('button').length,
      };
    });
    assert.ok(layout.overflow <= 1, `horizontal overflow ${layout.overflow}px`);
    assert.equal(layout.unnamed, 0);
    return layout;
  });

  await context.close();

  const deepContext = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 });
  const deepPage = await deepContext.newPage();
  const deepErrors = [];
  deepPage.on('pageerror', (error) => deepErrors.push(error.message));
  await deepPage.goto(`${server.url}?debug=1&t=151.2&view=lan`, { waitUntil: 'networkidle' });
  await waitReady(deepPage);
  await check('a deep link restores time and view without autoplay', async () => {
    const state = await getState(deepPage);
    assert.equal(state.t, 151.2);
    assert.equal(state.view, 'lan');
    assert.equal(state.playing, false);
    assert.equal(state.primaryLine.id, 'L26');
    assert.equal(state.countdown.seconds, 27);
    assert.equal(state.storyClock, '02:17:01');
    assert.deepEqual(deepErrors, []);
    return { t: state.t, view: state.view, primary: state.primaryLine.id };
  });
  await deepContext.close();

  const mobileContext = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 1,
    isMobile: true,
    hasTouch: true,
    acceptDownloads: true,
  });
  const mobilePage = await mobileContext.newPage();
  const mobileErrors = [];
  mobilePage.on('pageerror', (error) => mobileErrors.push(error.message));
  await mobilePage.goto(`${server.url}?debug=1`, { waitUntil: 'networkidle' });
  await waitReady(mobilePage);
  await check('390×844 mobile layout fits, plays, and opens the full script', async () => {
    const layout = await mobilePage.evaluate(() => {
      const canvas = document.getElementById('film-canvas').getBoundingClientRect();
      const play = document.getElementById('play-button').getBoundingClientRect();
      return {
        overflow: document.documentElement.scrollWidth - window.innerWidth,
        canvasWidth: canvas.width,
        canvasHeight: canvas.height,
        canvasLeft: canvas.left,
        canvasRight: canvas.right,
        playTop: play.top,
        playBottom: play.bottom,
        viewport: window.innerWidth,
      };
    });
    assert.ok(layout.overflow <= 1, `mobile overflow ${layout.overflow}px`);
    assert.ok(layout.canvasWidth > 300, `canvas is only ${layout.canvasWidth}px wide`);
    assert.ok(layout.canvasLeft >= -1 && layout.canvasRight <= layout.viewport + 1);
    assert.ok(layout.playTop > 0 && layout.playTop < 844, 'play button is below the fold');
    await mobilePage.locator('#play-button').click();
    await mobilePage.waitForFunction(() => window.__film.getState().playing === true);
    await mobilePage.locator('#play-button').click();
    await mobilePage.waitForFunction(() => window.__film.getState().playing === false);
    await mobilePage.locator('#script-button').click();
    await mobilePage.waitForFunction(() => document.getElementById('script-dialog').open === true);
    assert.equal(await mobilePage.locator('.script-line').count(), 29);
    const dialog = await mobilePage.locator('#script-dialog').boundingBox();
    assert.ok(dialog && dialog.x >= 0 && dialog.x + dialog.width <= 390 + 1, 'script dialog is wider than the mobile viewport');
    await mobilePage.screenshot({ path: join(evidence, 'mobile-390-script.png'), fullPage: false });
    await mobilePage.keyboard.press('Escape');
    await mobilePage.waitForFunction(() => document.getElementById('script-dialog').open === false);
    await mobilePage.screenshot({ path: join(evidence, 'mobile-390.png'), fullPage: false });
    assert.deepEqual(mobileErrors, []);
    return { ...layout, discount: layout.viewport, canvas: `${Math.round(layout.canvasWidth)}x${Math.round(layout.canvasHeight)}` };
  });
  await mobileContext.close();

  const reducedContext = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    deviceScaleFactor: 1,
    reducedMotion: 'reduce',
  });
  const reducedPage = await reducedContext.newPage();
  await reducedPage.goto(`${server.url}?debug=1&t=151.2&view=lan`, { waitUntil: 'networkidle' });
  await waitReady(reducedPage);
  await check('prefers-reduced-motion is reflected in state and still renders', async () => {
    const state = await getState(reducedPage);
    assert.equal(state.reducedMotion, true);
    const spread = await reducedPage.evaluate(() => {
      const canvas = document.getElementById('film-canvas');
      const ctx = canvas.getContext('2d');
      const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
      const seen = new Set();
      for (let i = 0; i < data.length; i += 4 * 137) {
        seen.add(`${data[i] >> 3}-${data[i + 1] >> 3}-${data[i + 2] >> 3}`);
      }
      return seen.size;
    });
    assert.ok(spread > 10);
    return { reducedMotion: true, quantizedColors: spread };
  });
  await reducedContext.close();

  await check('no console errors or uncaught exceptions occurred', async () => {
    assert.deepEqual(consoleErrors, []);
    assert.deepEqual(pageErrors, []);
    assert.deepEqual(failedRequests, []);
    return { consoleErrors: 0, pageErrors: 0 };
  });

  report.totals = {
    checks: results.length,
    passed: results.filter((result) => result.ok).length,
    failed: results.filter((result) => !result.ok).length,
  };
  report.previewExport = previewExport;
  report.results = results;
  await writeFile(join(evidence, 'ui-report.json'), `${JSON.stringify(report, null, 2)}\n`);
  console.log(`\n${report.totals.passed}/${report.totals.checks} browser checks passed.`);
  if (report.totals.failed) process.exitCode = 1;
} catch (error) {
  console.error(error);
  process.exitCode = 1;
} finally {
  await browser.close();
  server.stop();
}
