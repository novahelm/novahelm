# Fediverse Browser

A browser extension for sharing to and reading the open social web without leaving the page you're on.

Status: v1 in progress. Mock data only; nothing is posted or fetched yet.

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
- `lib/`: types, the cross-post rule, mock data

## Contributing

See [CONTRIBUTING.md](../CONTRIBUTING.md) at the repository root. Before a pull request, run `pnpm typecheck`,
`pnpm build` and `pnpm build:firefox` in this folder.

## Licence

Apache-2.0, see [LICENSE](LICENSE) and [NOTICE](NOTICE).
