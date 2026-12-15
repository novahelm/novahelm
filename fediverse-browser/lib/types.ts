export type Network = 'mastodon' | 'bluesky';

/** v1 allows many accounts per network. */
export interface Account {
  id: string;
  network: Network;
  handle: string; // @user@instance.social or user.bsky.social
  displayName: string;
  /** Mastodon instance origin or Bluesky PDS. */
  server: string;
}

export interface FeedItem {
  id: string;
  accountId: string; // which of the user's accounts saw it
  network: Network;
  author: { handle: string; displayName: string; avatar?: string };
  text: string;
  url: string;
  createdAt: string;
}

/** Unified feed with filter tabs. */
export type FeedTab = 'all' | Network;

export interface ShareDraft {
  url: string;
  title: string;
  text: string;
  targets: string[]; // account ids
}

/** Bluesky posts cap at 300 characters; Mastodon defaults to 500. */
export const LIMITS: Record<Network, number> = { bluesky: 300, mastodon: 500 };
