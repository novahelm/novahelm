import { idbDel } from './idb.ts';
import type { Account, Network } from './types.ts';

/**
 * Everything is kept on this device in the extension's own storage:
 * `accounts` holds public details, `session:<id>` holds that account's tokens,
 * and Bluesky's DPoP keys sit in IndexedDB. Nothing is synced.
 */
const ACCOUNTS = 'accounts';
const DEFAULTS = 'defaults';
const sessionKey = (id: string) => `session:${id}`;

export async function getAccounts(): Promise<Account[]> {
  const { [ACCOUNTS]: list } = await browser.storage.local.get(ACCOUNTS);
  return (list as Account[] | undefined) ?? [];
}

export async function getAccount(id: string): Promise<Account | undefined> {
  return (await getAccounts()).find((a) => a.id === id);
}

export async function saveAccount(account: Account, session?: unknown): Promise<void> {
  const list = await getAccounts();
  const i = list.findIndex((a) => a.id === account.id);
  if (i >= 0) list[i] = account;
  else list.push(account);
  await browser.storage.local.set({ [ACCOUNTS]: list, ...(session !== undefined && { [sessionKey(account.id)]: session }) });
  const defaults = await getDefaults();
  if (!defaults[account.network]) await setDefault(account.network, account.id);
}

export async function patchAccount(id: string, patch: Partial<Account>): Promise<void> {
  const a = await getAccount(id);
  if (a) await saveAccount({ ...a, ...patch });
}

export async function removeAccount(id: string): Promise<void> {
  const list = await getAccounts();
  const gone = list.find((a) => a.id === id);
  await browser.storage.local.set({ [ACCOUNTS]: list.filter((a) => a.id !== id) });
  await browser.storage.local.remove(sessionKey(id));
  await idbDel(`dpop:${id}`).catch(() => undefined);
  if (gone) {
    const defaults = await getDefaults();
    if (defaults[gone.network] === id) {
      const next = list.find((a) => a.network === gone.network && a.id !== id);
      await setDefault(gone.network, next?.id);
    }
  }
}

export async function getSession<T>(id: string): Promise<T | undefined> {
  const { [sessionKey(id)]: s } = await browser.storage.local.get(sessionKey(id));
  return s as T | undefined;
}

export async function setSession(id: string, session: unknown): Promise<void> {
  await browser.storage.local.set({ [sessionKey(id)]: session });
}

/** The account each network posts from unless the person picks another. */
export async function getDefaults(): Promise<Partial<Record<Network, string>>> {
  const { [DEFAULTS]: d } = await browser.storage.local.get(DEFAULTS);
  return (d as Partial<Record<Network, string>> | undefined) ?? {};
}

export async function setDefault(network: Network, id: string | undefined): Promise<void> {
  const d = await getDefaults();
  if (id) d[network] = id;
  else delete d[network];
  await browser.storage.local.set({ [DEFAULTS]: d });
}

/** Where every OAuth sign-in lands. Servers must list this exact URL. */
export function redirectUrl(): string {
  return browser.identity.getRedirectURL();
}

/** Opens the server's own sign-in page and returns the URL it sent the browser back to. */
export async function launchSignIn(url: string): Promise<string> {
  const back = await browser.identity.launchWebAuthFlow({ url, interactive: true });
  if (!back) throw new Error('Sign-in was closed before it finished.');
  return back;
}
