// atproto identity: handle -> DID -> DID document -> PDS -> authorization server.
// Every endpoint used here sends CORS headers, so no host permissions are needed.

const PUBLIC_API = 'https://public.api.bsky.app';

export interface Identity { did: string; handle: string; pds: string }

export interface AuthServer {
  issuer: string;
  authorization_endpoint: string;
  token_endpoint: string;
  pushed_authorization_request_endpoint: string;
  revocation_endpoint?: string;
  dpop_signing_alg_values_supported?: string[];
  scopes_supported?: string[];
}

interface DidDoc {
  id: string;
  alsoKnownAs?: string[];
  service?: { id: string; type: string; serviceEndpoint: string }[];
}

export function normalizeHandle(input: string): string {
  const h = input.trim().replace(/^@/, '').replace(/^at:\/\//, '').toLowerCase();
  if (!/^([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z]([a-z0-9-]*[a-z0-9])?$/.test(h)) {
    throw new Error('That doesn’t look like a Bluesky handle, like you.bsky.social.');
  }
  return h;
}

async function getJson<T>(url: string, what: string): Promise<T> {
  const res = await fetch(url, { headers: { Accept: 'application/json' } });
  if (!res.ok) throw new Error(`${what} failed (${res.status}).`);
  return (await res.json()) as T;
}

async function resolveDid(handle: string): Promise<string> {
  const { did } = await getJson<{ did: string }>(
    `${PUBLIC_API}/xrpc/com.atproto.identity.resolveHandle?handle=${encodeURIComponent(handle)}`,
    'Finding that handle',
  );
  return did;
}

async function didDocument(did: string): Promise<DidDoc> {
  if (did.startsWith('did:plc:')) return getJson<DidDoc>(`https://plc.directory/${did}`, 'Reading the account record');
  if (did.startsWith('did:web:')) {
    const host = decodeURIComponent(did.slice('did:web:'.length));
    if (host.includes(':') || host.includes('/')) throw new Error('This kind of account address isn’t supported.');
    return getJson<DidDoc>(`https://${host}/.well-known/did.json`, 'Reading the account record');
  }
  throw new Error('This kind of account address isn’t supported.');
}

/** Resolves a handle both ways: the DID document has to claim the handle back. */
export async function resolveIdentity(input: string): Promise<Identity> {
  const handle = normalizeHandle(input);
  const did = await resolveDid(handle);
  const doc = await didDocument(did);
  if (doc.id !== did) throw new Error('The account record doesn’t match that handle.');
  if (!(doc.alsoKnownAs ?? []).some((a) => a.toLowerCase() === `at://${handle}`)) {
    throw new Error('That handle isn’t confirmed by its account.');
  }
  const pds = doc.service?.find((s) => s.id.endsWith('#atproto_pds') && s.type === 'AtprotoPersonalDataServer')?.serviceEndpoint;
  if (!pds) throw new Error('This account has no server listed.');
  return { did, handle, pds: new URL(pds).origin };
}

export async function authServerFor(pds: string): Promise<AuthServer> {
  const pr = await getJson<{ authorization_servers?: string[] }>(`${pds}/.well-known/oauth-protected-resource`, 'Reading the server’s sign-in details');
  const servers = pr.authorization_servers ?? [];
  if (servers.length !== 1 || !servers[0]) throw new Error('The server’s sign-in details are incomplete.');
  const origin = new URL(servers[0]).origin;
  const meta = await getJson<AuthServer>(`${origin}/.well-known/oauth-authorization-server`, 'Reading the sign-in server');
  if (meta.issuer !== origin) throw new Error('The sign-in server named itself differently. Stopping.');
  if (!meta.pushed_authorization_request_endpoint) throw new Error('The sign-in server is missing a required endpoint.');
  if (meta.dpop_signing_alg_values_supported && !meta.dpop_signing_alg_values_supported.includes('ES256')) {
    throw new Error('The sign-in server doesn’t support the key type this extension uses.');
  }
  return meta;
}

export async function publicProfile(did: string): Promise<{ handle: string; displayName?: string; avatar?: string }> {
  return getJson(`${PUBLIC_API}/xrpc/app.bsky.actor.getProfile?actor=${encodeURIComponent(did)}`, 'Reading your profile');
}
