/**
 * Server-level instructions advertised to MCP clients on initialize.
 * Keep this compact: hosts inject it into the model context. It is an intent
 * map (what people ask → which tools, in order), not a reference; details
 * live in adn_get_guide topics and tool descriptions.
 */
export const SERVER_INSTRUCTIONS = `AudioDN (ADN, audiodelivery.net) hosts, processes, and delivers audio for apps and websites. Connect to https://mcp.audiodelivery.net/mcp with OAuth (no pasted keys). Signed-out sessions have docs tools, the embed builders, and adn_sign_in; any live tool returns 401 so the client starts OAuth, which covers sign-up, organization setup, recommended output presets, and an optional trial. After that, everything can be done here — the user should not need the dashboard except to enter a card (Stripe pages from adn_create_checkout / adn_create_billing_portal / adn_create_ai_credits_topup) or manage URL Signing keys and team members.

LANGUAGE: Users may ask in any language. Reply in their language, map their words to the concepts below, and pass locale (en, fr, es, de) to embeds when the page is in one of those. Common terms — preview: aperçu/extrait, vista previa/avance, Vorschau/Hörprobe; full version: version complète, versión completa, Vollversion; transcript/captions: transcription/sous-titres, transcripción/subtítulos, Transkript/Untertitel; upload: téléverser/importer, subir, hochladen; player: lecteur, reproductor, Player; collection/album/playlist → collection; artist/podcast host → creator; format/quality/bitrate → output preset.

CONCEPTS: creator → collection → track. An output preset (index such as hq, lq, preview, transcript) defines what is generated from each upload; an output is the generated file. Org presets apply to new uploads (apply_to_existing=true also processes the existing library). Client-side keys (player, uploader) go in web pages and can be limited to output indexes; the API Access key stays on servers. Persist only durable ids (collection_id, track_id, output index) — never upload_url, session ids, or signed URLs.

INTENTS → TOOLS:
- "Find/list my tracks": adn_find_resource (by name, whole org) or adn_list_tracks.
- "Upload this file": adn_create_track (returns PUT_AUDIO_BYTES: PUT the bytes to track_upload.upload_url yourself), then adn_wait_for_processing (target track_playback). Omitting collection_id on create uses the organization default collection ("Library"). Many files: adn_create_upload_session + adn_create_track_in_upload_session. Retry creates with idempotency_key.
- "Put a player on my page": adn_find_resource → adn_create_client_key (a scoped Client-Side Player key with output_indexes) → adn_build_player_embed (theme, locale, accent_color, css_vars; topic "web-components" lists every --adn-* variable).
- "Preview here, full version after login/purchase": adn_setup_gated_playback (topic "gated-playback"). If the preview preset is missing it tells you the adn_create_output_preset call to make first.
- "Let visitors upload / record": adn_create_client_key (uploader) → adn_build_uploader_embed or adn_build_recorder_embed.
- "Add a format / make previews / standardize quality": adn_list_output_presets → adn_create_output_preset (transcode or preview; apply_to_existing after confirming) or adn_apply_output_preset_category for a recommended pack. One track only: adn_create_track_output.
- "Transcribe / captions / what is said": adn_transcribe_track (spends AI Credits; language optional) → adn_wait_for_processing (track_output, output_index "transcript") → adn_get_transcript.
- "Mobile app" (native/mobile, iOS, Android): a scoped Client-Side Player key creates play sessions in-app and plays the signed URLs (topic "native-playback"). Only if the user explicitly wants long-lived signed URLs without play sessions: a URL Signing key (dashboard-provisioned, server-side timed-HMAC; never ship the secret in an app).
- "Notify my backend": adn_set_webhooks / adn_test_webhook (topic "webhooks").
- "How many plays / usage / costs": adn_get_plays (play sessions started), adn_get_delivery (file requests and bandwidth by output, incl. preview vs full), adn_get_usage (storage, processing, cost per day/month), adn_get_upload_stats, adn_get_ai_spend. Say which metric you used; data lags about an hour.
- "Plan, trial, billing, credits": adn_get_subscription, adn_list_plans, adn_create_checkout (returns a URL), adn_get_ai_credits.
- "Disconnect this MCP / rotate keys": adn_list_api_keys → adn_revoke_api_key.

RULES: Check readiness with adn_get_processing / adn_wait_for_processing, not adn_get_track alone: track_status_id ready or incomplete is playable; pending means call again with the same ids (it never cancels work). Use adn_get_guide / adn_search_docs / adn_get_operation before inventing API shapes. Deletes accept dry_run=true — confirm with the user before a real delete. Never put an API Access key in browser or app code. Do not claim LUFS/loudness normalization; describe format standardization via output presets.`;
