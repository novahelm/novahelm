/**
 * Bluesky's OAuth names an app by the URL of a public JSON file that describes it.
 * The file is oauth/client-metadata.json in this folder, published at this URL.
 * A fork or self-hosted copy can point at its own file with WXT_BLUESKY_CLIENT_ID.
 */
export const DEFAULT_BLUESKY_CLIENT_ID = 'https://novahelm.dev/fediverse-browser/client-metadata.json';

const env = (import.meta as { env?: Record<string, string | undefined> }).env;
export const BLUESKY_CLIENT_ID: string = env?.WXT_BLUESKY_CLIENT_ID || DEFAULT_BLUESKY_CLIENT_ID;

export const BLUESKY_SCOPE = 'atproto transition:generic';
