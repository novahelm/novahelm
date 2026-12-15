export type Network = 'mastodon' | 'bluesky';

export const NETWORKS: Network[] = ['mastodon', 'bluesky'];
export const NETWORK_LABEL: Record<Network, string> = { mastodon: 'Mastodon', bluesky: 'Bluesky' };

/** v1 allows many accounts per network. Public details only: tokens live in the session record. */
export interface Account {
  id: string;
  network: Network;
  handle: string; // @user@instance.social or user.bsky.social
  displayName: string;
  /** Mastodon instance origin or Bluesky PDS. */
  server: string;
  avatar?: string;
  /** Mastodon's per-server limits; Bluesky is always 300 graphemes. */
  limits?: { maxChars: number; urlChars: number };
  /** Set when a refresh failed and the person has to sign in again. */
  needsSignIn?: boolean;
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

/** What the context menu or toolbar hands the side panel. */
export interface PendingShare {
  url: string;
  title: string;
  description?: string;
  /** Selected text, shared as a quote. */
  quote?: string;
  at: number;
}

export type MastodonVisibility = 'public' | 'unlisted' | 'private';

export interface ShareDraft {
  /** One text for every target. */
  text: string;
  /** Only set when the text runs past 300 and Bluesky is a target. */
  blueskyText?: string;
  link?: { url: string; title: string; description?: string };
  /** One account per network, as in the prototype. */
  targets: Partial<Record<Network, string>>;
  visibility: MastodonVisibility;
}

export interface ShareResult {
  accountId: string;
  network: Network;
  ok: boolean;
  url?: string;
  error?: string;
}

/** Bluesky posts cap at 300 graphemes; Mastodon defaults to 500 and each server can change it. */
export const LIMITS: Record<Network, number> = { bluesky: 300, mastodon: 500 };
