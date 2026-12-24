#!/usr/bin/env node
import { copyFile, mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const source = resolve(ROOT, 'task/inputs/dialogue.json');
const destination = resolve(ROOT, 'app/data/dialogue.json');

await mkdir(resolve(ROOT, 'app/data'), { recursive: true });
await copyFile(source, destination);
console.log('Copied task/inputs/dialogue.json -> app/data/dialogue.json');
