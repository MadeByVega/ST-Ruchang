import { readdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const supplied = process.argv.slice(2);
if (supplied.some(arg => arg === '--test-concurrency' || arg.startsWith('--test-concurrency='))) {
  console.error('Test concurrency is fixed at 1.');
  process.exit(1);
}
const hasFiles = supplied.some(arg => /\.(?:[cm]?js)$/.test(arg) && !arg.startsWith('-'));
const files = hasFiles ? [] : readdirSync('tests').filter(name => name.endsWith('.test.mjs')).sort().map(name => `tests/${name}`);
const args = ['--test', '--test-concurrency=1', ...supplied, ...files];
let result;
if (process.platform === 'win32') {
  const script = fileURLToPath(new URL('./test-job.ps1', import.meta.url));
  result = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', script], {
    stdio: 'inherit', env: { ...process.env, RUCHANG_TEST_COMMAND: JSON.stringify([process.execPath, ...args]) },
  });
} else {
  result = spawnSync(process.execPath, args, { stdio: 'inherit' });
}
if (result.error) console.error(`Could not start tests: ${result.error.message}`);
process.exit(result.status ?? 1);
