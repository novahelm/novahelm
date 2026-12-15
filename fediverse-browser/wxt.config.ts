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
    // Fixed IDs, so the sign-in redirect URLs in oauth/client-metadata.json stay the same:
    // Firefox from the gecko id, Chrome from this public key (ID pmiljjifogjcngdbdbojjifbkdkgiedo).
    // It's only a public key. A Chrome Web Store listing gets its own ID, to add to that file then.
    ...(browser === 'firefox'
      ? { browser_specific_settings: { gecko: { id: 'fediverse-browser@novahelm.dev' } } }
      : { key: 'MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAwsuRGK9LRLNhfZYQhDFZxsu/pxzXt0eoG0catdAihoe7y9lUS7bZfFYuA/zqlJNgRW8dCEn1B8gOLgEDBY1LiCTVyOy4BzKsiy4zTWycIFj+V6SNisglnkpE3zgZ8i0A22l4Kfy+8r/1OjObxfwmdswrv0kPwYgtPPvoBhn24U8K7PYFn4yKIuD88LmrFJvlN+P5wkKUUnL6MDlHEM4yStu+VvZzsU/245wAPgqU6boBlEBGmTc/xJiswZ1/0D5Lek7P76WF8grzNVB1/toFRXoFYvygNg/DLsdyuPJIQZSb3K9U9T9QR7hertKq8Snsj1hIjf5jbfFBIL3FjufN6wIDAQAB' }),
  }),
});
