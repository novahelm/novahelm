import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { BLUESKY_CLIENT_ID, BLUESKY_SCOPE, DEFAULT_BLUESKY_CLIENT_ID } from '../lib/config.ts';

const meta = JSON.parse(readFileSync(new URL('../oauth/client-metadata.json', import.meta.url), 'utf8')) as {
  client_id: string; scope: string; redirect_uris: string[]; token_endpoint_auth_method: string; dpop_bound_access_tokens: boolean;
};

test('the client file matches what the extension sends', () => {
  assert.equal(BLUESKY_CLIENT_ID, DEFAULT_BLUESKY_CLIENT_ID);
  assert.equal(meta.client_id, DEFAULT_BLUESKY_CLIENT_ID);
  assert.equal(meta.scope, BLUESKY_SCOPE);
  assert.equal(meta.token_endpoint_auth_method, 'none');
  assert.equal(meta.dpop_bound_access_tokens, true);
});

test('redirect URLs are the fixed Chrome and Firefox ones', () => {
  for (const u of meta.redirect_uris) assert.match(u, /^https:\/\/[a-z0-9]+\.(chromiumapp|extensions\.allizom)\.org\/$/);
  assert.ok(meta.redirect_uris.includes('https://pmiljjifogjcngdbdbojjifbkdkgiedo.chromiumapp.org/'));
});
