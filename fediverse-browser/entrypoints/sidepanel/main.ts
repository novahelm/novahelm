import { mockFeed } from '@/lib/mock';
import { charsLeft, lengthFor, limitFor, shareText } from '@/lib/compose';
import { BLUESKY_CLIENT_ID } from '@/lib/config';
import { retryKeys, share, signIn, signOut } from '@/lib/share';
import { getAccounts, getDefaults, redirectUrl, setDefault } from '@/lib/store';
import { graphemeLength, trimToFit } from '@/lib/text';
import {
  NETWORKS, NETWORK_LABEL,
  type Account, type FeedTab, type MastodonVisibility, type Network, type PendingShare, type ShareResult,
} from '@/lib/types';
import { fill, h, safeHref } from './h';

type View = 'home' | 'add' | 'add-mastodon' | 'add-bluesky' | 'accounts' | 'compose';

interface Compose {
  isShare: boolean;
  link?: { url: string; title: string; description?: string };
  text: string;
  bskyText: string;
  bskyEdited: boolean;
  on: Record<Network, boolean>;
  pick: Partial<Record<Network, string>>;
  visibility: MastodonVisibility;
  keys: Record<Network, string>;
  posting: boolean;
  results?: ShareResult[];
}

const app = document.querySelector<HTMLElement>('#app')!;
let view: View = 'home';
let accounts: Account[] = [];
let defaults: Partial<Record<Network, string>> = {};
let tab: FeedTab = 'all';
let compose: Compose | undefined;
let busy = '';
let error = '';
let toastTimer: number | undefined;

const dot = (n: Network) => h('span', { class: `dot ${n}`, 'aria-hidden': 'true' });
const byNetwork = (n: Network) => accounts.filter((a) => a.network === n);
const accountById = (id?: string) => accounts.find((a) => a.id === id);

async function load() {
  [accounts, defaults] = await Promise.all([getAccounts(), getDefaults()]);
}

function go(v: View) {
  view = v;
  error = '';
  render();
}

function toast(msg: string) {
  document.querySelector('.toast')?.remove();
  const t = h('div', { class: 'toast', role: 'status' }, msg);
  document.body.append(t);
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => t.remove(), 3200);
}

// ---------- shell ----------

function header() {
  return h('header', { class: 'top' },
    h('span', { class: 'logo', 'aria-hidden': 'true' }, 'FB'),
    h('b', { class: 'title' }, 'Fediverse Browser'),
    accounts.length > 0 && h('button', { type: 'button', class: 'chip', onclick: () => go('accounts') },
      dot('mastodon'), dot('bluesky'), `${accounts.length} account${accounts.length === 1 ? '' : 's'}`),
  );
}

function back(label: string, to: View) {
  return h('button', { type: 'button', class: 'link-btn', onclick: () => go(to) }, label);
}

function errorBox() {
  return error ? h('p', { class: 'error', role: 'alert' }, error) : null;
}

function render() {
  const body =
    view === 'add' ? addView()
    : view === 'add-mastodon' ? signInView('mastodon')
    : view === 'add-bluesky' ? signInView('bluesky')
    : view === 'accounts' ? accountsView()
    : view === 'compose' ? composeView()
    : homeView();
  app.replaceChildren(header(), body);
}

// ---------- add an account ----------

function addView() {
  return h('div', { class: 'pane' },
    accounts.length > 0 && back('Back', 'home'),
    h('h2', {}, accounts.length ? 'Add another account' : 'Read and share on the open social web'),
    h('p', { class: 'muted' }, 'Share pages without leaving what you are reading. Add as many accounts as you like, on either network.'),
    h('button', { type: 'button', class: 'big', onclick: () => go('add-mastodon') }, dot('mastodon'), h('span', {}, 'Add a Mastodon account')),
    h('button', { type: 'button', class: 'big', onclick: () => go('add-bluesky') }, dot('bluesky'), h('span', {}, 'Add a Bluesky account')),
    !BLUESKY_CLIENT_ID && h('p', { class: 'note' }, 'Bluesky sign-in isn’t set up in this build yet.'),
  );
}

function signInView(network: Network) {
  const isM = network === 'mastodon';
  const input = h('input', {
    id: 'who', type: 'text', autocomplete: 'off', spellcheck: 'false',
    placeholder: isM ? 'mastodon.social' : 'you.bsky.social',
  });
  const submit = async (e: Event) => {
    e.preventDefault();
    if (busy || !input.value.trim()) return;
    busy = network;
    error = '';
    render();
    try {
      const a = await signIn(network, input.value);
      await load();
      busy = '';
      toast(`Signed in as ${a.handle}`);
      go(compose ? 'compose' : 'home');
    } catch (err) {
      busy = '';
      error = err instanceof Error ? err.message : String(err);
      render();
    }
  };
  const waiting = busy === network;
  const form = h('form', { class: 'pane', onsubmit: submit },
    back('Back', 'add'),
    h('h2', {}, isM ? 'Which Mastodon server?' : 'Your Bluesky handle'),
    h('label', { for: 'who' }, isM ? 'Your server' : 'Handle'),
    input,
    h('span', { class: 'muted small' }, isM
      ? 'Like mastodon.social or fosstodon.org. The extension registers itself with your server, then you approve on its page.'
      : 'We find your server from your handle, then you approve on its sign-in page. No app password needed.'),
    errorBox(),
    h('button', { type: 'submit', class: 'primary', disabled: waiting }, waiting ? 'Waiting for the sign-in page…' : 'Continue'),
  );
  queueMicrotask(() => input.focus());
  return form;
}

// ---------- accounts ----------

function accountsView() {
  const groups = NETWORKS.filter((n) => byNetwork(n).length).map((n) =>
    h('section', { class: 'group' },
      h('h3', {}, dot(n), `${NETWORK_LABEL[n]} (${byNetwork(n).length})`),
      ...byNetwork(n).map((a) => {
        const isDefault = defaults[n] === a.id;
        return h('div', { class: 'acct' },
          h('div', { class: 'who' },
            h('b', {}, a.displayName),
            h('span', { class: 'mono small' }, a.handle),
            a.needsSignIn && h('span', { class: 'warn small' }, 'Signed out. Sign in again to post.'),
          ),
          isDefault
            ? h('span', { class: 'tag' }, 'Default')
            : h('button', { type: 'button', class: 'small-btn', onclick: async () => { await setDefault(n, a.id); await load(); render(); } }, 'Make default'),
          a.needsSignIn && h('button', { type: 'button', class: 'small-btn', onclick: () => go(n === 'mastodon' ? 'add-mastodon' : 'add-bluesky') }, 'Sign in'),
          h('button', {
            type: 'button', class: 'small-btn danger', 'aria-label': `Remove ${a.handle}`,
            onclick: async () => {
              if (!confirm(`Remove ${a.handle} from Fediverse Browser? This signs it out here.`)) return;
              await signOut(a);
              await load();
              toast(`Removed ${a.handle}`);
              go(accounts.length ? 'accounts' : 'add');
            },
          }, 'Remove'),
        );
      }),
    ),
  );
  return h('div', { class: 'pane' },
    back('Back', compose ? 'compose' : 'home'),
    h('h2', {}, 'Your accounts'),
    h('p', { class: 'muted small' }, 'Each network posts from its default account unless you pick another when you share. Sign-ins stay on this device.'),
    ...groups,
    h('button', { type: 'button', class: 'big', onclick: () => go('add') }, h('span', {}, '+ Add an account')),
    h('details', { class: 'small muted' },
      h('summary', {}, 'Sign-in details'),
      h('p', {}, 'Servers send you back to this address after you approve:'),
      h('code', {}, redirectUrl()),
    ),
  );
}

// ---------- home (Read layer comes next) ----------

function homeView() {
  if (!accounts.length) return addView();
  const items = mockFeed.filter((i) => tab === 'all' || i.network === tab);
  const tabs = h('div', { class: 'tabs', role: 'tablist', 'aria-label': 'Filter timeline' },
    ...(['all', 'mastodon', 'bluesky'] as FeedTab[]).map((t) =>
      h('button', { type: 'button', role: 'tab', 'aria-selected': String(tab === t), onclick: () => { tab = t; render(); } },
        t === 'all' ? 'All' : NETWORK_LABEL[t])),
  );
  return h('div', { class: 'home' },
    tabs,
    h('div', { class: 'feed' },
      h('p', { class: 'note' }, 'Your timeline comes with the Read layer. These are sample posts.'),
      ...items.map((i) => h('article', {},
        h('div', { class: 'meta' }, h('b', {}, i.author.displayName), h('span', { class: 'mono small' }, i.author.handle)),
        h('span', { class: 'small muted' }, dot(i.network), NETWORK_LABEL[i.network]),
        h('p', {}, i.text),
      )),
    ),
    h('footer', { class: 'bar' },
      h('button', { type: 'button', class: 'secondary', onclick: shareCurrentPage }, 'Share this page'),
      h('button', { type: 'button', class: 'primary', onclick: () => openCompose(undefined) }, 'New post'),
    ),
  );
}

async function shareCurrentPage() {
  const [t] = await browser.tabs.query({ active: true, currentWindow: true });
  const { currentPage } = (await browser.storage.session.get('currentPage')) as { currentPage?: { tabId?: number; url: string; title: string } };
  const url = t?.url ?? (currentPage && currentPage.tabId === t?.id ? currentPage.url : undefined);
  if (!url || !/^https?:/.test(url)) {
    toast('Right-click the page and pick “Share this page” to share it.');
    return;
  }
  openCompose({ url, title: t?.title ?? currentPage?.title ?? '', at: Date.now() });
}

// ---------- compose ----------

function openCompose(p: PendingShare | undefined) {
  const text = p ? shareText(p) : '';
  const pick: Partial<Record<Network, string>> = {};
  for (const n of NETWORKS) {
    const usable = byNetwork(n).filter((a) => !a.needsSignIn);
    pick[n] = usable.find((a) => a.id === defaults[n])?.id ?? usable[0]?.id;
  }
  compose = {
    isShare: !!p,
    link: p && /^https?:/.test(p.url) ? { url: p.url, title: p.title, description: p.description } : undefined,
    text,
    bskyText: trimToFit(text),
    bskyEdited: false,
    on: { mastodon: !!pick.mastodon, bluesky: !!pick.bluesky },
    pick,
    visibility: 'public',
    keys: retryKeys(),
    posting: false,
  };
  go('compose');
}

function needSplit(c: Compose) {
  return c.on.bluesky && !!c.pick.bluesky && graphemeLength(c.text) > limitFor('bluesky');
}

function composeView() {
  const c = compose;
  if (!c) return homeView();

  const targets = h('div', { class: 'targets' });
  const bskyBox = h('div', { class: 'split' });
  const card = h('div', { class: 'card' });
  const results = h('div', { class: 'results' });
  const post = h('button', { type: 'button', class: 'primary wide' });

  const main = h('textarea', { id: 'txt', rows: 7, placeholder: 'What are you reading?' });
  main.value = c.text;
  main.addEventListener('input', () => {
    c.text = main.value;
    if (!c.bskyEdited) { c.bskyText = trimToFit(c.text); bsky.value = c.bskyText; }
    refresh();
  });

  const bsky = h('textarea', { id: 'bsk', rows: 5 });
  bsky.value = c.bskyText;
  bsky.addEventListener('input', () => { c.bskyText = bsky.value; c.bskyEdited = true; refresh(); });

  function count(n: Network) {
    const a = accountById(c!.pick[n]);
    const text = n === 'bluesky' && needSplit(c!) ? c!.bskyText : c!.text;
    return { len: lengthFor(text, n, a), max: limitFor(n, a), over: charsLeft(text, n, a) < 0 };
  }

  function refresh() {
    targets.replaceChildren(...NETWORKS.map((n) => {
      const list = byNetwork(n).filter((a) => !a.needsSignIn);
      const { len, max, over } = count(n);
      const box = h('input', { type: 'checkbox', id: `to-${n}`, checked: c!.on[n] && list.length > 0, disabled: !list.length || c!.posting });
      box.addEventListener('change', () => { c!.on[n] = box.checked; refresh(); });
      return h('div', { class: 'target' },
        h('div', { class: 'row' },
          box,
          h('label', { for: `to-${n}` }, dot(n), NETWORK_LABEL[n]),
          h('span', { class: `mono small ${c!.on[n] && over ? 'over' : 'muted'}` }, `${len} / ${max}`),
        ),
        !list.length && h('button', { type: 'button', class: 'link-btn', onclick: () => go(n === 'mastodon' ? 'add-mastodon' : 'add-bluesky') },
          `No ${NETWORK_LABEL[n]} account yet. Add one`),
        list.length > 1 && h('div', { class: 'pills' }, ...list.map((a) =>
          h('button', {
            type: 'button', class: 'pill', 'aria-pressed': String(c!.pick[n] === a.id), disabled: c!.posting,
            onclick: () => { c!.pick[n] = a.id; refresh(); },
          }, a.handle))),
        list.length === 1 && h('span', { class: 'mono small muted' }, list[0]!.handle),
        n === 'mastodon' && list.length > 0 && visibilityPicker(),
      );
    }));

    bskyBox.hidden = !needSplit(c!);
    if (needSplit(c!)) {
      const { len, max } = count('bluesky');
      fill(bskyBox, 
        h('div', { class: 'row' },
          dot('bluesky'),
          h('label', { for: 'bsk' }, `Bluesky version: trim to ${max}`),
          h('span', { class: `mono small ${len > max ? 'over' : ''}` }, `${len} / ${max}`),
        ),
        bsky,
        h('span', { class: 'small' }, 'Your full text still goes to Mastodon. This box only opened because the text runs over 300.'),
        c!.bskyEdited && h('button', { type: 'button', class: 'link-btn', onclick: () => {
          c!.bskyEdited = false; c!.bskyText = trimToFit(c!.text); bsky.value = c!.bskyText; refresh();
        } }, 'Start over from your full text'),
      );
    }

    card.hidden = !c!.link;
    if (c!.link) {
      fill(card, 
        h('span', { class: 'mono small muted' }, new URL(c!.link.url).host),
        h('b', {}, c!.link.title || c!.link.url),
        c!.link.description && h('span', { class: 'small muted' }, c!.link.description),
        h('span', { class: 'small muted' }, 'Bluesky shows this card. Mastodon builds its own from the link.'),
      );
    }

    results.replaceChildren(...(c!.results ?? []).map((r) => {
      const a = accountById(r.accountId);
      return h('div', { class: `result ${r.ok ? 'ok' : 'bad'}` },
        dot(r.network),
        h('span', {}, r.ok ? `Posted as ${a?.handle ?? NETWORK_LABEL[r.network]}` : `${NETWORK_LABEL[r.network]} didn’t post: ${r.error}`),
        r.ok && safeHref(r.url) && h('a', { href: safeHref(r.url), target: '_blank', rel: 'noopener noreferrer' }, 'Open'),
      );
    }));

    const chosen = NETWORKS.filter((n) => c!.on[n] && c!.pick[n]);
    const empty = !c!.text.trim();
    const tooLong = chosen.some((n) => count(n).over);
    post.disabled = c!.posting || !chosen.length || empty || tooLong;
    post.textContent = c!.posting ? 'Posting…'
      : !chosen.length ? 'Pick a network'
      : `${c!.results?.some((r) => !r.ok) ? 'Try again on' : 'Post to'} ${chosen.map((n) => NETWORK_LABEL[n]).join(' and ')}`;
  }

  function visibilityPicker() {
    const sel = h('select', { id: 'vis', disabled: c!.posting },
      h('option', { value: 'public' }, 'Public'),
      h('option', { value: 'unlisted' }, 'Quiet public'),
      h('option', { value: 'private' }, 'Followers only'),
    );
    sel.value = c!.visibility;
    sel.addEventListener('change', () => { c!.visibility = sel.value as MastodonVisibility; });
    return h('label', { class: 'small muted vis' }, 'Who sees it on Mastodon ', sel);
  }

  post.addEventListener('click', async () => {
    const chosen = NETWORKS.filter((n) => c.on[n] && c.pick[n]);
    if (!chosen.length) return;
    c.posting = true;
    refresh();
    const targets: Partial<Record<Network, string>> = {};
    for (const n of chosen) targets[n] = c.pick[n];
    const res = await share({
      text: c.text,
      blueskyText: needSplit(c) ? c.bskyText : undefined,
      link: c.link,
      targets,
      visibility: c.visibility,
    }, c.keys);
    c.posting = false;
    await load();
    // Networks that worked are done; leave only the failed ones ticked for a retry.
    for (const r of res) if (r.ok) c.on[r.network] = false;
    c.results = [...(c.results ?? []).filter((r) => !res.some((x) => x.network === r.network)), ...res];
    if (res.every((r) => r.ok)) {
      toast(`Posted to ${res.map((r) => NETWORK_LABEL[r.network]).join(' and ')}`);
    }
    refresh();
  });

  const view = h('div', { class: 'compose' },
    h('div', { class: 'compose-top' },
      h('button', { type: 'button', class: 'link-btn', onclick: () => { compose = undefined; go('home'); } }, c.results?.length ? 'Done' : 'Cancel'),
      h('b', {}, c.isShare ? 'Share this page' : 'New post'),
      h('span', { class: 'spacer' }),
    ),
    h('div', { class: 'compose-body' },
      h('span', { class: 'label' }, 'Post to'),
      targets,
      h('label', { for: 'txt', class: 'label' }, 'Your post'),
      main,
      card,
      bskyBox,
      results,
    ),
    h('footer', { class: 'bar' }, post),
  );
  refresh();
  return view;
}

// ---------- wiring ----------

async function takePendingShare() {
  const { pendingShare } = (await browser.storage.session.get('pendingShare')) as { pendingShare?: PendingShare };
  if (!pendingShare) return;
  await browser.storage.session.remove('pendingShare');
  if (Date.now() - pendingShare.at > 10 * 60_000) return; // stale
  openCompose(pendingShare);
}

browser.storage.onChanged.addListener((changes, area) => {
  if (area === 'session' && changes.pendingShare?.newValue) void takePendingShare();
  if (area === 'local' && (changes.accounts || changes.defaults) && !busy) {
    void load().then(() => { if (view !== 'compose') render(); });
  }
});

void (async () => {
  await load();
  render();
  await takePendingShare();
})();
