import type { Account, FeedItem } from './types';

// Mock data until the Mastodon and Bluesky clients land. Nothing here calls a network.
export const mockAccounts: Account[] = [
  { id: 'm1', network: 'mastodon', handle: '@demo@mastodon.social', displayName: 'Demo (Mastodon)', server: 'https://mastodon.social' },
  { id: 'b1', network: 'bluesky', handle: 'demo.bsky.social', displayName: 'Demo (Bluesky)', server: 'https://bsky.social' },
];

export const mockFeed: FeedItem[] = [
  { id: '1', accountId: 'm1', network: 'mastodon', author: { handle: '@alex@fosstodon.org', displayName: 'Alex' }, text: 'Trying out a side panel feed while I browse. Feels right.', url: 'https://example.com/1', createdAt: new Date().toISOString() },
  { id: '2', accountId: 'b1', network: 'bluesky', author: { handle: 'sam.bsky.social', displayName: 'Sam' }, text: 'Cross-posting without two tabs open is the dream.', url: 'https://example.com/2', createdAt: new Date().toISOString() },
];
