// Preloaded into the test CLI only. Never fall through to real fetch.
import assert from 'node:assert/strict';
globalThis.fetch = async (url, options) => {
  assert.equal(url, 'https://api.github.com/repos/Spyryto/Mira/issues/410');
  assert.equal(options.redirect, 'error');
  return new Response(process.env.RESPONSE, {status: Number(process.env.HTTP_STATUS)});
};
