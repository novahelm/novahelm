import { defineConfig } from 'wxt';

// One codebase, two targets: `pnpm build` (Chrome) and `pnpm build:firefox`, both Manifest V3.
// WXT maps the `sidepanel` entrypoint to Chrome's side_panel and Firefox's sidebar_action.
export default defineConfig({
  manifestVersion: 3,
  manifest: ({ browser }) => ({
    name: 'Fediverse Browser',
    description: 'Share any page to Mastodon and Bluesky, and read your feeds in a side panel.',
    permissions: [
      'storage',
      'contextMenus',
      'activeTab',
      'scripting', // read a page's title and description when you share it (only the tab you clicked)
      'identity',
      ...(browser === 'firefox' ? [] : ['sidePanel']),
    ],
    action: { default_title: 'Fediverse Browser' },
    // No host permissions: Mastodon and Bluesky APIs allow cross-origin requests.
    ...(browser === 'firefox' && {
      browser_specific_settings: { gecko: { id: 'fediverse-browser@novahelm.dev' } },
    }),
  }),
});
