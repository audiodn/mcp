/**
 * Agent experience: the instructions, guides, and prompts an agent reads must
 * agree with the tools that exist, and common requests in en/fr/es/de must map
 * to a concrete path.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { AdnClient } from '../src/client.js';
import { GUIDE_TOPICS } from '../src/docs/store.js';
import { loadDocStore } from '../src/docs/load-node.js';
import { SERVER_INSTRUCTIONS } from '../src/instructions.js';
import { PROMPTS, getPrompt } from '../src/prompts.js';
import { buildServer } from '../src/server.js';
import { selectTools } from '../src/tools/select.js';
import { createRequestServer } from '../worker/handler.js';

const ROOT = join(__dirname, '..');
const store = loadDocStore();
const toolNames = new Set(
  selectTools(store, { client: new AdnClient({ apiKey: 'adn_test' }) }).map((t) => t.name),
);
const guideFiles = readdirSync(join(ROOT, 'assets/guides')).filter((f) => f.endsWith('.md'));

function referencedTools(text: string): string[] {
  return [...new Set(text.match(/\badn_[a-z_]+[a-z]\b/g) ?? [])];
}

describe('docs ↔ tools parity', () => {
  it('instructions only name tools that exist', () => {
    const missing = referencedTools(SERVER_INSTRUCTIONS).filter((n) => !toolNames.has(n));
    expect(missing).toEqual([]);
  });

  it.each(guideFiles)('guide %s only names tools that exist', (file) => {
    const text = readFileSync(join(ROOT, 'assets/guides', file), 'utf8');
    const missing = referencedTools(text).filter((n) => !toolNames.has(n));
    expect(missing).toEqual([]);
  });

  it('prompts only name tools that exist', () => {
    for (const p of PROMPTS) {
      const text = p.render({ resource: 'x', collection: 'x', mode: 'both', goal: 'x', period: 'x', language: 'fr' });
      const missing = referencedTools(text).filter((n) => !toolNames.has(n));
      expect(missing, p.name).toEqual([]);
    }
  });

  it('every guide file is a topic, bundled into the worker, and listed in adn_get_guide', () => {
    const topics = new Set<string>(GUIDE_TOPICS);
    const workerAssets = readFileSync(join(ROOT, 'worker/assets.ts'), 'utf8');
    const getGuide = selectTools(store, {}).find((t) => t.name === 'adn_get_guide')!;
    for (const file of guideFiles) {
      const topic = file.replace(/\.md$/, '');
      expect(topics.has(topic), `${topic} missing from GUIDE_TOPICS`).toBe(true);
      expect(workerAssets, `${topic} missing from worker/assets.ts`).toContain(`guides/${file}`);
      expect(getGuide.description, `${topic} missing from adn_get_guide description`).toContain(topic);
      expect(store.getGuide(topic)).toBeTruthy();
    }
  });

  it('the web-components guide lists every --adn-* variable the player reads', () => {
    const guide = store.getGuide('web-components')!;
    for (const name of ['--adn-color-accent', '--adn-color-accent-rgb', '--adn-bg', '--adn-font-family', '--adn-radius']) {
      expect(guide).toContain(name);
    }
    for (const part of ['coverart', 'playbutton', 'progress', 'tracklist', 'volumecontrol', 'waveform', 'settingsmenu']) {
      expect(guide).toContain(`**${part}-**`);
    }
  });
});

describe('common requests in en / fr / es / de', () => {
  // Each row: what a user might type, the concept word the instructions must
  // map, and the tool the agent should reach.
  const scenarios: Array<[string, RegExp, string]> = [
    ['Put the preview on this page and the full version after purchase', /Preview here, full version/, 'adn_setup_gated_playback'],
    ['Mets un aperçu sur cette page et la version complète après achat', /aperçu/, 'adn_setup_gated_playback'],
    ['Pon una vista previa aquí y la versión completa después de la compra', /vista previa/, 'adn_setup_gated_playback'],
    ['Zeig eine Vorschau und nach dem Kauf die Vollversion', /Vorschau/, 'adn_setup_gated_playback'],
    ['Transcris cet épisode avec sous-titres', /sous-titres/, 'adn_transcribe_track'],
    ['Transcribe este episodio', /transcripción/, 'adn_transcribe_track'],
    ['Erstelle Untertitel für diese Folge', /Untertitel/, 'adn_transcribe_track'],
    ['Ajoute un lecteur sur mon site', /lecteur/, 'adn_build_player_embed'],
    ['Agrega un reproductor a mi página', /reproductor/, 'adn_build_player_embed'],
    ['Lass Besucher Audio hochladen', /hochladen/, 'adn_build_uploader_embed'],
    ['Add an mp3 version for downloads', /Add a format/, 'adn_create_output_preset'],
    ['How many plays did we get last month?', /How many plays/, 'adn_get_plays'],
  ];

  it.each(scenarios)('%s', (_ask, concept, tool) => {
    expect(SERVER_INSTRUCTIONS).toMatch(concept);
    expect(SERVER_INSTRUCTIONS).toContain(tool);
    expect(toolNames.has(tool)).toBe(true);
  });

  it('embed builders accept every supported UI locale', async () => {
    const all = selectTools(store, {});
    for (const name of ['adn_build_player_embed', 'adn_build_uploader_embed', 'adn_build_recorder_embed']) {
      const tool = all.find((t) => t.name === name)!;
      for (const locale of ['en', 'fr', 'es', 'de']) {
        const args =
          name === 'adn_build_player_embed'
            ? { scope: 'track', id: '44444444-4444-4444-8444-444444444444', play_session_id: '66666666-6666-4666-8666-666666666666', locale }
            : { upload_session_id: '77777777-7777-4777-8777-777777777777', locale };
        const parsed = tool.inputSchema.safeParse(args);
        expect(parsed.success, `${name} ${locale}`).toBe(true);
        const out: any = await tool.handler(parsed.data);
        expect(JSON.stringify(out)).toContain(`locale=\\"${locale}\\"`);
      }
    }
  });

  it('prompts carry the requested language', () => {
    const text = getPrompt('preview-then-full', { resource: 'Album', language: 'es' })!.messages[0].content.text;
    expect(text).toContain('"Album"');
    expect(text).toContain('locale "es"');
  });
});

describe('prompts are served by both transports', () => {
  async function promptNames(server: { connect: (t: any) => Promise<void> }) {
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    await server.connect(serverTransport);
    const client = new Client({ name: 'test', version: '1.0.0' });
    await client.connect(clientTransport);
    const { prompts } = await client.listPrompts();
    const got = await client.getPrompt({ name: 'add-player', arguments: { resource: 'Demo', accent_color: '#e94560' } });
    await client.close();
    return { names: prompts.map((p) => p.name).sort(), text: (got.messages[0].content as any).text as string };
  }

  const expected = PROMPTS.map((p) => p.name).sort();

  it('stdio server', async () => {
    const r = await promptNames(buildServer({ store, version: '9.9.9' }));
    expect(r.names).toEqual(expected);
    expect(r.text).toContain('accent_color #e94560');
  });

  it('hosted worker', async () => {
    const r = await promptNames(createRequestServer(store, {}));
    expect(r.names).toEqual(expected);
    expect(r.text).toContain('"Demo"');
  });
});

describe('README', () => {
  it('documents every tool', () => {
    const readme = readFileSync(join(ROOT, 'README.md'), 'utf8');
    const missing = [...toolNames].filter((n) => !readme.includes(n));
    expect(missing).toEqual([]);
  });

  it('lists every prompt', () => {
    const readme = readFileSync(join(ROOT, 'README.md'), 'utf8');
    for (const p of PROMPTS) expect(readme).toContain(`\`${p.name}\``);
  });
});

describe('web-components guide ↔ components reference', () => {
  const ref = JSON.parse(readFileSync(join(ROOT, 'assets/snapshots/components-reference.json'), 'utf8'));
  const guide = store.getGuide('web-components')!;
  const groupTokens = (label: string): string[] => {
    const line = guide.split('\n').find((l) => l.startsWith(`- **${label}**`)) ?? '';
    return line.replace(/^- \*\*[^*]+\*\*:?/, '').replace(/\([^)]*\)/g, '').split(/[,;:]/).map((t) => t.trim().replace(/^inline ring /, '')).filter(Boolean);
  };

  it('covers every --adn-* variable the components read', () => {
    const missing: string[] = [];
    for (const [group, names] of Object.entries(ref.cssVariables as Record<string, string[]>)) {
      for (const name of names) {
        if (guide.includes(name)) continue;
        const rest = name.replace(/^--adn-/, '');
        const tokens = group === 'global' ? groupTokens('layout') : groupTokens(`${group}-`).concat(groupTokens(`${group}-** (collections)`));
        const suffix = group === 'global' ? rest : rest.slice(group.length + 1);
        if (!tokens.includes(suffix)) missing.push(name);
      }
    }
    expect(missing).toEqual([]);
  });

  it('lists every player and uploader event and every player attribute', () => {
    for (const tag of ['audiodn-player', 'audiodn-uploader', 'audiodn-recorder']) {
      const c = ref.components.find((x: any) => x.tag === tag);
      for (const e of c.events) expect(guide, `${tag} ${e}`).toContain(e);
    }
    const player = ref.components.find((x: any) => x.tag === 'audiodn-player');
    for (const a of player.attributes) expect(guide, `player attribute ${a.name}`).toContain(`\`${a.name}\``);
  });
});
