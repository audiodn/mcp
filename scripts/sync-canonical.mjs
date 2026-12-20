#!/usr/bin/env node
// Refresh the bundled canonical documentation snapshots from the PUBLIC AudioDN
// site. One-way: the MCP server reads the public website; runtime never depends
// on the monorepo. Run manually (`npm run sync`) or in a scheduled workflow.
//
// Updates:
//   assets/snapshots/openapi.json
//   assets/snapshots/llms-full.txt
//   assets/snapshots/sources.json   (urls, fetchedAt, sha256, openapiVersion)
import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SNAP = join(ROOT, 'assets', 'snapshots');

const SITE = process.env.AUDIODN_SITE || 'https://audiodelivery.net';
// Optional local monorepo public dir (e.g. ../audiodn-mono/www/public) so sync
// can pick up OpenAPI fixes before the marketing site is redeployed.
const LOCAL_PUBLIC = process.env.AUDIODN_LOCAL_PUBLIC || '';
const TARGETS = [
  { name: 'openapi.json', url: `${SITE}/openapi.json`, local: 'openapi.json' },
  { name: 'llms-full.txt', url: `${SITE}/llms-full.txt`, local: 'llms-full.txt' },
];

const sha256 = (s) => createHash('sha256').update(s).digest('hex');

async function fetchText(url) {
  const res = await fetch(url, { headers: { accept: '*/*' } });
  if (!res.ok) throw new Error(`GET ${url} -> ${res.status}`);
  return res.text();
}

async function main() {
  const { readFileSync, existsSync } = await import('node:fs');
  const today = new Date().toISOString().slice(0, 10);
  const sources = [];
  let openapiVersion = 'unknown';

  for (const t of TARGETS) {
    let body;
    let sourceUrl = t.url;
    if (LOCAL_PUBLIC) {
      const localPath = join(LOCAL_PUBLIC, t.local);
      if (!existsSync(localPath)) throw new Error(`Missing local file ${localPath}`);
      process.stdout.write(`Reading ${localPath} ... `);
      body = readFileSync(localPath, 'utf8');
      sourceUrl = `file://${localPath}`;
    } else {
      process.stdout.write(`Fetching ${t.url} ... `);
      body = await fetchText(t.url);
    }
    writeFileSync(join(SNAP, t.name), body);
    sources.push({ name: t.name, url: sourceUrl, fetchedAt: today, sha256: sha256(body) });
    console.log(`ok (${body.length} bytes)`);
    if (t.name === 'openapi.json') {
      openapiVersion = JSON.parse(body).info?.version || 'unknown';
    }
  }

  // Components reference (attributes, events, --adn-* variables), generated in
  // the components repo. Published with @audiodn/components 0.8.0+. Until a
  // release containing it is on the CDN, keep the bundled copy.
  {
    const name = 'components-reference.json';
    const localDir = process.env.AUDIODN_LOCAL_COMPONENTS || '';
    const url = 'https://unpkg.com/@audiodn/components@latest/reference.json';
    let body = null;
    let sourceUrl = url;
    if (localDir) {
      const localPath = join(localDir, 'reference.json');
      if (!existsSync(localPath)) throw new Error(`Missing local file ${localPath}`);
      process.stdout.write(`Reading ${localPath} ... `);
      body = readFileSync(localPath, 'utf8');
      sourceUrl = `file://${localPath}`;
    } else {
      process.stdout.write(`Fetching ${url} ... `);
      try {
        body = await fetchText(url);
        JSON.parse(body);
      } catch (err) {
        body = null;
        console.log(`kept bundled copy (${err.message})`);
      }
    }
    if (body !== null) {
      writeFileSync(join(SNAP, name), body);
      console.log(`ok (${body.length} bytes)`);
    }
    const current = readFileSync(join(SNAP, name), 'utf8');
    const prior = (() => {
      try {
        return JSON.parse(readFileSync(join(SNAP, 'sources.json'), 'utf8')).sources.find((x) => x.name === name);
      } catch {
        return undefined;
      }
    })();
    sources.push(
      body !== null || !prior
        ? { name, url: sourceUrl, fetchedAt: today, sha256: sha256(current) }
        : prior,
    );
  }

  const manifest = {
    openapiVersion,
    generatedBy: 'scripts/sync-canonical.mjs',
    sources,
  };
  writeFileSync(join(SNAP, 'sources.json'), `${JSON.stringify(manifest, null, 2)}\n`);
  console.log('Wrote sources.json. Sync complete.');
}

main().catch((err) => {
  console.error(`sync-canonical failed: ${err.message}`);
  process.exit(1);
});
