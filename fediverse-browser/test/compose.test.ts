import assert from 'node:assert/strict';
import { test } from 'node:test';
import { charsLeft, needsOwnVersion, shareText } from '../lib/compose.ts';
import type { Account } from '../lib/types.ts';

const masto: Account = { id: 'm', network: 'mastodon', handle: '@a@b.c', displayName: 'A', server: 'https://b.c', limits: { maxChars: 1000, urlChars: 23 } };

test('Bluesky needs its own version only over 300', () => {
  assert.equal(needsOwnVersion('x'.repeat(300), 'bluesky'), false);
  assert.equal(needsOwnVersion('x'.repeat(301), 'bluesky'), true);
});

test('Mastodon uses the server limit when known', () => {
  assert.equal(charsLeft('x'.repeat(600), 'mastodon'), -100);
  assert.equal(charsLeft('x'.repeat(600), 'mastodon', masto), 400);
});

test('shareText quotes a selection, else uses the title', () => {
  assert.equal(shareText({ url: 'https://e.com', title: 'Title' }), 'Title\n\nhttps://e.com');
  assert.equal(shareText({ url: 'https://e.com', title: 'Title', quote: 'Hi' }), '“Hi”\n\nhttps://e.com');
});
