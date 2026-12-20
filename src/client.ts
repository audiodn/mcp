/**
 * Thin REST client over the AudioDN HTTP API. Used by the MCP tool handlers.
 * The MCP server passes ADN_API_KEY (server-side, full-access) via env.
 *
 * Hardening: per-request timeout via AbortController, a small bounded retry on
 * transient failures (network errors, 429, 5xx), and structured ApiError that
 * never echoes the API key.
 */

const DEFAULT_BASE_URL = 'https://api.audiodelivery.net';
const DEFAULT_TIMEOUT_MS = 30_000;
const MAX_RETRIES = 2;

export interface ClientOptions {
  apiKey: string;
  baseUrl?: string;
  timeoutMs?: number;
}

export interface ApiError extends Error {
  status: number;
  apiRequestId?: string;
}

export class AdnClient {
  private apiKey: string;
  private baseUrl: string;
  private timeoutMs: number;

  constructor(opts: ClientOptions) {
    if (!opts.apiKey) {
      throw new Error('AdnClient requires an apiKey (set ADN_API_KEY).');
    }
    this.apiKey = opts.apiKey;
    this.baseUrl = (opts.baseUrl ?? DEFAULT_BASE_URL).replace(/\/$/, '');
    this.timeoutMs = opts.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  }

  /** The configured Bearer key (for deriving organization_id). Never log this. */
  getApiKey(): string {
    return this.apiKey;
  }

  async request<T = unknown>(
    method: string,
    path: string,
    body?: unknown,
  ): Promise<T> {
    const url = `${this.baseUrl}${path}`;
    const headers: Record<string, string> = {
      Authorization: `Bearer ${this.apiKey}`,
      Accept: 'application/json',
    };
    if (body !== undefined) {
      headers['Content-Type'] = 'application/json';
    }
    const payload = body !== undefined ? JSON.stringify(body) : undefined;
    const idempotent = method === 'GET';

    let lastErr: unknown;
    for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), this.timeoutMs);
      try {
        const res = await fetch(url, {
          method,
          headers,
          body: payload,
          signal: controller.signal,
        });

        const text = await res.text();
        let parsed: any = null;
        try {
          parsed = text ? JSON.parse(text) : null;
        } catch {
          parsed = { ok: false, message: text || 'Non-JSON response' };
        }

        if (!res.ok || (parsed && parsed.ok === false)) {
          // Retry transient server-side / rate-limit failures on safe methods.
          if (shouldRetry(res.status) && idempotent && attempt < MAX_RETRIES) {
            lastErr = makeError(parsed, method, path, res.status, this.apiKey);
            await backoff(attempt);
            continue;
          }
          throw makeError(parsed, method, path, res.status, this.apiKey);
        }

        return parsed as T;
      } catch (err) {
        lastErr = err;
        const isAbort = err instanceof Error && err.name === 'AbortError';
        const isNetwork = err instanceof TypeError; // fetch network failure
        if ((isAbort || isNetwork) && idempotent && attempt < MAX_RETRIES) {
          await backoff(attempt);
          continue;
        }
        // Normalize timeouts into an ApiError with a stable message.
        if (isAbort) {
          const e = new Error(
            `AudioDN ${method} ${path} timed out after ${this.timeoutMs}ms`,
          ) as ApiError;
          e.status = 0;
          throw e;
        }
        throw err;
      } finally {
        clearTimeout(timer);
      }
    }
    throw lastErr instanceof Error ? lastErr : new Error(String(lastErr));
  }

  // --- Organizations ---
  getOrganization(organizationId: string) {
    return this.request('GET', `/v1/organization/${organizationId}`);
  }

  updateOrganization(organizationId: string, body: Record<string, unknown>) {
    return this.request('PUT', `/v1/organization/${organizationId}`, body);
  }

  getOrganizationWebhooks(organizationId: string) {
    return this.request('GET', `/v1/organization/${organizationId}/webhooks`);
  }

  updateOrganizationWebhooks(
    organizationId: string,
    body: Record<string, unknown>,
  ) {
    return this.request('PUT', `/v1/organization/${organizationId}/webhooks`, body);
  }

  testOrganizationWebhook(
    organizationId: string,
    body: Record<string, unknown> = {},
  ) {
    return this.request(
      'POST',
      `/v1/organization/${organizationId}/webhooks/test`,
      body,
    );
  }

  // --- API keys (client-side only; never create API Access keys) ---
  createApiKey(body: Record<string, unknown>) {
    return this.request('POST', `/v1/api_key`, body);
  }

  /**
   * Low-level request that can attach extra headers (e.g. Idempotency-Key).
   */
  async requestWithHeaders<T = unknown>(
    method: string,
    path: string,
    body?: unknown,
    extraHeaders?: Record<string, string>,
  ): Promise<T> {
    const url = `${this.baseUrl}${path}`;
    const headers: Record<string, string> = {
      Authorization: `Bearer ${this.apiKey}`,
      Accept: 'application/json',
      ...(extraHeaders || {}),
    };
    if (body !== undefined) {
      headers['Content-Type'] = 'application/json';
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      const res = await fetch(url, {
        method,
        headers,
        body: body !== undefined ? JSON.stringify(body) : undefined,
        signal: controller.signal,
      });
      const text = await res.text();
      let parsed: any = null;
      try {
        parsed = text ? JSON.parse(text) : null;
      } catch {
        parsed = { ok: false, message: text || 'Non-JSON response' };
      }
      if (!res.ok || (parsed && parsed.ok === false)) {
        throw makeError(parsed, method, path, res.status, this.apiKey);
      }
      return parsed as T;
    } finally {
      clearTimeout(timer);
    }
  }

  // --- Creators ---
  listCreators(params?: { limit?: number; offset?: number; q?: string }) {
    return this.request('GET', `/v1/creator${listQuery(params)}`);
  }

  getCreator(creatorId: string) {
    return this.request('GET', `/v1/creator/${creatorId}`);
  }

  createCreator(body: {
    organization_index: string;
    metadata?: Record<string, unknown>;
  }) {
    return this.request('POST', `/v1/creator`, body);
  }

  updateCreator(creatorId: string, body: Record<string, unknown>) {
    return this.request('PUT', `/v1/creator/${creatorId}`, body);
  }

  deleteCreator(creatorId: string) {
    return this.request('DELETE', `/v1/creator/${creatorId}`);
  }

  // --- Collections ---
  listCollections(params?: { limit?: number; offset?: number; q?: string }) {
    return this.request('GET', `/v1/collection${listQuery(params)}`);
  }

  getCollection(collectionId: string) {
    return this.request('GET', `/v1/collection/${collectionId}`);
  }

  createCollection(
    body: {
      title: string;
      creator_id?: string;
      organization_index?: string;
      metadata?: Record<string, unknown>;
      theme?: unknown;
      player_color?: string;
      player_subtitle?: string;
      is_cover_overridable?: boolean;
      is_theme_overridable?: boolean;
    },
    opts?: { idempotencyKey?: string },
  ) {
    if (opts?.idempotencyKey) {
      return this.requestWithHeaders('POST', `/v1/collection`, body, {
        'Idempotency-Key': opts.idempotencyKey,
      });
    }
    return this.request('POST', `/v1/collection`, body);
  }

  updateCollection(collectionId: string, body: Record<string, unknown>) {
    return this.request('PUT', `/v1/collection/${collectionId}`, body);
  }

  deleteCollection(collectionId: string) {
    return this.request('DELETE', `/v1/collection/${collectionId}`);
  }

  createCollectionCover(collectionId: string) {
    return this.request('POST', `/v1/collection/${collectionId}/cover`);
  }

  // --- Tracks ---
  listTracks(
    collectionId: string,
    params?: { limit?: number; offset?: number; q?: string },
  ) {
    return this.request(
      'GET',
      `/v1/collection/${collectionId}/track${listQuery(params)}`,
    );
  }

  /** Org-wide track list or name search (GET /v1/track); no collection needed. */
  listOrgTracks(params?: {
    q?: string;
    collection_id?: string;
    creator_id?: string;
    limit?: number;
    offset?: number;
  }) {
    const { collection_id, creator_id, ...rest } = params ?? {};
    const base = listQuery(rest);
    const extra = new URLSearchParams();
    if (collection_id) extra.set('collection_id', collection_id);
    if (creator_id) extra.set('creator_id', creator_id);
    const tail = extra.toString();
    const qs = base ? (tail ? `${base}&${tail}` : base) : tail ? `?${tail}` : '';
    return this.request('GET', `/v1/track${qs}`);
  }

  getTrack(trackId: string) {
    return this.request('GET', `/v1/track/${trackId}`);
  }

  getTrackProcessing(trackId: string) {
    return this.request('GET', `/v1/track/${trackId}/processing`);
  }

  getTrackCoverStatus(trackId: string, cloudflareImageId: string) {
    const q = new URLSearchParams({ cloudflare_image_id: cloudflareImageId });
    return this.request(
      'GET',
      `/v1/track/${trackId}/cover_status?${q.toString()}`,
    );
  }

  getCollectionCoverStatus(collectionId: string, cloudflareImageId: string) {
    const q = new URLSearchParams({ cloudflare_image_id: cloudflareImageId });
    return this.request(
      'GET',
      `/v1/collection/${collectionId}/cover_status?${q.toString()}`,
    );
  }

  updateTrack(trackId: string, body: Record<string, unknown>) {
    return this.request('PUT', `/v1/track/${trackId}`, body);
  }

  deleteTrack(trackId: string) {
    return this.request('DELETE', `/v1/track/${trackId}`);
  }

  createTrack(
    body: {
      file_name: string;
      collection_id?: string;
      creator_id?: string;
      organization_index?: string;
      metadata?: Record<string, unknown>;
      player_title?: string;
      player_subtitle?: string;
      player_color?: string;
      is_cover_overridable?: boolean;
      is_theme_overridable?: boolean;
    },
    opts?: { idempotencyKey?: string },
  ) {
    if (opts?.idempotencyKey) {
      return this.requestWithHeaders('POST', `/v1/track`, body, {
        'Idempotency-Key': opts.idempotencyKey,
      });
    }
    return this.request('POST', `/v1/track`, body);
  }

  createTrackCover(trackId: string) {
    return this.request('POST', `/v1/track/${trackId}/cover`);
  }

  createTrackVariant(trackId: string, body: Record<string, unknown>) {
    return this.request('POST', `/v1/track/${trackId}/output`, body);
  }

  getPlayTrack(playSessionId: string, playTrackId: string) {
    return this.request(
      'GET',
      `/v1/play/${playSessionId}/${playTrackId}`,
    );
  }

  getPlayTrackDownload(
    playSessionId: string,
    playTrackId: string,
    variantIndex: string,
  ) {
    return this.request(
      'GET',
      `/v1/play/${playSessionId}/${playTrackId}/${encodeURIComponent(variantIndex)}/download`,
    );
  }

  // --- Upload sessions ---
  createUploadSession(body: {
    collection_id?: string;
    creator_id?: string;
    organization_index?: string;
    metadata?: Record<string, unknown>;
    expires_in?: number;
    track?: Record<string, unknown>;
  }) {
    return this.request('POST', `/v1/upload_session`, body);
  }

  getUploadSession(uploadSessionId: string) {
    return this.request('GET', `/v1/upload_session/${uploadSessionId}`);
  }

  createTrackInUploadSession(
    uploadSessionId: string,
    body: {
      file_name: string;
      organization_index?: string;
      metadata?: Record<string, unknown>;
      player_title?: string;
      player_subtitle?: string;
      player_color?: string;
      is_cover_overridable?: boolean;
      is_theme_overridable?: boolean;
    },
  ) {
    return this.request('POST', `/v1/upload/${uploadSessionId}/track`, body);
  }

  // --- Play sessions ---
  createPlaySession(
    scope: 'collection' | 'track',
    body: {
      variants: string[];
      collection_id?: string;
      track_id?: string;
      is_downloadable?: boolean;
      expires_in?: number;
    },
  ) {
    return this.request('POST', `/v1/play_session/${scope}`, body);
  }

  getPlaySession(playSessionId: string) {
    return this.request('GET', `/v1/play_session/${playSessionId}`);
  }

  // --- Output presets (legacy client names: listVariants / getVariant) ---
  listVariants(params?: { limit?: number; offset?: number }) {
    return this.request('GET', `/v1/output_preset${listQuery(params)}`);
  }

  getVariant(variantId: string) {
    return this.request('GET', `/v1/output_preset/${variantId}`);
  }

  createOrgOutputPreset(body: Record<string, unknown>) {
    return this.request('POST', `/v1/output_preset`, body);
  }

  updateOrgOutputPreset(outputPresetId: string, body: Record<string, unknown>) {
    return this.request('PUT', `/v1/output_preset/${outputPresetId}`, body);
  }

  deleteOrgOutputPreset(outputPresetId: string) {
    return this.request('DELETE', `/v1/output_preset/${outputPresetId}`);
  }

  reprocessTrack(trackId: string, body: { output_indexes?: string[]; wait?: boolean | number } = {}) {
    return this.request('POST', `/v1/track/${encodeURIComponent(trackId)}/reprocess`, body);
  }

  removeTrackOutput(trackId: string, outputIndex: string, wait?: boolean | number) {
    const qs = wait === undefined || wait === false ? '' : `?wait=${encodeURIComponent(String(wait))}`;
    return this.request(
      'DELETE',
      `/v1/track/${encodeURIComponent(trackId)}/output/${encodeURIComponent(outputIndex)}${qs}`,
    );
  }

  applyOutputPresetCategory(body: { category_id: string; apply_to_existing?: boolean; collection_id?: string }) {
    return this.request('POST', `/v1/output_preset/apply_category`, body);
  }

  // --- API keys (metadata; create returns the secret once) ---
  listApiKeys(params?: { limit?: number; offset?: number }) {
    return this.request('GET', `/v1/api_key${listQuery(params)}`);
  }

  deleteApiKey(apiKeyId: string) {
    return this.request('DELETE', `/v1/api_key/${apiKeyId}`);
  }

  // --- Account / billing (API Access key via mwAuthFlexible) ---
  listPlans() {
    return this.request('GET', `/v1/plan`);
  }

  getSubscription() {
    return this.request('GET', `/v1/subscription`);
  }

  createSubscriptionCheckout(body: {
    plan_id?: string;
    plan_price_id?: string;
    success_url: string;
    cancel_url: string;
  }) {
    return this.request('POST', `/v1/subscription/checkout`, body);
  }

  createSubscriptionPortal(body: { return_url: string }) {
    return this.request('POST', `/v1/subscription/portal`, body);
  }

  listTransactions(params?: { limit?: number; offset?: number }) {
    return this.request('GET', `/v1/transaction${listQuery(params)}`);
  }

  getAiCredits() {
    return this.request('GET', `/v1/ai_credits`);
  }

  getAiCreditActivity(params?: { limit?: number; offset?: number }) {
    return this.request('GET', `/v1/ai_credits/activity${listQuery(params)}`);
  }

  getAiCreditRates() {
    return this.request('GET', `/v1/ai_credits/rates`);
  }

  createAiCreditsTopup(body: {
    amount_cents: number;
    success_url: string;
    cancel_url: string;
  }) {
    return this.request('POST', `/v1/ai_credits/topup`, body);
  }

  // --- Usage & reporting (read-only; JSON only, never CSV over MCP) ---
  getUsage(params?: {
    from?: string;
    to?: string;
    interval?: 'day' | 'month';
  }) {
    return this.request('GET', `/v1/usage${usageQuery(params)}`);
  }

  getUploadStats(params?: {
    from?: string;
    to?: string;
    group_by?: 'collection' | 'day' | 'creator';
  }) {
    return this.request('GET', `/v1/usage/uploads${usageQuery(params)}`);
  }

  getAiSpend(params?: {
    from?: string;
    to?: string;
    group_by?: 'none' | 'day' | 'track' | 'collection';
  }) {
    return this.request('GET', `/v1/usage/ai${usageQuery(params)}`);
  }

  getPlays(params?: {
    from?: string;
    to?: string;
    group_by?: 'none' | 'day' | 'collection' | 'track' | 'creator';
    interval?: 'day' | 'month';
  }) {
    return this.request('GET', `/v1/usage/plays${usageQuery(params)}`);
  }

  getDelivery(params?: {
    from?: string;
    to?: string;
    group_by?: 'none' | 'day' | 'output' | 'collection' | 'track' | 'creator';
    interval?: 'day' | 'month';
  }) {
    return this.request('GET', `/v1/usage/delivery${usageQuery(params)}`);
  }
}

function listQuery(params?: {
  limit?: number;
  offset?: number;
  q?: string;
}): string {
  const q = new URLSearchParams();
  if (params?.limit !== undefined) q.set('limit', String(params.limit));
  if (params?.offset !== undefined) q.set('offset', String(params.offset));
  if (params?.q !== undefined && params.q !== '') q.set('q', String(params.q));
  const s = q.toString();
  return s ? `?${s}` : '';
}

function usageQuery(params?: Record<string, string | undefined>): string {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(params ?? {})) {
    if (v !== undefined && v !== '') q.set(k, String(v));
  }
  const s = q.toString();
  return s ? `?${s}` : '';
}

function shouldRetry(status: number): boolean {
  return status === 429 || (status >= 500 && status <= 599);
}

function backoff(attempt: number): Promise<void> {
  const ms = 250 * 2 ** attempt;
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function redactKey(text: string, apiKey: string): string {
  if (!apiKey || !text.includes(apiKey)) return text;
  return text.split(apiKey).join('[REDACTED_API_KEY]');
}

function makeError(
  parsed: any,
  method: string,
  path: string,
  status: number,
  apiKey: string,
): ApiError {
  const raw =
    parsed?.message || `AudioDN ${method} ${path} failed with HTTP ${status}`;
  const err = new Error(redactKey(String(raw), apiKey)) as ApiError;
  err.status = status;
  err.apiRequestId = parsed?.api_request_id;
  return err;
}
