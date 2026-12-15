import { newRkey, postToBluesky, signInBluesky, signOutBluesky } from './bluesky/session.ts';
import { postToMastodon, signInMastodon, signOutMastodon } from './mastodon.ts';
import { randomToken } from './oauth/crypto.ts';
import type { Account, Network, ShareDraft, ShareResult } from './types.ts';

export function signIn(network: Network, input: string): Promise<Account> {
  return network === 'mastodon' ? signInMastodon(input) : signInBluesky(input);
}

export function signOut(account: Account): Promise<void> {
  return account.network === 'mastodon' ? signOutMastodon(account.id) : signOutBluesky(account.id);
}

/** Keys that make a retry of the same share safe. Make a new set for each new share. */
export function retryKeys(): Record<Network, string> {
  return { mastodon: randomToken(16), bluesky: newRkey() };
}

/** Posts the draft to each chosen account at once and reports each result on its own. */
export async function share(draft: ShareDraft, keys: Record<Network, string>, only?: Network[]): Promise<ShareResult[]> {
  const jobs = (Object.entries(draft.targets) as [Network, string | undefined][])
    .filter(([n, id]) => id && (!only || only.includes(n)))
    .map(async ([network, accountId]): Promise<ShareResult> => {
      try {
        const { url } = network === 'mastodon'
          ? await postToMastodon(accountId!, { text: draft.text, visibility: draft.visibility, idempotencyKey: keys.mastodon })
          : await postToBluesky(accountId!, { text: draft.blueskyText ?? draft.text, link: draft.link, rkey: keys.bluesky });
        return { accountId: accountId!, network, ok: true, url };
      } catch (e) {
        return { accountId: accountId!, network, ok: false, error: e instanceof Error ? e.message : String(e) };
      }
    });
  return Promise.all(jobs);
}
