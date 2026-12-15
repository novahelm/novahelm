// Pure text helpers: no browser APIs, so they run under `pnpm test` in Node too.

const segmenter = typeof Intl !== 'undefined' && 'Segmenter' in Intl
  ? new Intl.Segmenter(undefined, { granularity: 'grapheme' })
  : undefined;

/** What Bluesky counts: graphemes, so an emoji with a skin tone is one. */
export function graphemeLength(text: string): number {
  if (!segmenter) return [...text].length;
  let n = 0;
  for (const _ of segmenter.segment(text)) n++;
  return n;
}

/** Links that start with http(s), with trailing punctuation left out. */
export const LINK_RE = /https?:\/\/[^\s<>"]+/g;

export function trimLinkEnd(url: string): string {
  let u = url.replace(/[.,;:!?'"’”]+$/, '');
  // Keep a closing bracket only when the link opened one, as in Wikipedia links.
  while (u.endsWith(')') && (u.match(/\(/g)?.length ?? 0) < (u.match(/\)/g)?.length ?? 0)) u = u.slice(0, -1);
  return u;
}

export interface Span { start: number; end: number; value: string }

/** Links in `text`, as UTF-16 index ranges. */
export function findLinks(text: string): Span[] {
  const out: Span[] = [];
  for (const m of text.matchAll(LINK_RE)) {
    const value = trimLinkEnd(m[0]);
    const start = m.index ?? 0;
    out.push({ start, end: start + value.length, value });
  }
  return out;
}

/** Hashtags, without the `#`. Pure numbers are not tags. */
export function findTags(text: string): Span[] {
  const out: Span[] = [];
  const re = /(^|\s)#([^\s#]+)/gu;
  for (const m of text.matchAll(re)) {
    const tag = (m[2] ?? '').replace(/[.,;:!?'"’”)]+$/, '');
    if (!tag || /^\d+$/.test(tag) || graphemeLength(tag) > 64) continue;
    const start = (m.index ?? 0) + (m[1] ?? '').length;
    out.push({ start, end: start + 1 + tag.length, value: tag });
  }
  return out;
}

/**
 * What Mastodon counts: every link as `urlChars` characters, and a mention of
 * someone on another server as just `@user`.
 */
export function mastodonLength(text: string, urlChars = 23): number {
  const noLinks = text.replace(LINK_RE, (m) => {
    const kept = trimLinkEnd(m);
    return 'x'.repeat(urlChars) + m.slice(kept.length);
  });
  const noDomains = noLinks.replace(/(^|\s)(@[\w.-]+)@[\w.-]+\.[a-z]{2,}/giu, '$1$2');
  return [...noDomains].length;
}

/** UTF-8 byte offset of a UTF-16 index, which Bluesky facets use. */
export function byteOffset(text: string, index: number): number {
  return new TextEncoder().encode(text.slice(0, index)).length;
}

/**
 * First draft of the Bluesky version when the text runs past `max`: cut the
 * body at a word, add an ellipsis, and keep a trailing link whole.
 */
export function trimToFit(text: string, max = 300): string {
  if (graphemeLength(text) <= max) return text;
  const m = text.match(/\s*(https?:\/\/\S+)\s*$/);
  const url = m?.[1] ?? '';
  const body = m ? text.slice(0, m.index) : text;
  const room = max - (url ? graphemeLength(url) + 2 : 0) - 1;
  if (room <= 0) return url;
  const graphemes = segmenter ? [...segmenter.segment(body)].map((s) => s.segment) : [...body];
  let cut = graphemes.slice(0, room).join('');
  if (graphemes.length > room) cut = cut.replace(/\s+\S*$/, '');
  return cut.trimEnd() + '…' + (url ? '\n\n' + url : '');
}
