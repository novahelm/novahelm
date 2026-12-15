export default defineBackground(() => {
  // Share layer: right-click a page or link -> "Share to the Fediverse".
  browser.runtime.onInstalled.addListener(() => {
    browser.contextMenus.create({
      id: 'fedi-share',
      title: 'Share to the Fediverse',
      contexts: ['page', 'link', 'selection'],
    });
  });

  browser.contextMenus.onClicked.addListener(async (info, tab) => {
    if (info.menuItemId !== 'fedi-share') return;
    const url = info.linkUrl ?? info.pageUrl ?? tab?.url ?? '';
    await browser.storage.session.set({
      pendingShare: { url, title: tab?.title ?? '', text: info.selectionText ?? '' },
    });
    await openPanel(tab?.windowId);
  });

  // Toolbar button opens the side panel (Read layer).
  browser.action.onClicked.addListener((tab) => openPanel(tab.windowId));
});

async function openPanel(windowId?: number) {
  if (import.meta.env.FIREFOX) {
    // Firefox-only API, not in WXT's Chrome-shaped types.
    await (browser as unknown as { sidebarAction: { open(): Promise<void> } }).sidebarAction.open();
  } else if (windowId !== undefined) {
    await browser.sidePanel.open({ windowId });
  }
}
