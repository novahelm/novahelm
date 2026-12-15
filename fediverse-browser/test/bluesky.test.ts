import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildFacets } from '../lib/bluesky/facets.ts';
import { tid } from '../lib/bluesky/tid.ts';

test('facets mark links and tags by byte range', () => {
  const text = 'é see https://example.com #fedi';
  const facets = buildFacets(text);
  const bytes = new TextEncoder().encode(text);
  const slice = (f: (typeof facets)[number]) => new TextDecoder().decode(bytes.slice(f.index.byteStart, f.index.byteEnd));
  assert.equal(facets.length, 2);
  assert.equal(slice(facets[0]!), 'https://example.com');
  assert.equal(slice(facets[1]!), '#fedi');
});

test('tid is 13 sortable base32 characters', () => {
  const a = tid(1_700_000_000_000, 1);
  const b = tid(1_700_000_000_001, 1);
  assert.match(a, /^[234567abcdefghij][234567abcdefghijklmnopqrstuvwxyz]{12}$/);
  assert.ok(a < b);
});
