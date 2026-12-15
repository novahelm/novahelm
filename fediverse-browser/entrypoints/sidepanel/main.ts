import { mockAccounts, mockFeed } from '@/lib/mock';
import { charsLeft, needsOwnVersion } from '@/lib/compose';
import type { FeedTab } from '@/lib/types';

type PendingShare = { url: string; title: string; text: string };

const feedEl = document.querySelector<HTMLElement>('#feed')!;
const shareEl = document.querySelector<HTMLElement>('#share')!;
let tab: FeedTab = 'all';

function renderFeed() {
  const items = mockFeed.filter((i) => tab === 'all' || i.network === tab);
  feedEl.replaceChildren(
    ...items.map((i) => {
      const a = document.createElement('article');
      const who = document.createElement('small');
      who.textContent = `${i.author.displayName} · ${i.author.handle} · ${i.network}`;
      const p = document.createElement('p');
      p.textContent = i.text;
      a.append(who, p);
      return a;
    }),
  );
}

document.querySelectorAll<HTMLButtonElement>('#tabs button').forEach((b) =>
  b.addEventListener('click', () => {
    tab = b.dataset.tab as FeedTab;
    document.querySelectorAll('#tabs button').forEach((x) => x.setAttribute('aria-selected', String(x === b)));
    renderFeed();
  }),
);

async function renderShare() {
  const { pendingShare } = (await browser.storage.session.get('pendingShare')) as { pendingShare?: PendingShare };
  if (!pendingShare) return;
  shareEl.hidden = false;
  const ta = document.createElement('textarea');
  ta.value = [pendingShare.text, pendingShare.title, pendingShare.url].filter(Boolean).join('\n\n');
  const counter = document.createElement('small');
  const update = () => {
    const left = charsLeft(ta.value, 'bluesky');
    counter.textContent = needsOwnVersion(ta.value, 'bluesky')
      ? `Over Bluesky's limit by ${-left}. A Bluesky version opens to trim.`
      : `${left} left for Bluesky`;
    counter.className = left < 0 ? 'over' : '';
  };
  ta.addEventListener('input', update);
  update();
  const to = document.createElement('p');
  to.textContent = `Posting as: ${mockAccounts.map((a) => a.handle).join(', ')} (mock, nothing is sent)`;
  shareEl.replaceChildren(ta, counter, to);
}

renderFeed();
renderShare();
