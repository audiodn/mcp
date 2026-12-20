import { afterEach, describe, expect, it, vi } from 'vitest';
import { formatApiKeyForTests } from '../src/api-key.js';
import { AdnClient } from '../src/client.js';
import { createApiTools } from '../src/tools/api-tools.js';
import { gatedServerSnippet } from '../src/tools/workflows.js';

const ORG = '33333333-3333-4333-8333-333333333333';
const TRACK = '44444444-4444-4444-8444-444444444444';
const COLLECTION = '55555555-5555-4555-8555-555555555555';
const PLAYER_KEY = formatApiKeyForTests(ORG, 'k'.repeat(40));

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

function tools() {
  const client = new AdnClient({ apiKey: 'adn_test' });
  return new Map(createApiTools(client).map((t) => [t.name, t]));
}

/** Route mocked fetch calls by "METHOD path" prefix. */
function route(handlers: Record<string, (body: any) => unknown>) {
  const calls: Array<{ key: string; body: any }> = [];
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    const u = new URL(url);
    const key = `${init?.method ?? 'GET'} ${u.pathname}`;
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    calls.push({ key, body });
    const match = Object.keys(handlers).find((k) => key.startsWith(k));
    if (!match) return json({ ok: false, message: `unmocked ${key}` }, 404);
    return json(handlers[match](body));
  });
  vi.stubGlobal('fetch', fetchMock);
  return calls;
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('adn_transcribe_track / adn_get_transcript', () => {
  it('queues a transcribe output with language and diarize', async () => {
    const calls = route({ 'POST /v1/track/': () => ({ ok: true, output_preset_id: 'p1', job_id: 'j1' }) });
    await tools().get('adn_transcribe_track')!.handler({ track_id: TRACK, language: 'es', diarize: true });
    expect(calls[0].key).toBe(`POST /v1/track/${TRACK}/output`);
    expect(calls[0].body).toMatchObject({ output_type_id: 'transcribe', language: 'es', diarize: true });
  });

  it('returns transcript text when ready', async () => {
    route({
      [`GET /v1/track/${TRACK}/processing`]: () => ({ ok: true, outputs: [{ index: 'transcript', output_type_id: 'transcribe', state: 'ready' }] }),
      [`GET /v1/track/${TRACK}`]: () => ({ ok: true, track: { transcription: 'Hola mundo', transcription_language: 'es' } }),
    });
    const r: any = await tools().get('adn_get_transcript')!.handler({ track_id: TRACK });
    expect(r.status).toBe('success');
    expect(r.transcription).toBe('Hola mundo');
    expect(r.captions_outputs[0]).toMatchObject({ index: 'transcript', file: 'transcript.vtt' });
  });

  it('reports pending and missing transcripts', async () => {
    route({
      [`GET /v1/track/${TRACK}/processing`]: () => ({ ok: true, outputs: [{ index: 'transcript', output_type_id: 'transcribe', state: 'pending' }] }),
      [`GET /v1/track/${TRACK}`]: () => ({ ok: true, track: { transcription: null } }),
    });
    expect(((await tools().get('adn_get_transcript')!.handler({ track_id: TRACK })) as any).status).toBe('pending');
    vi.unstubAllGlobals();
    route({
      [`GET /v1/track/${TRACK}/processing`]: () => ({ ok: true, outputs: [] }),
      [`GET /v1/track/${TRACK}`]: () => ({ ok: true, track: {} }),
    });
    expect(((await tools().get('adn_get_transcript')!.handler({ track_id: TRACK })) as any).code).toBe('NO_TRANSCRIPT');
  });
});

describe('adn_setup_gated_playback', () => {
  it('asks for a preview preset first, with the exact call to make', async () => {
    route({ 'GET /v1/output_preset': () => ({ ok: true, output_presets: [{ index: 'hq', output_type_id: 'transcode' }] }) });
    const r: any = await tools().get('adn_setup_gated_playback')!.handler({
      collection_id: COLLECTION,
      preview_index: 'preview',
      server_language: 'node',
      mint_public_key: true,
    });
    expect(r.status).toBe('needs_input');
    expect(r.code).toBe('PREVIEW_PRESET_MISSING');
    expect(r.next_call).toMatchObject({
      tool: 'adn_create_output_preset',
      args: { output_type_id: 'preview', index: 'preview', apply_to_existing: true, collection_id: COLLECTION },
    });
  });

  it('mints a preview-only key and returns both pages plus server code', async () => {
    const calls = route({
      'GET /v1/output_preset': () => ({
        ok: true,
        output_presets: [
          { index: 'hq', output_type_id: 'transcode' },
          { index: 'preview', output_type_id: 'preview' },
        ],
      }),
      [`GET /v1/track/${TRACK}`]: () => ({ ok: true, track: { id: TRACK, collection_id: COLLECTION } }),
      'POST /v1/api_key': () => ({ ok: true, api_key: PLAYER_KEY }),
    });
    const r: any = await tools().get('adn_setup_gated_playback')!.handler({
      track_id: TRACK,
      preview_index: 'preview',
      server_language: 'python',
      mint_public_key: true,
      locale: 'es',
    });
    expect(r.status).toBe('success');
    const keyCall = calls.find((c) => c.key === 'POST /v1/api_key')!;
    expect(keyCall.body).toMatchObject({
      api_key_type_id: 'player',
      collection_id: COLLECTION,
      track_id: TRACK,
      output_indexes: ['preview'],
    });
    expect(r.full_indexes).toEqual(['hq']);
    expect(r.public_page.html).toContain('outputs="preview"');
    expect(r.public_page.html).toContain('locale="es"');
    expect(r.paid_page.html).toContain('play-session-id="{{PLAY_SESSION_ID}}"');
    expect(r.server.code).toContain('"output_indexes": ["hq"]');
    expect(r.server.code).toContain(`/v1/play_session/track`);
  });

  it('rejects unknown full outputs and needs exactly one target', async () => {
    route({ 'GET /v1/output_preset': () => ({ ok: true, output_presets: [{ index: 'preview', output_type_id: 'preview' }] }) });
    const r: any = await tools().get('adn_setup_gated_playback')!.handler({
      track_id: TRACK,
      preview_index: 'preview',
      full_indexes: ['lossless'],
      server_language: 'node',
      mint_public_key: false,
    });
    expect(r.code).toBe('FULL_PRESET_MISSING');
    await expect(
      tools().get('adn_setup_gated_playback')!.handler({ preview_index: 'preview', server_language: 'node', mint_public_key: false }),
    ).rejects.toThrow(/exactly one/);
  });
});

describe('client key and play session output indexes', () => {
  it('sends output_indexes and is_downloadable for player keys', async () => {
    const calls = route({ 'POST /v1/api_key': () => ({ ok: true, api_key: PLAYER_KEY }) });
    await tools().get('adn_create_client_key')!.handler({
      title: 'Buyers',
      api_key_type_id: 'player',
      variants: ['hq'],
      is_downloadable: true,
    });
    expect(calls[0].body).toMatchObject({ output_indexes: ['hq'], is_downloadable: true });
    expect(calls[0].body.variants).toBeUndefined();
  });

  it('refuses is_downloadable on non-player keys', () => {
    expect(() =>
      tools().get('adn_create_client_key')!.handler({ title: 'Up', api_key_type_id: 'uploader', is_downloadable: true }),
    ).toThrow(/player keys only/);
  });

  it('requires output indexes on play sessions and sends the canonical field', async () => {
    const t = tools().get('adn_create_play_session')!;
    expect(() => t.handler({ scope: 'track', track_id: TRACK })).toThrow(/output_indexes is required/);
    const calls = route({ 'POST /v1/play_session/track': () => ({ ok: true, play_session_id: 'ps' }) });
    await t.handler({ scope: 'track', track_id: TRACK, output_indexes: ['hq'] });
    expect(calls[0].body).toMatchObject({ track_id: TRACK, output_indexes: ['hq'] });
  });
});

describe('gatedServerSnippet', () => {
  it('never embeds a key and always checks entitlement first', () => {
    for (const language of ['node', 'python', 'php'] as const) {
      const code = gatedServerSnippet({ language, scope: 'collection', resourceId: COLLECTION, fullIndexes: ['hq', 'lq'] });
      expect(code).toMatch(/ADN_API_KEY/);
      expect(code).toMatch(/purchased/i);
      expect(code).toContain('collection_id');
      expect(code).not.toMatch(/adn_[A-Za-z0-9]{20,}/);
    }
  });
});
