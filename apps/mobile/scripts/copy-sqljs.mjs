// Copies sql.js (the web build's SQLite engine) into public/sqljs so it is
// served next to the app. Run before `expo export -p web` (see package.json).
import { copyFileSync, mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
// The package's main file lives in dist/ (its exports do not list package.json).
const dist = dirname(require.resolve('sql.js'));
const out = join(dirname(fileURLToPath(import.meta.url)), '..', 'public', 'sqljs');
mkdirSync(out, { recursive: true });
for (const f of ['sql-wasm-browser.js', 'sql-wasm-browser.wasm']) copyFileSync(join(dist, f), join(out, f));
console.log('sql.js → public/sqljs');
