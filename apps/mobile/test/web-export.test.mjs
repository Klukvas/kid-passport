import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { webPrices } from '@kp/config/web-prices';

const PRICE = new RegExp(
  [
    'webPrices',
    `\\bmonth:\\s*${webPrices.month}\\b`,
    `\\byear:\\s*${webPrices.year}\\b`,
    `\\$\\s?${(webPrices.month / 100).toFixed(2)}`,
    `\\$\\s?${webPrices.year / 100}\\b`,
  ].join('|'),
);

test('the mobile web export contains no web price', () => {
  // Guards against a pattern that could never match.
  assert.match(`const p={month:${webPrices.month}}`, PRICE);
  const out = mkdtempSync(join(tmpdir(), 'kp-export-'));
  try {
    execFileSync('npx', ['expo', 'export', '--platform', 'web', '--output-dir', out], {
      cwd: fileURLToPath(new URL('..', import.meta.url)),
      env: { ...process.env, CI: '1', EXPO_OFFLINE: '1' },
      stdio: 'pipe',
    });
    const files = readdirSync(out, { recursive: true }).filter((file) => /\.(js|html)$/.test(file));
    assert.ok(files.some((file) => file.endsWith('.js')));
    for (const file of files) {
      assert.doesNotMatch(readFileSync(join(out, file), 'utf8'), PRICE, file);
    }
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
});
