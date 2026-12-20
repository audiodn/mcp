import { fold, queryTerms } from './multilingual.js';

export const GUIDE_TOPICS = [
  'authentication',
  'upload',
  'processing',
  'playback',
  'webhooks',
  'variant-types',
  'output-types',
  'security',
  'compatibility',
  'workflows',
  'web-components',
  'native-playback',
  'gated-playback',
  'transcription',
] as const;

export type GuideTopic = (typeof GUIDE_TOPICS)[number];

/** Legacy topic names served from their canonical guide (one copy, no drift). */
export const GUIDE_ALIASES: Record<string, string> = {
  'variant-types': 'output-types',
};

export interface OperationSummary {
  operationId: string;
  method: string;
  path: string;
  summary?: string;
  tags?: string[];
}

export interface VariantTypeInfo {
  type: string;
  title: string;
  description: string;
  apiCreatable: boolean;
}

export interface SearchHit {
  title: string;
  source: string;
  score: number;
  snippet: string;
}

interface CorpusDoc {
  title: string;
  source: string;
  text: string;
  /** Lowercased, accent-folded text used for matching. */
  folded?: string;
}

/**
 * Everything DocStore needs, decoupled from how it was loaded. The Node entry
 * reads it from disk (see load-node.ts); the Cloudflare Worker passes statically
 * imported modules (see worker/assets.ts). This keeps DocStore free of any
 * `node:*` imports so it bundles cleanly for Workers.
 */
export interface DocStoreData {
  openapi: any;
  llmsFull: string;
  sources: any;
  guides: Record<string, string>;
  serverVersion: string;
}

const VARIANT_TYPES: VariantTypeInfo[] = [
  {
    type: 'transcode',
    title: 'Transcoded Version',
    description:
      'Codec/bitrate/channel/metadata settings. Delivery index values like hq and lq are transcode output presets.',
    apiCreatable: true,
  },
  {
    type: 'preview',
    title: 'Preview Clip',
    description: 'A clipped preview with its own transcode options.',
    apiCreatable: true,
  },
  {
    type: 'levels',
    title: 'Audio Analysis',
    description:
      'Waveform sample metrics. A default 320-sample waveform is generated for free.',
    apiCreatable: false,
  },
  {
    type: 'waveform_video',
    title: 'Waveform Video',
    description: 'An animated MP4 with optional embedded audio.',
    apiCreatable: false,
  },
  {
    type: 'waveform_image',
    title: 'Waveform Image',
    description: 'A static PNG waveform.',
    apiCreatable: false,
  },
  {
    type: 'original',
    title: 'Original Upload',
    description: 'The preserved source file.',
    apiCreatable: false,
  },
  {
    type: 'cover',
    title: 'Cover Image',
    description:
      'Embedded cover extraction plus color palette / player_color theming.',
    apiCreatable: false,
  },
];

export class DocStore {
  private openapi: any;
  private llmsFull: string;
  private sources: any;
  private serverVersion: string;
  private guides = new Map<string, string>();
  private corpus: CorpusDoc[] = [];

  private constructor(data: DocStoreData) {
    this.openapi = data.openapi;
    this.llmsFull = data.llmsFull;
    this.sources = data.sources;
    this.serverVersion = data.serverVersion;
    for (const [topic, text] of Object.entries(data.guides)) {
      this.guides.set(topic, text);
    }
    this.buildCorpus();
  }

  static fromData(data: DocStoreData): DocStore {
    return new DocStore(data);
  }

  /**
   * Optionally refresh openapi + llms-full from the public site when
   * ADN_MCP_LIVE_DOCS=1. Always falls back to the bundled snapshot on any
   * failure so the server stays reliable offline.
   */
  async maybeRefreshLive(): Promise<boolean> {
    if (process.env.ADN_MCP_LIVE_DOCS !== '1') return false;
    const site =
      process.env.AUDIODN_SITE || 'https://audiodelivery.net';
    try {
      const [openapiRes, llmsRes] = await Promise.all([
        fetchWithTimeout(`${site}/openapi.json`),
        fetchWithTimeout(`${site}/llms-full.txt`),
      ]);
      const openapiText = await openapiRes.text();
      const llmsText = await llmsRes.text();
      this.openapi = JSON.parse(openapiText);
      this.llmsFull = llmsText;
      this.sources = {
        ...this.sources,
        live: true,
        openapiVersion: this.openapi?.info?.version ?? this.sources?.openapiVersion,
      };
      this.buildCorpus();
      return true;
    } catch {
      return false;
    }
  }

  about() {
    return {
      serverVersion: this.serverVersion,
      openapiVersion: this.openapi?.info?.version ?? 'unknown',
      docsSource: this.sources?.live ? 'live' : 'bundled snapshot',
      snapshot: this.sources,
      apiBase: this.openapi?.servers?.[0]?.url ?? 'https://api.audiodelivery.net',
      guideTopics: GUIDE_TOPICS,
    };
  }

  listOperations(): OperationSummary[] {
    const out: OperationSummary[] = [];
    const paths = this.openapi?.paths ?? {};
    for (const [path, item] of Object.entries<any>(paths)) {
      for (const method of ['get', 'post', 'put', 'delete', 'patch']) {
        const op = item?.[method];
        if (!op) continue;
        out.push({
          operationId: op.operationId ?? `${method} ${path}`,
          method: method.toUpperCase(),
          path,
          summary: op.summary,
          tags: op.tags,
        });
      }
    }
    return out.sort((a, b) => a.operationId.localeCompare(b.operationId));
  }

  getOperation(operationId: string): Record<string, any> | null {
    const paths = this.openapi?.paths ?? {};
    for (const [path, item] of Object.entries<any>(paths)) {
      for (const method of ['get', 'post', 'put', 'delete', 'patch']) {
        const op = item?.[method];
        if (op?.operationId === operationId) {
          return { method: method.toUpperCase(), path, ...op };
        }
      }
    }
    return null;
  }

  getGuide(topic: string): string | null {
    const canonical = GUIDE_ALIASES[topic] ?? topic;
    return this.guides.get(canonical) ?? null;
  }

  listVariantTypes(): VariantTypeInfo[] {
    return VARIANT_TYPES;
  }

  searchDocs(query: string, limit = 5): SearchHit[] {
    const terms = tokenize(query);
    if (terms.length === 0) return [];
    const hits: SearchHit[] = [];
    // Rare terms count more (idf), and repeats are capped so long pages that
    // mention a common word everywhere don't drown out the specific answer.
    const n = this.corpus.length;
    const weight = new Map<string, number>();
    for (const term of terms) {
      const df = this.corpus.filter((d) => (d.folded ?? fold(d.text)).includes(term)).length;
      weight.set(term, Math.log(1 + n / (1 + df)));
    }
    for (const doc of this.corpus) {
      const haystack = doc.folded ?? fold(doc.text);
      const titleLc = fold(doc.title);
      let score = 0;
      for (const term of terms) {
        const w = weight.get(term) ?? 1;
        score += Math.min(countOccurrences(haystack, term), 5) * w;
        if (titleLc.includes(term)) score += 3 * w;
      }
      score = Math.round(score * 10) / 10;
      if (score > 0) {
        hits.push({
          title: doc.title,
          source: doc.source,
          score,
          snippet: makeSnippet(doc.text, terms),
        });
      }
    }
    return hits.sort((a, b) => b.score - a.score).slice(0, Math.max(1, limit));
  }

  // --- resources ---
  openapiJson(): string {
    return JSON.stringify(this.openapi, null, 2);
  }

  llmsFullText(): string {
    return this.llmsFull;
  }

  private buildCorpus() {
    const corpus: CorpusDoc[] = [];
    for (const section of splitSections(this.llmsFull)) {
      corpus.push({
        title: section.title,
        source: 'llms-full.txt',
        text: section.text,
      });
    }
    for (const op of this.listOperations()) {
      corpus.push({
        title: op.operationId,
        source: 'openapi',
        text: `${op.method} ${op.path} — ${op.summary ?? ''} (${(op.tags ?? []).join(', ')})`,
      });
    }
    for (const [topic, text] of this.guides) {
      corpus.push({ title: `guide: ${topic}`, source: 'guide', text });
    }
    for (const doc of corpus) doc.folded = fold(doc.text);
    this.corpus = corpus;
  }
}

function tokenize(query: string): string[] {
  return queryTerms(query);
}

function countOccurrences(haystack: string, term: string): number {
  if (!term) return 0;
  let count = 0;
  let idx = haystack.indexOf(term);
  while (idx !== -1) {
    count++;
    idx = haystack.indexOf(term, idx + term.length);
  }
  return count;
}

function makeSnippet(text: string, terms: string[]): string {
  const lc = fold(text);
  let pos = -1;
  for (const term of terms) {
    const i = lc.indexOf(term);
    if (i !== -1 && (pos === -1 || i < pos)) pos = i;
  }
  const start = pos === -1 ? 0 : Math.max(0, pos - 80);
  const snippet = text.slice(start, start + 240).replace(/\s+/g, ' ').trim();
  return (start > 0 ? '…' : '') + snippet + (text.length > start + 240 ? '…' : '');
}

function splitSections(text: string): Array<{ title: string; text: string }> {
  const lines = text.split('\n');
  const sections: Array<{ title: string; text: string }> = [];
  let current: { title: string; text: string } | null = null;
  for (const line of lines) {
    if (/^#{1,3}\s+/.test(line) || /^\d+\.\s+[A-Z]/.test(line.trim())) {
      if (current) sections.push(current);
      current = { title: line.replace(/^#{1,3}\s+/, '').trim(), text: line + '\n' };
    } else if (current) {
      current.text += line + '\n';
    } else {
      current = { title: 'Overview', text: line + '\n' };
    }
  }
  if (current) sections.push(current);
  return sections.filter((s) => s.text.trim().length > 0);
}

async function fetchWithTimeout(url: string, timeoutMs = 5000): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      headers: { accept: '*/*' },
      signal: controller.signal,
    });
    if (!res.ok) throw new Error(`GET ${url} -> ${res.status}`);
    return res;
  } finally {
    clearTimeout(timer);
  }
}
