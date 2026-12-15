import { byteOffset, findLinks, findTags } from '../text.ts';

export interface Facet {
  index: { byteStart: number; byteEnd: number };
  features: ({ $type: 'app.bsky.richtext.facet#link'; uri: string } | { $type: 'app.bsky.richtext.facet#tag'; tag: string })[];
}

/** Bluesky only makes links and tags clickable when the post says where they are, in UTF-8 bytes. */
export function buildFacets(text: string): Facet[] {
  const links: Facet[] = findLinks(text).map((l) => ({
    index: { byteStart: byteOffset(text, l.start), byteEnd: byteOffset(text, l.end) },
    features: [{ $type: 'app.bsky.richtext.facet#link', uri: l.value }],
  }));
  const tags: Facet[] = findTags(text).map((t) => ({
    index: { byteStart: byteOffset(text, t.start), byteEnd: byteOffset(text, t.end) },
    features: [{ $type: 'app.bsky.richtext.facet#tag', tag: t.value }],
  }));
  return [...links, ...tags].sort((a, b) => a.index.byteStart - b.index.byteStart);
}
