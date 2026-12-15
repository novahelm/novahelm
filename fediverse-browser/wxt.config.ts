import { readFileSync } from 'node:fs';
import { defineConfig } from 'wxt';

/** The manifest `key` is the public key's base64 body. There is no private key in this repo. */
function chromeKey(): string {
  const pem = readFileSync(new URL('./keys/chrome-dev.pub.pem', import.meta.url), 'utf8');
  return pem.replace(/-----[A-Z ]+-----/g, '').replace(/\s+/g, '');
}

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
    // Fixed IDs, so the sign-in redirect URLs in oauth/client-metadata.json stay the same:
    // Firefox from the gecko id, Chrome from the public key in keys/ (ID pmiljjifogjcngdbdbojjifbkdkgiedo).
    // A Chrome Web Store listing gets its own ID, to add to that file then.
    ...(browser === 'firefox'
      ? { browser_specific_settings: { gecko: { id: 'fediverse-browser@novahelm.dev' } } }
      : { key: chromeKey() }),
  }),
});
