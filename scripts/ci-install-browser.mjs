// All Playwright CI consumers launch headless Chromium (no channel override).
// Keep the pinned browser revision; do not download unused full Chromium.
// The GitHub runner already has most system libraries. Install the full
// dependency set only if a real browser launch fails.
import {spawnSync} from 'node:child_process';
import {resolve} from 'node:path';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';

const cli = resolve('node_modules/playwright/cli.js');
function run(...args) {
  const result = spawnSync(process.execPath, [cli, ...args], {stdio:'inherit'});
  if (result.error) throw result.error;
  if (result.status !== 0) throw Error('Playwright '+args.join(' ')+' failed: '+result.status);
}
async function smoke() {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    await page.setContent('<title>Mira CI browser</title>');
    assert.equal(await page.title(), 'Mira CI browser');
    console.log('Pinned headless Chromium ready: '+browser.version());
  } finally { await browser.close(); }
}

run('install','--only-shell','chromium');
try {
  await smoke();
} catch (error) {
  if (process.platform !== 'linux') throw error;
  console.warn('Browser smoke failed; installing system dependencies:', error.message);
  run('install-deps','chromium');
  await smoke();
}
