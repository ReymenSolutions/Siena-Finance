// Minimal Playwright runner for smoke flows against the served web export.
// Usage: pnpm web:export && pnpm web:serve & pnpm e2e
// Requires a Playwright install (globally or in the workspace) with Chromium.
import { createRequire } from 'node:module';
import { execSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const require = createRequire(import.meta.url);
let playwright;
try {
  playwright = require('playwright');
} catch {
  playwright = require(`${execSync('npm root -g').toString().trim()}/playwright`);
}
const [, , script, outDir = 'e2e/screenshots', scheme = 'light'] = process.argv;
const base = process.env.SIENA_URL ?? 'http://localhost:8088';
mkdirSync(outDir, { recursive: true });
const browser = await playwright.chromium.launch();
// SIENA_HTTP_USER / SIENA_HTTP_PASSWORD: Basic Auth of a deployed instance (deploy/siena).
const httpCredentials = process.env.SIENA_HTTP_USER
  ? { username: process.env.SIENA_HTTP_USER, password: process.env.SIENA_HTTP_PASSWORD ?? '' }
  : undefined;
const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, colorScheme: scheme, ...(httpCredentials ? { httpCredentials } : {}) });
const page = await context.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
const shot = async (name) => {
  await page.waitForTimeout(600);
  await page.screenshot({ path: `${outDir}/${name}.png` });
};
const { default: run } = await import(pathToFileURL(script).href);
let failed = false;
try {
  await run({ page, shot, base });
} catch (e) {
  failed = true;
  console.error('[flow]', e.message);
  await shot('failure');
}
await browser.close();
if (errors.length) console.error(errors.join('\n'));
if (failed || errors.length) process.exit(1);
console.log('smoke flow passed');
