import { describe, expect, it } from 'vitest';
import { formatApiKeyForTests } from '../src/api-key.js';
import { createEmbedTools, hexToRgbTriplet } from '../src/tools/embed.js';

const tools = createEmbedTools();
const tool = (name: string) => tools.find((t) => t.name === name)!;
const player = tool('adn_build_player_embed');
const uploader = tool('adn_build_uploader_embed');
const recorder = tool('adn_build_recorder_embed');

const ORG = '22222222-2222-4222-8222-222222222222';
const PLAYER_KEY = formatApiKeyForTests(ORG, 'p'.repeat(40));
const UPLOADER_KEY = formatApiKeyForTests(ORG, 'u'.repeat(40));
const COLLECTION_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const TRACK_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const PLAY_SESSION_ID = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const UPLOAD_SESSION_ID = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';

type Result = Record<string, any>;
const callPlayer = (args: Record<string, unknown>) => player.handler(player.inputSchema.parse(args)) as Result;
const callUploader = (args: Record<string, unknown>) => uploader.handler(uploader.inputSchema.parse(args)) as Result;
const callRecorder = (args: Record<string, unknown>) => recorder.handler(recorder.inputSchema.parse(args)) as Result;

describe('embed tools registration', () => {
  it('registers player, uploader, and recorder builders as local read-only', () => {
    for (const t of [player, uploader, recorder]) {
      expect(t).toBeTruthy();
      expect(t.annotations?.readOnlyHint).toBe(true);
      expect(t.annotations?.openWorldHint).toBe(false);
    }
  });
});

describe('adn_build_player_embed', () => {
  it('emits the canonical outputs attribute, never variants', () => {
    const r = callPlayer({ scope: 'collection', id: COLLECTION_ID, api_key: PLAYER_KEY, outputs: ['hq', 'lq'] });
    expect(r.status).toBe('success');
    expect(r.script).toContain('https://unpkg.com/@audiodn/components@latest/dist/player.js');
    expect(r.html).toContain(`api-key="${PLAYER_KEY}"`);
    expect(r.html).toContain('scope="collection"');
    expect(r.html).toContain(`id="${COLLECTION_ID}"`);
    expect(r.html).toContain('outputs="hq,lq"');
    expect(r.html).not.toContain('variants=');
    expect(r.html).not.toContain('size=');
  });

  it('accepts the deprecated variants input and still emits outputs', () => {
    const r = callPlayer({ scope: 'track', id: TRACK_ID, api_key: PLAYER_KEY, variants: 'preview' });
    expect(r.html).toContain('outputs="preview"');
    expect(r.html).not.toContain('variants=');
  });

  it('requires outputs with an api_key', () => {
    expect(() => callPlayer({ scope: 'track', id: TRACK_ID, api_key: PLAYER_KEY })).toThrow(/outputs/);
  });

  it('emits play-session-id instead of api-key in session mode', () => {
    const r = callPlayer({ scope: 'track', id: TRACK_ID, play_session_id: PLAY_SESSION_ID });
    expect(r.html).toContain(`play-session-id="${PLAY_SESSION_ID}"`);
    expect(r.html).not.toContain('api-key=');
    expect(r.notes.join(' ')).toMatch(/fresh session/);
  });

  it('rejects both credentials or neither, and malformed keys', () => {
    expect(() => callPlayer({ scope: 'track', id: TRACK_ID, api_key: PLAYER_KEY, play_session_id: PLAY_SESSION_ID, outputs: 'hq' })).toThrow(/exactly one/);
    expect(() => callPlayer({ scope: 'track', id: TRACK_ID })).toThrow(/exactly one/);
    expect(() => callPlayer({ scope: 'track', id: TRACK_ID, api_key: 'not-a-key', outputs: 'hq' })).toThrow(/invalid api_key/);
  });

  it('handles size and the inline layout', () => {
    expect(callPlayer({ scope: 'track', id: TRACK_ID, api_key: PLAYER_KEY, outputs: 'hq', size: 'x-small' }).html).toContain('size="x-small"');
    const inline = callPlayer({ scope: 'track', id: TRACK_ID, api_key: PLAYER_KEY, outputs: 'hq', layout: 'inline', height: 40 });
    expect(inline.html).toContain('variant="inline"');
    expect(inline.html).toContain('height="40"');
    expect(() => callPlayer({ scope: 'track', id: TRACK_ID, api_key: PLAYER_KEY, outputs: 'hq', height: 40 })).toThrow(/inline/);
  });

  it('applies theme, locale, accent color, and css vars', () => {
    const r = callPlayer({
      scope: 'track',
      id: TRACK_ID,
      api_key: PLAYER_KEY,
      outputs: 'hq',
      theme: 'dark',
      locale: 'fr',
      accent_color: '#e94560',
      css_vars: { '--adn-radius': '12px' },
      autoplay: true,
      volume: 0.5,
      downloadable: true,
    });
    expect(r.html).toContain('theme="dark"');
    expect(r.html).toContain('locale="fr"');
    expect(r.html).toContain('style="--adn-color-accent: #e94560; --adn-color-accent-rgb: 233, 69, 96; --adn-radius: 12px"');
    expect(r.html).toMatch(/\n  autoplay\n/);
    expect(r.html).toContain('volume="0.5"');
    expect(r.html).toMatch(/\n  downloadable\n/);
  });

  it('rejects non-adn css vars, unsafe values, and unsupported locales', () => {
    expect(() => callPlayer({ scope: 'track', id: TRACK_ID, api_key: PLAYER_KEY, outputs: 'hq', css_vars: { color: 'red' } })).toThrow();
    expect(() => callPlayer({ scope: 'track', id: TRACK_ID, api_key: PLAYER_KEY, outputs: 'hq', css_vars: { '--adn-bg': 'red; } body {' } })).toThrow(/cannot contain/);
    expect(() => callPlayer({ scope: 'track', id: TRACK_ID, api_key: PLAYER_KEY, outputs: 'hq', locale: 'it' })).toThrow();
  });

  it('supports jsdelivr and a pinned version', () => {
    const r = callPlayer({ scope: 'track', id: TRACK_ID, api_key: PLAYER_KEY, outputs: 'hq', cdn: 'jsdelivr', pin: '0.7.0' });
    expect(r.script).toContain('https://cdn.jsdelivr.net/npm/@audiodn/components@0.7.0/dist/player.js');
  });

  it('always warns against server API Access keys', () => {
    const r = callPlayer({ scope: 'track', id: TRACK_ID, api_key: PLAYER_KEY, outputs: 'hq' });
    expect(r.notes.join(' ')).toMatch(/never a server API Access key/);
  });
});

describe('adn_build_uploader_embed', () => {
  it('composes an uploader with key, collection, and styling', () => {
    const r = callUploader({
      api_key: UPLOADER_KEY,
      collection_id: COLLECTION_ID,
      accent_color: '#00d4ff',
      locale: 'de',
      limit: 5,
      element_id: 'upload',
    });
    expect(r.script).toContain('/dist/uploader.js');
    expect(r.html).toContain('<audiodn-uploader');
    expect(r.html).toContain(`api-key="${UPLOADER_KEY}"`);
    expect(r.html).toContain(`collection-id="${COLLECTION_ID}"`);
    expect(r.html).toContain('accent-color="#00d4ff"');
    expect(r.html).toContain('locale="de"');
    expect(r.html).toContain('limit="5"');
    expect(r.html).toContain('id="upload"');
    expect(r.notes.join(' ')).toMatch(/file-uploaded/);
  });

  it('accepts an upload session and rejects two credentials', () => {
    expect(callUploader({ upload_session_id: UPLOAD_SESSION_ID }).html).toContain(`upload-session-id="${UPLOAD_SESSION_ID}"`);
    expect(() => callUploader({ api_key: UPLOADER_KEY, upload_session_id: UPLOAD_SESSION_ID })).toThrow(/exactly one/);
  });
});

describe('adn_build_recorder_embed', () => {
  it('composes an inline recorder with recording options', () => {
    const r = callRecorder({
      api_key: UPLOADER_KEY,
      layout: 'inline',
      height: 48,
      max_duration: 120,
      countdown: 3,
      codec: 'opus',
      auto_hide: true,
      theme: 'light',
    });
    expect(r.script).toContain('/dist/recorder.js');
    expect(r.html).toContain('<audiodn-recorder');
    expect(r.html).toContain('variant="inline"');
    expect(r.html).toContain('height="48"');
    expect(r.html).toContain('max-duration="120"');
    expect(r.html).toContain('countdown="3"');
    expect(r.html).toContain('codec="opus"');
    expect(r.html).toMatch(/\n  auto-hide\n/);
    expect(r.html).toContain('theme="light"');
  });

  it('omits the default panel layout and rejects height outside inline', () => {
    expect(callRecorder({ api_key: UPLOADER_KEY, layout: 'panel' }).html).not.toContain('variant=');
    expect(() => callRecorder({ api_key: UPLOADER_KEY, height: 48 })).toThrow(/inline/);
  });
});

describe('hexToRgbTriplet', () => {
  it('expands short and long hex', () => {
    expect(hexToRgbTriplet('#fff')).toBe('255, 255, 255');
    expect(hexToRgbTriplet('#e94560')).toBe('233, 69, 96');
  });
});
