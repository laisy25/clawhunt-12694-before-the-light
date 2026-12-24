import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { createServer } from 'node:net';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));

function getFreePort() {
  return new Promise((resolvePort, reject) => {
    const server = createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      server.close(() => resolvePort(port));
    });
  });
}

async function waitForHttp(url, child, timeoutMs = 15000) {
  const started = Date.now();
  let output = '';
  child.stdout?.on('data', (chunk) => { output += chunk.toString(); });
  child.stderr?.on('data', (chunk) => { output += chunk.toString(); });
  while (Date.now() - started < timeoutMs) {
    if (child.exitCode !== null) throw new Error(`Server exited before start:\n${output}`);
    try {
      const response = await fetch(url);
      if (response.ok) return;
    } catch (error) {
      // Keep polling while the child starts.
    }
    await new Promise((resolveDelay) => setTimeout(resolveDelay, 120));
  }
  child.kill();
  throw new Error(`Server did not become ready in ${timeoutMs}ms:\n${output}`);
}

export async function startServer() {
  const port = await getFreePort();
  const child = spawn(process.execPath, ['scripts/serve.mjs'], {
    cwd: ROOT,
    env: { ...process.env, PORT: String(port), HOST: '127.0.0.1' },
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  });
  const url = `http://127.0.0.1:${port}/app/`;
  await waitForHttp(url, child);
  return {
    port,
    url,
    stop() {
      if (child.exitCode === null) child.kill();
    },
  };
}

export function browserExecutable() {
  const candidates = [
    process.env.CHROME_PATH,
    process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    '/usr/bin/google-chrome',
    '/usr/bin/google-chrome-stable',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  ].filter(Boolean);
  return candidates.find((candidate) => existsSync(candidate)) || null;
}

export async function launchBrowser() {
  const executablePath = browserExecutable();
  const options = { headless: true };
  if (executablePath) options.executablePath = executablePath;
  return chromium.launch(options);
}

export async function sleep(ms) {
  return new Promise((resolveDelay) => setTimeout(resolveDelay, ms));
}

export { ROOT };
