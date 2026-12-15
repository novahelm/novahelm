/**
 * Bluesky's OAuth names an app by the URL of a public JSON file that describes
 * it (see oauth/client-metadata.example.json). Builds read that URL from
 * WXT_BLUESKY_CLIENT_ID in .env; without it, Bluesky sign-in says it isn't set up.
 */
export const BLUESKY_CLIENT_ID: string = (import.meta.env.WXT_BLUESKY_CLIENT_ID as string | undefined) ?? '';

export const BLUESKY_SCOPE = 'atproto transition:generic';
