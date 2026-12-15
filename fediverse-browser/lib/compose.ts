import { graphemeLength, mastodonLength } from './text.ts';
import { LIMITS, type Account, type Network } from './types.ts';

/** How long `text` is in the way `network` counts it. */
export function lengthFor(text: string, network: Network, account?: Account): number {
  return network === 'bluesky' ? graphemeLength(text) : mastodonLength(text, account?.limits?.urlChars ?? 23);
}

export function limitFor(network: Network, account?: Account): number {
  return network === 'mastodon' ? (account?.limits?.maxChars ?? LIMITS.mastodon) : LIMITS.bluesky;
}

/**
 * v1 rule: one text for every target. Only when the text runs past a
 * network's limit does that network get its own version to trim.
 */
export function needsOwnVersion(text: string, network: Network, account?: Account): boolean {
  return lengthFor(text, network, account) > limitFor(network, account);
}

export function charsLeft(text: string, network: Network, account?: Account): number {
  return limitFor(network, account) - lengthFor(text, network, account);
}

/** The starting text for a share: the quote, then the title, then the link. */
export function shareText(p: { url: string; title: string; quote?: string }): string {
  const quote = p.quote?.trim() ? `“${p.quote.trim()}”` : '';
  return [quote, quote ? '' : p.title.trim(), p.url].filter(Boolean).join('\n\n');
}
