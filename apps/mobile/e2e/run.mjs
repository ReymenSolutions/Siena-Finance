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
// SIENA_HTTP_USER / SIENA_HTTP_PASSWORD: HTTP Basic credentials of a server that still uses them (optional).
const httpCredentials = process.env.SIENA_HTTP_USER
  ? { username: process.env.SIENA_HTTP_USER, password: process.env.SIENA_HTTP_PASSWORD ?? '' }
  : undefined;
const errors = [];
// App warnings (errorMessage logs the real cause behind a generic message): shown when a flow fails.
const warnings = [];
// Each call is a separate browser profile: a second "device" with its own local data.
const devices = [];
const newDevice = async () => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, colorScheme: scheme, ...(httpCredentials ? { httpCredentials } : {}) });
  // SIENA_E2E_HEADERS='{"X-Forwarded-Proto":"https"}': what the VPS proxy would add (docker test stack).
  if (process.env.SIENA_E2E_HEADERS) await context.setExtraHTTPHeaders(JSON.parse(process.env.SIENA_E2E_HEADERS));
  // The first-run guided tour covers the screen: only the flows that test it (`export const tour = true`) see it.
  if (!flow.tour) await context.addInitScript(() => { globalThis.__sienaSkipTour = true; });
  const p = await context.newPage();
  devices.push(p);
  p.on('pageerror', (e) => errors.push(e.message));
  // 4xx answers the app handles (e.g. a reused invitation) are logged by the browser, not app errors.
  p.on('console', (m) => {
    if (m.type() !== 'error' || /status of 4\d\d/.test(m.text())) return;
    const status = Number(/status of (5\d\d)/.exec(m.text())?.[1]);
    // Availability flows deliberately inject HTTP failures only on the Agent API.
    if (flow.expectedAgentHttpFailures?.includes(status) && new URL(m.location().url || base).pathname.startsWith('/api/agent/v1/')) return;
    errors.push(m.text());
  });
  p.on('console', (m) => m.type() === 'warning' && m.text().startsWith('[siena]') && warnings.push(m.text()));
  if (process.env.E2E_DEBUG) p.on('console', (m) => console.log(`[${m.type()}]`, m.text()));
  return p;
};
const flow = await import(pathToFileURL(script).href);
const page = await newDevice();
const shot = async (name, target = page) => {
  await target.waitForTimeout(600);
  await target.screenshot({ path: `${outDir}/${name}.png` });
};
const { default: run } = flow;
let failed = false;
try {
  await run({ page, shot, base, newDevice });
} catch (e) {
  failed = true;
  console.error('[flow]', e.message);
  if (warnings.length) console.error(warnings.join('\n'));
  await shot('failure');
  // The other devices too (a flow can fail on any of them).
  for (const [i, d] of devices.entries()) if (d !== page) await d.screenshot({ path: `${outDir}/failure-device${i + 1}.png` }).catch(() => undefined);
}
await browser.close();
if (errors.length) console.error(errors.join('\n'));
if (failed || errors.length) process.exit(1);
console.log('flow passed');
