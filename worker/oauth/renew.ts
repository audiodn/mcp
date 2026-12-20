/**
 * Keep an OAuth connection's API Access key alive while the connection is in
 * use. Keys minted at sign-in expire after 30 days; on each token refresh the
 * grant's KV lifetime slides forward and, when the key is within a week of
 * expiry, the key is renewed through POST /v1/api_key/renew. A connection that
 * stops refreshing lets both lapse, so no valid key is left behind.
 */

import { decryptSecret } from './crypto.js';
import { deleteGrant, getGrant, putGrant, type OAuthKv } from './store.js';

export const KEY_RENEW_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;
const DEFAULT_API_BASE = 'https://api.audiodelivery.net';

export interface RenewEnv {
  MCP_OAUTH?: OAuthKv;
  MCP_GRANT_ENCRYPTION_KEY?: string;
  ADN_API_BASE_URL?: string;
}

/**
 * Slide the grant for connectionId. Returns false when the connection is gone
 * (grant missing or key revoked/expired), so the caller should refuse the
 * refresh and let the client sign in again.
 */
export async function slideGrant(
  env: RenewEnv,
  connectionId: string,
  { now = Date.now(), fetchImpl = fetch }: { now?: number; fetchImpl?: typeof fetch } = {},
): Promise<boolean> {
  const kv = env.MCP_OAUTH!;
  const grant = await getGrant(kv, connectionId);
  if (!grant) return false;

  if (!grant.keyExpiresAt || grant.keyExpiresAt - now < KEY_RENEW_WINDOW_MS) {
    const apiKey = await decryptSecret(grant.encryptedApiKey, env.MCP_GRANT_ENCRYPTION_KEY!);
    if (!apiKey) {
      await deleteGrant(kv, connectionId);
      return false;
    }
    try {
      const base = (env.ADN_API_BASE_URL || DEFAULT_API_BASE).replace(/\/+$/, '');
      const res = await fetchImpl(`${base}/v1/api_key/renew`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${apiKey}`, 'content-type': 'application/json' },
        body: '{}',
      });
      if (res.status === 401) {
        // Revoked in the dashboard, or already expired: the connection is over.
        await deleteGrant(kv, connectionId);
        return false;
      }
      const body = (await res.json().catch(() => null)) as { expires_at?: string } | null;
      const renewed = body?.expires_at ? Date.parse(body.expires_at) : NaN;
      if (res.ok && Number.isFinite(renewed)) {
        grant.keyExpiresAt = renewed;
      } else {
        // 400 for keys that cannot be renewed (e.g. minted before expiry
        // existed), or a transient error: keep working, try again in a day.
        console.warn('mcp key renew failed', res.status);
        grant.keyExpiresAt = now + KEY_RENEW_WINDOW_MS - 24 * 60 * 60 * 1000;
      }
    } catch (err) {
      console.warn('mcp key renew error', err instanceof Error ? err.message : err);
    }
  }

  await putGrant(kv, grant);
  return true;
}
