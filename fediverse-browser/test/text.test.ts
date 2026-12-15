import assert from 'node:assert/strict';
import { test } from 'node:test';
import { byteOffset, findLinks, findTags, graphemeLength, mastodonLength, trimToFit } from '../lib/text.ts';

test('graphemeLength counts emoji and accents as one each', () => {
  assert.equal(graphemeLength('hi'), 2);
  assert.equal(graphemeLength('👩‍👩‍👧'), 1);
  assert.equal(graphemeLength('é'), 1);
});

test('findLinks drops trailing punctuation', () => {
  const [l] = findLinks('Read this: https://example.com/a?b=1. Nice');
  assert.equal(l?.value, 'https://example.com/a?b=1');
});

test('findTags skips pure numbers', () => {
  assert.deepEqual(findTags('#web #2024 and #fedi').map((t) => t.value), ['web', 'fedi']);
});

test('mastodonLength counts every link as 23', () => {
  const url = 'https://example.com/' + 'x'.repeat(100);
  assert.equal(mastodonLength(`a ${url}`), 2 + 23);
});

test('byteOffset is UTF-8 bytes', () => {
  assert.equal(byteOffset('é#tag', 1), 2);
  assert.equal(byteOffset('👍 x', 2), 4);
});

test('trimToFit keeps short text and keeps the trailing link', () => {
  assert.equal(trimToFit('short'), 'short');
  const url = 'https://example.com/post';
  const long = 'word '.repeat(80) + url;
  const out = trimToFit(long);
  assert.ok(graphemeLength(out) <= 300, `length ${graphemeLength(out)}`);
  assert.ok(out.endsWith(url));
  assert.ok(out.includes('…'));
});
