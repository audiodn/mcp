import { describe, expect, it, vi } from 'vitest';
import { encryptSecret } from '../worker/oauth/crypto.js';
import { KEY_RENEW_WINDOW_MS, slideGrant } from '../worker/oauth/renew.js';
import { createMemoryKv, getGrant, putGrant } from '../worker/oauth/store.js';

const SECRET = 'test-grant-encryption-key-0123456789abcdef';
const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.UTC(2026, 11, 20);

async function setup(keyExpiresAt?: number) {
  const kv = createMemoryKv();
  await putGrant(kv, {
    connectionId: 'conn',
    organizationId: 'org',
    encryptedApiKey: await encryptSecret('plaintext-key', SECRET),
    clientId: 'client',
    clientName: 'Test',
    keyExpiresAt,
    createdAt: NOW,
  });
  return { kv, env: { MCP_OAUTH: kv, MCP_GRANT_ENCRYPTION_KEY: SECRET, ADN_API_BASE_URL: 'https://api.test' } };
}
const reply = (status: number, body: unknown) =>
  vi.fn(async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch;

describe('slideGrant', () => {
  it('does not call the API while the key has more than a week left', async () => {
    const { env } = await setup(NOW + 20 * DAY);
    const fetchImpl = reply(200, {});
    expect(await slideGrant(env, 'conn', { now: NOW, fetchImpl })).toBe(true);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('renews a key that is close to expiry and records the new date', async () => {
    const { env, kv } = await setup(NOW + 2 * DAY);
    const expires = new Date(NOW + 30 * DAY).toISOString();
    const fetchImpl = reply(200, { ok: true, expires_at: expires });
    expect(await slideGrant(env, 'conn', { now: NOW, fetchImpl })).toBe(true);
    const [url, init] = (fetchImpl as any).mock.calls[0];
    expect(url).toBe('https://api.test/v1/api_key/renew');
    expect(init.headers.Authorization).toBe('Bearer plaintext-key');
    expect((await getGrant(kv, 'conn'))?.keyExpiresAt).toBe(Date.parse(expires));
  });

  it('ends the connection when the key was revoked (401)', async () => {
    const { env, kv } = await setup(NOW + DAY);
    expect(await slideGrant(env, 'conn', { now: NOW, fetchImpl: reply(401, { ok: false }) })).toBe(false);
    expect(await getGrant(kv, 'conn')).toBeNull();
  });

  it('keeps working and retries in a day when renewal is refused (400)', async () => {
    const { env, kv } = await setup(undefined);
    expect(await slideGrant(env, 'conn', { now: NOW, fetchImpl: reply(400, { ok: false }) })).toBe(true);
    expect((await getGrant(kv, 'conn'))?.keyExpiresAt).toBe(NOW + KEY_RENEW_WINDOW_MS - DAY);
  });

  it('reports a missing grant as ended', async () => {
    const { env } = await setup(NOW + 20 * DAY);
    expect(await slideGrant(env, 'other', { now: NOW, fetchImpl: reply(200, {}) })).toBe(false);
  });
});
