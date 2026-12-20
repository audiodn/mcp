import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const ROOT = join(fileURLToPath(import.meta.url), '..', '..');
const read = (p: string) => readFileSync(join(ROOT, p), 'utf8');

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(join(ROOT, dir))) {
    if (['node_modules', 'dist', '.git', '.wrangler'].includes(name)) continue;
    const rel = join(dir, name);
    const st = statSync(join(ROOT, rel));
    if (st.isDirectory()) walk(rel, out);
    else if (/\.(ts|mjs|js|json|md|txt|toml)$/.test(name) && name !== 'CHANGELOG.md') out.push(rel);
  }
  return out;
}

describe('release consistency', () => {
  it('package.json, server.json, and the Cursor plugin share one version', () => {
    const pkg = JSON.parse(read('package.json')).version;
    const server = JSON.parse(read('server.json'));
    const cursor = JSON.parse(read('.cursor-plugin/plugin.json')).version;
    expect(server.version).toBe(pkg);
    for (const p of server.packages ?? []) expect(p.version).toBe(pkg);
    expect(cursor).toBe(pkg);
  });

  it('never points at the retired audiodeliverynetwork.com domain', () => {
    const offenders = ['src', 'worker', 'assets', 'scripts', 'manual']
      .flatMap((d) => walk(d))
      .concat(['README.md', 'server.json', 'wrangler.toml', 'mcp.json', '.cursor-plugin/plugin.json'])
      .filter((f) => read(f).includes('audiodeliverynetwork'));
    expect(offenders.map((f) => relative('.', f))).toEqual([]);
  });
});
