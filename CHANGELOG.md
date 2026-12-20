# Changelog

## 0.11.0

- Change an output on one track: `adn_change_track_output` handles "make this
  track's preview 65 seconds", "preview from 1:10 to 2:15", or "hq at 192 kbps".
  Only the named settings change, times take seconds or m:ss, and it waits for
  the result (ready / failed / pending). `adn_remove_track_output` undoes an
  override (the track goes back to the preset's version) or removes an output
  added only to that track.
- `adn_create_track_output` takes `replace`, `wait`, `preview_start_seconds`,
  and `preview_end_seconds`; preview defaults its index to "preview".
  `adn_transcribe_track` and `adn_reprocess_track` take `wait`.
- Outputs added or changed on a ready track keep the track ready and report
  through the Track File webhook (`track_file.updated`, `previous_kept`); the
  webhooks and output-types guides and the intent map say so.

## 0.10.0

- Gated playback: `adn_setup_gated_playback` sets up "preview for everyone,
  full version after purchase" (preview-only player key, public HTML, server
  code in node/python/php, paid-page HTML) and asks for the preview preset
  first when it is missing. New guide `gated-playback`.
- Transcription: `adn_transcribe_track`, `adn_get_transcript`; track outputs
  accept `transcribe` with `language` and `diarize`. New guide `transcription`.
- Embeds: `adn_build_uploader_embed`, `adn_build_recorder_embed`; the player
  builder emits `outputs=` and takes `theme`, `locale`, `accent_color`, and
  `--adn-*` `css_vars`. The `web-components` guide documents every attribute,
  event, and theming variable.
- Org presets: `apply_to_existing` (+ `collection_id`) processes the existing
  library. Client keys take `output_indexes` and `is_downloadable`; play
  sessions take `output_indexes` (`variants` stays as an alias).
- Track listing and `adn_find_resource` search the whole organization when no
  collection is given.
- Server instructions rewritten as an intent map with fr/es/de vocabulary.
  Six MCP prompts (`preview-then-full`, `add-player`, `collect-uploads`,
  `output-presets`, `transcribe`, `usage-report`) on stdio and hosted.
- `adn_reprocess_track`: rerun a track's failed or missing outputs, or named
  ones (transcription only when named). `adn_apply_output_preset_category`
  takes `apply_to_existing` (+ `collection_id`); transcription presets are
  never backfilled.
- Hosted: the uploader and recorder embed builders work signed out, like the
  player builder.
- Hosted sign-in: the key minted at sign-in lasts 30 days and is renewed on
  token refresh (POST /v1/api_key/renew); the stored grant slides with it.
  Before, active users were cut off after 30 days while the key never
  expired. A revoked key ends the connection at the next refresh.
- `adn_search_docs` understands French, Spanish, and German requests (accent
  folding, stopwords, a core-vocabulary map to English) and ranks with idf.
- `npm run qa:hosted [url]` drives a deployed server over JSON-RPC in four
  languages.
- Domain is audiodelivery.net everywhere. Bundled OpenAPI snapshot is 1.6.3.
  Requires the API release that adds `GET /v1/track`, transcribe outputs,
  `apply_category` backfill, and `POST /v1/track/{id}/reprocess`.

## 0.9.0

- Default collection: omitted `collection_id` on create-track / upload-session /
  list-tracks / find-track resolves via the API `"default"` sentinel (Library).
- Account tools on the OAuth API Access key: plans, subscription, checkout,
  billing portal, transactions, AI credits (balance, activity, rates, top-up).
- Org output-preset mutations: create, limited update, soft-delete, and
  apply-category. Cover-status read tool. List/revoke API keys (signing keys
  stay dashboard-only; revoking the current MCP key drops the OAuth grant).
- Upload handoff: create-track tools return `status: action_required` /
  `PUT_AUDIO_BYTES` so agents PUT bytes themselves (no worker file ingest).
- Hosted auth: knowledge tools and `adn_build_player_embed` work without an
  account; live tools require OAuth; pasted API Access keys remain rejected.
  README and English MCP docs updated. Bundled OpenAPI snapshot is 1.5.0.

## 0.8.0

- Live webhook tools: `adn_get_webhooks`, `adn_set_webhooks`, `adn_test_webhook`
  over `GET|PUT /v1/organization/{id}/webhooks` and
  `POST .../webhooks/test` (full API Access key; empty string clears; https
  only). Bundled OpenAPI snapshot is 1.4.0.
- Rewrote the `webhooks` guide for REST config + unsigned `X-ADN-Event`
  delivery; server instructions point agents at the new tools.

## 0.7.0

- New guide topic `native-playback` (`adn_get_guide` /
  `audiodn://guide/native-playback`): disambiguates play-on-app (Client-Side
  Player key + play session), explicit long-lived URL, and pre-sign-without-
  play-session (URL Signing key + timed-HMAC recipe; dashboard-only). No new
  API endpoint.
- Server instructions and `adn_create_play_session` /
  `adn_create_client_key` descriptions reinforce the native/mobile default and
  that URL Signing keys are not creatable via the API.

## 0.6.0

- New offline tool `adn_build_player_embed`: compose paste-ready
  `<audiodn-player>` HTML from a scoped Client-Side Player key or
  `play_session_id` (never a server API Access key). Available with or without
  a live API client.
- New guide topic `web-components` (`adn_get_guide` /
  `audiodn://guide/web-components`) covering credentials, size scale
  (`x-small` / `small` / `regular`), `variants` vs `outputs`, layouts, and CDN
  drop-in. Server instructions point agents at the embed flow.

## 0.5.0

- Canonical output-preset tools: `adn_list_output_presets`, `adn_get_output_preset`,
  `adn_create_track_output`, and `adn_list_output_types`. Legacy names
  (`adn_list_variants`, `adn_get_variant`, `adn_create_track_variant`,
  `adn_list_variant_types`) remain as one-line aliases sharing the same handlers.
- Client calls canonical paths `GET /v1/output_preset`,
  `GET /v1/output_preset/:id`, and `POST /v1/track/:track_id/output`.
- Play-session tool descriptions talk about output indexes while documenting the
  historical `variants` body field still used on the wire.
- Guides: added `output-types`; updated processing/playback/upload/webhooks/
  authentication terminology.

## 0.4.0

- Hosted MCP uses OAuth 2.1 (authorization code + PKCE) against the AudioDN
  account: protected-resource / authorization-server metadata, consent at
  `/connect/mcp`, encrypted API Access grants in KV, audience-bound JWTs.
  Legacy API Access Bearer / `X-ADN-API-Key` still works. Unauthenticated
  hosted `/mcp` returns `401` with `WWW-Authenticate` (no anonymous tools).
- Destructive delete tools are always available when authenticated
  (`destructiveHint: true`); removed `ADN_MCP_ALLOW_DELETE` /
  `X-ADN-Allow-Delete`.
- Added `adn_create_track` for `POST /v1/track`.
- Install configs and docs prefer the bare hosted URL (OAuth) over pasting a key.

## 0.3.6

- Stdio starts without `ADN_API_KEY` (knowledge tools only); hosted ignores empty
  / uninterpolated `${env:ADN_API_KEY}` placeholders.
- Shared server instructions + MCP resources on both stdio and the hosted Worker.
- Schema parity: upload session `expires_in` + nested `track`, track player
  fields on session track create, collection cover/theme override flags,
  play-session scope/id validation, empty-update rejection, JSON Schema
  `minItems` for `variants`.
- New tools: `adn_get_organization`, `adn_update_organization`,
  `adn_create_client_key`, `adn_create_collection_cover`, `adn_create_track_cover`,
  `adn_get_variant`, `adn_get_play_download`.
- Hosted delete opt-in via `X-ADN-Allow-Delete: 1` (stdio still uses
  `ADN_MCP_ALLOW_DELETE=1`). Caller API key redacted from error messages.
- Offline contract test maps every bundled OpenAPI `operationId` to a tool or an
  explicit omission. Registry package version aligned; `ADN_API_KEY` marked
  optional in `server.json`.

## 0.3.5

- Refreshed bundled OpenAPI snapshot: `track.track_status_id` (eight real
  statuses), variant rows as `index` / `variant_type_id` / `props`, list
  `limit` max 100, and `GET /v1/stream/{track_id}/{api_key}`.
- `adn_create_play_session` now requires a non-empty `variants` list; README
  example lists variants first.
- Added `adn_update_track`, gated `adn_delete_track`, `adn_create_track_variant`,
  and `adn_get_play_track`.
- Dropped "normalize" wording from `server.json`; expanded authentication guide
  for client-side keys, share keys, and URL Signing.

## 0.3.4

- Explicitly set `destructiveHint: false` on non-destructive MCP tool annotation
  presets (`READ_ONLY`, `WRITE`, `WRITE_IDEMPOTENT`, `LOCAL_READ_ONLY`) so OpenAI
  and other hosts that require a declared destructive flag accept write tools.
- Clarified upload/play guides around per-track upload URL creation (session
  create does not return the final upload URL; each track needs its own
  track-creation request).
- Bumped Cursor plugin manifest version to match the package.

## 0.3.3

- Packaged as a Cursor plugin for the Cursor Marketplace: added
  `.cursor-plugin/plugin.json`, a root `mcp.json` (hosted endpoint, bring-your-own
  key via `ADN_API_KEY`), a square `logo.png`, and README "Install in Cursor"
  one-click links. Plugin files are excluded from the npm tarball.

## 0.3.2

- Moved `agents` to devDependencies. It is only used by the Cloudflare Worker
  (`worker/`, excluded from the npm tarball); as a runtime dependency it pulled
  a large, unnecessary tree into `npx @audiodn/mcp` and forced a zod peer
  override. Stdio installs are now lean (`@modelcontextprotocol/sdk` + `zod`).
- First version published to the Official MCP Registry as `net.audiodelivery/mcp`.

## 0.3.1

- Redeploy of the hosted Cloudflare Worker endpoint; no code or tool changes.

## 0.3.0

- Added a hosted **Streamable HTTP** endpoint (Cloudflare Worker in `worker/`)
  serving the same tools at `/mcp`, plus a `/health` info route. Auth is
  bring-your-own-key via header (`Authorization: Bearer` or `X-ADN-API-Key`);
  knowledge tools work with no key, live API tools activate when a key is sent,
  and delete tools are never exposed. Deploy with `npm run deploy`.
- Made the shared core Worker-safe: `DocStore` is now data-driven
  (`DocStore.fromData`), with a Node-only fs loader (`src/docs/load-node.ts`).
  Extracted a shared tool result/error formatter (`src/tools/run.ts`).
- Added `server.json` and `mcpName` for later publication to the official MCP
  registry (npm stdio package + streamable-http remote).
- Synced canonical snapshots from the live site (`llms-full.txt` now includes
  the AudioDN MCP server section); `openapi.json` unchanged at v1.0.0.

## 0.2.0

- Split into its own repository (github.com/audiodn/mcp), published independently
  to npm as `@audiodn/mcp`. No dependency on the AudioDN monorepo; canonical docs
  are synced one-way from the public site.
- Added offline, read-only knowledge tools grounded in bundled canonical
  snapshots: `adn_about`, `adn_search_docs`, `adn_list_operations`,
  `adn_get_operation`, `adn_get_guide`, `adn_list_variant_types`. Canonical docs
  are also exposed as MCP resources.
- Added MCP tool annotations (read-only / destructive / idempotent hints).
- Gated the destructive delete tools behind `ADN_MCP_ALLOW_DELETE=1` (hidden and
  refused otherwise).
- Removed the unsupported `playlist` play-session scope; corrected upload,
  readiness, and variant tool descriptions to match the API.
- Added `adn_get_upload_session`.
- Hardened the REST client: per-request timeout, bounded retries on transient
  failures, structured errors, and no API-key leakage.
- Version now read from `package.json`. Added a vitest suite and a stdio smoke
  test.

## 0.1.0

- Initial release: MCP server exposing the AudioDN REST API as tools over stdio.
