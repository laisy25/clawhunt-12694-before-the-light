#!/usr/bin/env node
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { existsSync } from 'node:fs';
import { readFile, readdir, stat, writeFile, mkdir } from 'node:fs/promises';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  activeLinesAt,
  primaryActiveLine,
  chapterAt,
  extensionCountdown,
  formatStoryTime,
  lampPower,
  storyStartSeconds,
} from '../app/src/film.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const filmPath = join(ROOT, 'task/inputs/dialogue.json');
const appFilmPath = join(ROOT, 'app/data/dialogue.json');
const reportDir = join(ROOT, 'evidence');
const checks = [];

function check(name, fn) {
  checks.push({ name, fn });
}

async function readText(path) {
  return readFile(path, 'utf8');
}

async function listFiles(dir) {
  const entries = await readdir(dir, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) files.push(...await listFiles(full));
    else files.push(full);
  }
  return files;
}

const film = JSON.parse(await readText(filmPath));
const appFilm = JSON.parse(await readText(appFilmPath));
const filmText = await readText(filmPath);
const appHtml = await readText(join(ROOT, 'app/index.html'));
const appCss = await readText(join(ROOT, 'app/src/styles.css'));
const packageJson = JSON.parse(await readText(join(ROOT, 'package.json')));
const allAppFiles = await listFiles(join(ROOT, 'app'));
const appSource = allAppFiles.filter((file) => /\.(html|css|js|json)$/.test(file));
let appPayloadBytes = 0;
for (const file of appSource) appPayloadBytes += (await stat(file)).size;

check('canonical dialogue JSON is valid and has 29 lines', () => {
  assert.equal(film.lines.length, 29);
  assert.equal(new Set(film.lines.map((line) => line.id)).size, 29);
  assert.equal(new Set(film.lines.map((line) => line.number)).size, 29);
  for (const line of film.lines) {
    assert.ok(line.start >= 0 && line.end <= film.project.duration, `line ${line.id} fits duration`);
    assert.ok(line.end > line.start, `line ${line.id} has positive duration`);
    assert.ok(line.text.trim().length > 0);
  }
});

check('seven chapters are contiguous and cover 0–204 seconds', () => {
  assert.equal(film.chapters.length, 7);
  assert.equal(film.chapters[0].start, 0);
  assert.equal(film.chapters.at(-1).end, film.project.duration);
  assert.equal(film.project.duration, 204);
  for (let i = 0; i < film.chapters.length; i += 1) {
    const chapter = film.chapters[i];
    assert.ok(chapter.end > chapter.start);
    if (i > 0) assert.equal(chapter.start, film.chapters[i - 1].end);
  }
});

check('both speakers are used, and only the two intended speakers exist', () => {
  assert.deepEqual(film.speakers.map((speaker) => speaker.id).sort(), ['lan', 'shen']);
  const used = new Set(film.lines.map((line) => line.speaker));
  assert.deepEqual([...used].sort(), ['lan', 'shen']);
  assert.ok(film.speakers.every((speaker) => speaker.name && speaker.role && speaker.color));
});

check('the dialogue contains exactly two overlap windows and one long silent interval', () => {
  const overlapA = activeLinesAt(film, 28.9);
  const overlapB = activeLinesAt(film, 98.6);
  assert.deepEqual(overlapA.map((line) => line.id), ['L04', 'L05']);
  assert.deepEqual(overlapB.map((line) => line.id), ['L16', 'L17']);
  assert.equal(primaryActiveLine(overlapA).id, 'L05');
  assert.equal(primaryActiveLine(overlapB).id, 'L17');
  assert.equal(activeLinesAt(film, 156.6).length, 0);
  assert.equal(activeLinesAt(film, 177.9).length, 0);
  assert.equal(activeLinesAt(film, 178).map((line) => line.id).join(','), 'L27');
});

check('the 02:17:28 beat is exact and the 28-second extension is coherent', () => {
  assert.equal(film.visual.extension_window[0], 150);
  assert.equal(film.visual.extension_window[1], 178);
  assert.equal(film.visual.extension_seconds, 28);
  assert.equal(film.lines.find((line) => line.id === 'L27').start, 178);
  assert.equal(extensionCountdown(film, 150).seconds, 28);
  assert.equal(extensionCountdown(film, 160).seconds, 18);
  assert.equal(extensionCountdown(film, 177.99).seconds, 1);
  assert.equal(extensionCountdown(film, 178).seconds, 0);
  assert.equal(extensionCountdown(film, 178).signed, false);
  assert.equal(lampPower(178, film), 1);
  assert.ok(lampPower(181, film) < 0.01);
  assert.equal(storyStartSeconds(film), 8070);
  assert.equal(formatStoryTime(0, storyStartSeconds(film)), '02:14:30');
  assert.equal(formatStoryTime(150, storyStartSeconds(film)), '02:17:00');
  assert.equal(formatStoryTime(178, storyStartSeconds(film)), '02:17:28');
  assert.equal(formatStoryTime(204, storyStartSeconds(film)), '02:17:54');
});

check('the narrative beats have distinct chapter placement', () => {
  assert.equal(chapterAt(film, 0).label, '熄灯令');
  assert.equal(chapterAt(film, 70.4).label, '木头的信号');
  assert.equal(chapterAt(film, 138).label, '灯还亮着');
  assert.equal(chapterAt(film, 178).label, '尾声');
  assert.equal(film.visual.boat_reveal, 139.5);
  assert.equal(film.visual.lamp_off, 178);
  assert.equal(film.visual.end_card, 199.5);
});

check('the app copy exactly matches the canonical dialogue input', async () => {
  assert.equal(await readText(filmPath), await readText(appFilmPath));
  const canonicalHash = createHash('sha256').update(await readFile(filmPath)).digest('hex');
  const appHash = createHash('sha256').update(await readFile(appFilmPath)).digest('hex');
  assert.equal(canonicalHash, appHash);
});

check('the app has no runtime dependencies and no inline scripts', () => {
  assert.equal(packageJson.dependencies, undefined);
  assert.ok(packageJson.devDependencies?.playwright);
  assert.ok(!/<script(?![^>]*\bsrc=)[^>]*>/i.test(appHtml));
  assert.ok(appHtml.includes('<script type="module" src="./src/main.js"></script>'));
});

check('the reference app payload stays lightweight', () => {
  assert.ok(appPayloadBytes < 250 * 1024, `payload is ${appPayloadBytes} bytes, expected < 250 KiB`);
});

check('no external network URLs are hard-coded in the app runtime', () => {
  const external = /(?:src|href)\s*=\s*["']https?:\/\//gi;
  assert.ok(!external.test(appHtml), 'html contains a remote src/href');
  assert.ok(!/url\(\s*["']?https?:\/\//i.test(appCss), 'css contains a remote url()');
  for (const file of allAppFiles.filter((candidate) => candidate.endsWith('.js'))) {
    const text = readFileSync(file, 'utf8');
    assert.ok(!/https?:\/\/(?!www\.w3\.org)/.test(text), `${relative(ROOT, file)} contains an external URL`);
  }
});

check('the visual reference stills and the look-development notes exist', async () => {
  const required = [
    'task/inputs/original-brief.md',
    'task/inputs/storyboard.md',
    'task/inputs/visual-language.md',
    'task/inputs/reference/look-01-opening.png',
    'task/inputs/reference/look-02-target.png',
    'task/inputs/reference/look-03-extension.png',
    'task/RUBRIC.md',
    'README.md',
    'LICENSES.md',
    'LICENSE',
    'LICENSE-CONTENT',
  ];
  for (const relativePath of required) {
    assert.ok(existsSync(join(ROOT, relativePath)), `missing ${relativePath}`);
  }
});

check('the required license grants training and adaptation rights', async () => {
  const licenses = await readText(join(ROOT, 'LICENSES.md'));
  assert.match(licenses, /MIT/);
  assert.match(licenses, /CC BY 4\.0/);
  assert.match(licenses, /模型训练|training/i);
  assert.match(licenses, /改写|adapt/i);
});

check('there are no placeholder markers in the shipped app or docs', async () => {
  const candidates = [
    join(ROOT, 'app/src/main.js'),
    join(ROOT, 'app/src/renderer.js'),
    join(ROOT, 'task/RUBRIC.md'),
    join(ROOT, 'README.md'),
    join(ROOT, 'task/inputs/original-brief.md'),
  ];
  for (const path of candidates) {
    if (!existsSync(path)) continue;
    const text = await readText(path);
    assert.ok(!/TODO|FIXME|TBD|lorem ipsum/i.test(text), `${relative(ROOT, path)} contains a placeholder marker`);
  }
});

const results = [];
for (const { name, fn } of checks) {
  try {
    await fn();
    results.push({ name, ok: true });
    console.log(`PASS ${name}`);
  } catch (error) {
    results.push({ name, ok: false, error: error.message });
    console.error(`FAIL ${name}\n  ${error.message}`);
  }
}

const failed = results.filter((result) => !result.ok);
const report = {
  kind: 'static-check',
  generatedAt: new Date().toISOString(),
  node: process.version,
  totals: { checks: results.length, passed: results.length - failed.length, failed: failed.length },
  app: {
    payloadBytes: appPayloadBytes,
    payloadKiB: Number((appPayloadBytes / 1024).toFixed(1)),
    lineCount: film.lines.length,
    chapterCount: film.chapters.length,
    duration: film.project.duration,
  },
  results,
};
await mkdir(reportDir, { recursive: true });
await writeFile(join(reportDir, 'static-report.json'), `${JSON.stringify(report, null, 2)}\n`);
console.log(`\n${results.length - failed.length}/${results.length} static checks passed.`);
if (failed.length) process.exitCode = 1;
