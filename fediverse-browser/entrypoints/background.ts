import type { PendingShare } from '@/lib/types';

type Tab = { id?: number; windowId?: number; url?: string; title?: string };

export default defineBackground(() => {
  browser.runtime.onInstalled.addListener(async () => {
    await browser.contextMenus.removeAll();
    browser.contextMenus.create({ id: 'fedi-share-page', title: 'Share this page', contexts: ['page', 'frame'] });
    browser.contextMenus.create({ id: 'fedi-share-quote', title: 'Share selection as a quote', contexts: ['selection'] });
    browser.contextMenus.create({ id: 'fedi-share-link', title: 'Share this link', contexts: ['link'] });
  });

  browser.contextMenus.onClicked.addListener((info, tab) => {
    if (typeof info.menuItemId !== 'string' || !info.menuItemId.startsWith('fedi-share')) return;
    // Open the panel first: browsers only allow it straight from the click, before any await.
    openPanel(tab?.windowId);
    void stashShare(info, tab);
  });

  // The toolbar button opens the panel and remembers the page, for its "Share this page" button.
  browser.action.onClicked.addListener((tab) => {
    openPanel(tab.windowId);
    void browser.storage.session.set({ currentPage: { tabId: tab.id, url: tab.url ?? '', title: tab.title ?? '' } });
  });
});

function openPanel(windowId?: number) {
  if (import.meta.env.FIREFOX) {
    // Firefox-only API, not in WXT's Chrome-shaped types.
    void (browser as unknown as { sidebarAction: { open(): Promise<void> } }).sidebarAction.open().catch(() => undefined);
  } else if (windowId !== undefined) {
    void browser.sidePanel.open({ windowId }).catch(() => undefined);
  }
}

async function stashShare(
  info: { menuItemId: string | number; linkUrl?: string; pageUrl?: string; selectionText?: string },
  tab?: Tab,
) {
  const isLink = info.menuItemId === 'fedi-share-link' && info.linkUrl;
  const pageUrl = info.pageUrl ?? tab?.url ?? '';
  const meta = isLink ? undefined : await readPageMeta(tab?.id);
  const share: PendingShare = isLink
    ? { url: info.linkUrl!, title: '', at: Date.now() }
    : {
        url: meta?.url || pageUrl,
        title: meta?.title || tab?.title || '',
        description: meta?.description,
        quote: info.menuItemId === 'fedi-share-quote' ? info.selectionText : undefined,
        at: Date.now(),
      };
  await browser.storage.session.set({ pendingShare: share });
}

/** The page's own preview tags, for the link card. activeTab allows this only right after the click. */
async function readPageMeta(tabId?: number): Promise<{ url?: string; title?: string; description?: string } | undefined> {
  if (tabId === undefined) return undefined;
  try {
    const [res] = await browser.scripting.executeScript({
      target: { tabId },
      func: () => {
        const meta = (sel: string) => document.querySelector<HTMLMetaElement>(sel)?.content?.trim() || undefined;
        const canonical = document.querySelector<HTMLLinkElement>('link[rel="canonical"]')?.href;
        return {
          url: canonical && /^https?:/.test(canonical) ? canonical : location.href,
          title: meta('meta[property="og:title"]') ?? document.title,
          description: meta('meta[property="og:description"]') ?? meta('meta[name="description"]'),
        };
      },
    });
    return res?.result as { url?: string; title?: string; description?: string } | undefined;
  } catch {
    return undefined; // browser pages and stores can't be read
  }
}
