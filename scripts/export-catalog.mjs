#!/usr/bin/env node
// Export the MCP tool and prompt catalog as JSON for the website's
// /docs/mcp/tools page, so the docs list exactly what the server exposes.
// Reads the built server (run `npm run build` first).
//
//   node scripts/export-catalog.mjs [out.json]     default: stdout
import { writeFileSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const dist = (p) => join(ROOT, 'dist', p);

const { loadDocStore } = await import(dist('docs/load-node.js'));
const { createKnowledgeTools } = await import(dist('tools/knowledge-tools.js'));
const { createEmbedTools } = await import(dist('tools/embed.js'));
const { createApiTools } = await import(dist('tools/api-tools.js'));
const { AdnClient } = await import(dist('client.js'));
const { PROMPTS } = await import(dist('prompts.js'));
const { GUIDE_TOPICS } = await import(dist('docs/store.js'));

const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
const store = loadDocStore();

// Category for each live tool, in display order. Anything unmatched lands in
// "other" and makes this script exit 1, so every new tool gets a category.
const CATEGORIES = [
  ['workflows', /^adn_(setup_gated_playback|transcribe_track|get_transcript|reprocess_track)$/],
  ['find', /^adn_(find_resource|list_tracks|get_track|get_processing|wait_for_processing|get_cover_status)$/],
  ['uploads', /^adn_(create_track|create_upload_session|get_upload_session|create_track_in_upload_session|update_track|delete_track|create_track_cover)$/],
  ['library', /^adn_(list|get|create|update|delete)_(creator|creators|collection|collections)$|^adn_create_collection_cover$/],
  ['playback', /^adn_(create|get)_play_session$|^adn_get_play_(track|download)$/],
  ['presets', /output_preset|output_types?$|track_output|variant/],
  ['keys', /^adn_(create_client_key|list_api_keys|revoke_api_key)$/],
  ['reporting', /^adn_get_(plays|delivery|usage|upload_stats|ai_spend)$/],
  ['account', /organization|subscription|plans|transactions|checkout|billing_portal|ai_credit|ai_credits/],
  ['webhooks', /webhook/],
];

function categorize(name) {
  for (const [id, re] of CATEGORIES) if (re.test(name)) return id;
  return 'other';
}

function kind(t) {
  if (t.annotations?.destructiveHint) return 'destructive';
  if (t.annotations?.readOnlyHint) return 'read';
  return 'write';
}

/** First sentence (or two short ones) of a tool description. */
function summary(text) {
  const clean = String(text).replace(/\s+/g, ' ').trim();
  const parts = clean.match(/[^.!?]+[.!?]+(\s|$)/g) || [clean];
  let out = parts[0].trim();
  if (out.length < 60 && parts[1]) out = `${out} ${parts[1].trim()}`;
  return out;
}

function legacy(t) {
  return /legacy alias|deprecated alias/i.test(t.description.slice(0, 80));
}

const entry = (t, group) => ({
  name: t.name,
  group,
  category: group === 'live' ? categorize(t.name) : group,
  kind: kind(t),
  legacy: legacy(t),
  summary: summary(t.description),
});

const knowledge = createKnowledgeTools(store).map((t) => entry(t, 'knowledge'));
const embed = createEmbedTools().map((t) => entry(t, 'embed'));
const live = createApiTools(new AdnClient({ apiKey: 'catalog' })).map((t) => entry(t, 'live'));

const catalog = {
  server: pkg.name,
  version: pkg.version,
  hostedUrl: 'https://mcp.audiodelivery.net/mcp',
  categories: CATEGORIES.map(([id]) => id),
  guides: [...GUIDE_TOPICS],
  tools: [...knowledge, ...embed, ...live],
  prompts: PROMPTS.map((p) => ({
    name: p.name,
    title: p.title,
    description: p.description,
    args: p.args.map((a) => a.name),
  })),
};

const homeless = catalog.tools.filter((t) => t.category === 'other').map((t) => t.name);
if (homeless.length) {
  console.error(`export-catalog: no category for ${homeless.join(', ')} (add it to CATEGORIES)`);
  process.exit(1);
}

const json = `${JSON.stringify(catalog, null, 2)}\n`;
const out = process.argv[2];
if (out) {
  writeFileSync(out, json);
  console.error(`catalog: ${catalog.tools.length} tools, ${catalog.prompts.length} prompts → ${out}`);
} else {
  process.stdout.write(json);
}
