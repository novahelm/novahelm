# Fediverse Browser

A browser extension for sharing to and reading the open social web without leaving the page you're on.

Status: v1 in progress. The Share layer posts for real to Mastodon and Bluesky. The timeline is still sample data until the Read layer lands.

## v1 scope (locked Dec 6, 2026)

- **Layers:** Share + Read. Page conversations and a comments layer come later.
- **Networks:** Mastodon and Bluesky. No Threads.
- **Browsers:** Chrome and Firefox, Manifest V3.
- **Where the feed lives:** the browser side panel (Chrome `side_panel`, Firefox `sidebar_action`).
- **Feed:** one unified timeline with filter tabs: All, Mastodon, Bluesky.
- **Accounts:** many accounts per network.
- **Bluesky sign-in:** OAuth (atproto OAuth needs a hosted client-metadata file).
- **Mastodon sign-in:** per-instance OAuth app via `identity.launchWebAuthFlow`.
- **Cross-posting:** one text for every target. Only when it runs past Bluesky's 300-character limit does a Bluesky version open to trim.

## Roadmap

1. Share: right-click or toolbar, compose, post to chosen accounts.
2. Read: side panel feed across accounts.
3. Page conversations: posts that link to the page you're on.
4. Comments layer: needs its own server.

## Share layer

- **Ways in:** right-click a page ("Share this page"), a selection ("Share selection as a quote") or a link ("Share this link"), or open the panel and pick "Share this page" or "New post".
- **Compose:** tick Mastodon, Bluesky or both, pick which account when you have more than one, and see each network's count (Mastodon counts every link as the server's URL length; Bluesky counts graphemes). Over 300, a Bluesky version opens pre-trimmed, keeping the link at the end, until you edit it yourself.
- **Posting:** each network posts on its own, so one failing doesn't block the other, and "Try again" reuses the same idempotency key (Mastodon) or record key (Bluesky), so a retry can't double-post.
- **Bluesky posts** get link and hashtag facets and a link card from the page's title and description.
- **Accounts:** many per network, one default each, remove signs out and revokes tokens.

### Sign-in and storage

- **Mastodon:** the extension registers itself on your server (`POST /api/v1/apps`), then signs in with OAuth + PKCE through `identity.launchWebAuthFlow`. Scopes: `read write:statuses`.
- **Bluesky:** atproto OAuth with PAR, PKCE and DPoP. The handle resolves to your DID and PDS, and the PDS names its authorization server. Public-client sessions last up to two weeks; after that the account shows "Sign in again".
- **Storage:** tokens live in `browser.storage.local`; the DPoP private key is a non-extractable WebCrypto key in IndexedDB. Nothing leaves the browser except calls to your own servers. No secrets are in this repo.
- **Permissions:** no host permissions. Mastodon and Bluesky APIs allow cross-origin requests. `scripting` + `activeTab` read only the tab you right-clicked, for its title and description.

### Bluesky sign-in file

atproto OAuth identifies an app by the URL of a public JSON file. Ours is [`oauth/client-metadata.json`](oauth/client-metadata.json), and it must be served at exactly its `client_id`:

`https://novahelm.dev/fediverse-browser/client-metadata.json`

- Serve it over HTTPS with `Content-Type: application/json`, no redirect and no sign-in in front of it. Bluesky's servers fetch it each time someone signs in.
- Its `redirect_uris` are the extension's fixed redirect URLs. Chrome's ID comes from the public key in `keys/chrome-dev.pub.pem` (`pmiljjifogjcngdbdbojjifbkdkgiedo`); Firefox's comes from the gecko id. The panel shows the URL in use under Accounts, "Sign-in details": if it isn't in the file, Bluesky refuses the sign-in.
- A Chrome Web Store or Firefox Add-ons listing may get a different ID. Add its redirect URL to the file and publish it again before release.
- A fork can host its own copy and build with `WXT_BLUESKY_CLIENT_ID=<its URL>`.

## Develop

```bash
pnpm install
pnpm dev            # Chrome, hot reload
pnpm dev:firefox    # Firefox
pnpm build          # .output/chrome-mv3
pnpm build:firefox  # .output/firefox-mv3
```

Built with [WXT](https://wxt.dev). Code layout:

- `entrypoints/background.ts`: context menu share and opening the panel
- `entrypoints/sidepanel/`: the feed and share composer
- `lib/mastodon.ts`, `lib/bluesky/`: sign-in, token refresh and posting
- `lib/oauth/`: PKCE and DPoP helpers
- `lib/store.ts`, `lib/share.ts`: accounts and sessions, posting to several accounts at once
- `lib/text.ts`, `lib/compose.ts`: counting, links, tags, the 300 trim
- `test/`: unit tests (`pnpm test`, Node 22.6 or later)

## Contributing

See [CONTRIBUTING.md](../CONTRIBUTING.md) at the repository root. Before a pull request, run `pnpm typecheck`,
`pnpm test`, `pnpm build` and `pnpm build:firefox` in this folder.

## Licence

Apache-2.0, see [LICENSE](LICENSE) and [NOTICE](NOTICE).
