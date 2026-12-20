import { z } from 'zod';
import type { AdnClient } from '../client.js';
import { buildPlayerEmbed } from './embed.js';
import { needsInput, structuredResult } from './structured.js';
import { DESTRUCTIVE, READ_ONLY, WRITE, type ToolDef } from './types.js';

/**
 * Composite tools for common requests that span several API calls. Each one
 * only chains existing endpoints; nothing here has server-side state.
 */

const API_BASE = 'https://api.audiodelivery.net';

type ServerLanguage = 'node' | 'python' | 'php';

/** Server code that mints a full-version play session after the app's own entitlement check. */
export function gatedServerSnippet(opts: {
  language: ServerLanguage;
  scope: 'track' | 'collection';
  resourceId: string;
  fullIndexes: string[];
}): string {
  const idField = opts.scope === 'track' ? 'track_id' : 'collection_id';
  const outputs = JSON.stringify(opts.fullIndexes);
  if (opts.language === 'python') {
    return `# Server only. ADN_API_KEY is an API Access key: never send it to the browser.
import os, requests

def full_play_session_id(user):
    if not user_has_purchased(user, "${opts.resourceId}"):  # your own check
        return None
    res = requests.post(
        "${API_BASE}/v1/play_session/${opts.scope}",
        headers={"Authorization": f"Bearer {os.environ['ADN_API_KEY']}"},
        json={"${idField}": "${opts.resourceId}", "output_indexes": ${outputs}, "expires_in": 3600},
        timeout=10,
    )
    res.raise_for_status()
    return res.json()["play_session_id"]`;
  }
  if (opts.language === 'php') {
    return `<?php
// Server only. ADN_API_KEY is an API Access key: never send it to the browser.
function full_play_session_id($user) {
    if (!user_has_purchased($user, '${opts.resourceId}')) return null; // your own check
    $ch = curl_init('${API_BASE}/v1/play_session/${opts.scope}');
    curl_setopt_array($ch, [
        CURLOPT_POST => true,
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_HTTPHEADER => ['Authorization: Bearer ' . getenv('ADN_API_KEY'), 'Content-Type: application/json'],
        CURLOPT_POSTFIELDS => json_encode(['${idField}' => '${opts.resourceId}', 'output_indexes' => ${outputs}, 'expires_in' => 3600]),
    ]);
    $body = json_decode(curl_exec($ch), true);
    curl_close($ch);
    return $body['play_session_id'] ?? null;
}`;
  }
  return `// Server only. ADN_API_KEY is an API Access key: never send it to the browser.
export async function fullPlaySessionId(user) {
  if (!(await userHasPurchased(user, '${opts.resourceId}'))) return null; // your own check
  const res = await fetch('${API_BASE}/v1/play_session/${opts.scope}', {
    method: 'POST',
    headers: { Authorization: \`Bearer \${process.env.ADN_API_KEY}\`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ ${idField}: '${opts.resourceId}', output_indexes: ${outputs}, expires_in: 3600 }),
  });
  if (!res.ok) throw new Error(\`AudioDN play session failed: \${res.status}\`);
  return (await res.json()).play_session_id;
}`;
}

function presetRows(res: any): Array<{ index: string; type: string }> {
  const rows = res?.output_presets ?? res?.variants ?? [];
  return rows
    .filter((r: any) => r && r.index)
    .map((r: any) => ({ index: String(r.index).toLowerCase(), type: r.output_type_id ?? r.variant_type_id ?? '' }));
}


/** "70", 70, "1:10", "01:10", "0:01:10", "70s" -> 70 seconds. */
export function parseTimeSeconds(value: unknown): number | undefined {
  if (value === undefined || value === null || value === '') return undefined;
  if (typeof value === 'number') return Number.isFinite(value) && value >= 0 ? value : NaN;
  const str = String(value).trim().toLowerCase().replace(/s(ec(onds?)?)?$/, '').trim();
  if (/^\d+(\.\d+)?$/.test(str)) return Number(str);
  const parts = str.split(':');
  if (parts.length < 2 || parts.length > 3 || parts.some((p) => !/^\d+(\.\d+)?$/.test(p))) return NaN;
  return parts.reduce((total, p) => total * 60 + Number(p), 0);
}

/** Turn a track output API result into a clear tool result. */
export function outputToolResult(res: any, what: string) {
  const out = res?.output ?? {};
  const resource_ids = {
    track_id: res?.track_id,
    output_preset_id: res?.output_preset_id ?? res?.variant_id,
    job_id: res?.job_id,
  };
  const base = { resource_ids, index: res?.index, replaced: res?.replaced ?? null, output: out };
  if (out.state === 'ready') {
    return structuredResult({ status: 'success', code: 'OUTPUT_READY', message: `${what}: ready. The new file is live at the same delivery path.`, ...base });
  }
  if (out.state === 'failed') {
    return structuredResult({
      status: 'terminal_error',
      code: 'OUTPUT_FAILED',
      message: `${what}: failed (${out.message || 'processing error'}).${out.previous_kept ? ' The previous file is still being served.' : ''}`,
      ...base,
    });
  }
  return structuredResult({
    status: 'pending',
    code: 'OUTPUT_PENDING',
    message: `${what}: still processing. The track stays playable meanwhile. Call adn_wait_for_processing with target "track_output", output_index "${res?.index}".`,
    ...base,
  });
}

export function createWorkflowTools(client: AdnClient): ToolDef[] {
  return [
    {
      name: 'adn_transcribe_track',
      description:
        'Transcribe a track: queues a "transcribe" output that produces a WebVTT captions file and fills the track\'s transcription text (POST /v1/track/:id/output). Works for any language Deepgram supports — pin one with language (e.g. "es", "fr", "de", "pt-BR") or leave it empty to auto-detect. diarize labels speakers. Spends AI Credits (check adn_get_ai_credits; 402 means the balance is too low). Then call adn_wait_for_processing (target track_output, output_index "transcript") and adn_get_transcript.',
      inputSchema: z.object({
        track_id: z.string().uuid(),
        language: z.string().optional(),
        diarize: z.boolean().optional(),
        index: z.string().min(2).max(64).optional().describe('Output index (default "transcript").'),
        replace: z.boolean().optional().describe('Transcribe again when the track already has this transcript output.'),
        wait: z
          .union([z.boolean(), z.number().int().min(0).max(120)])
          .optional()
          .describe('Hold until the transcript is ready or failed (true = 60 s, or seconds up to 120). Long audio may need adn_wait_for_processing afterwards.'),
      }),
      annotations: { ...WRITE, title: 'Transcribe track' },
      handler: (args: any) =>
        client.createTrackVariant(args.track_id, {
          variant_type_id: 'transcribe',
          output_type_id: 'transcribe',
          ...(args.index ? { index: args.index } : {}),
          ...(args.language !== undefined ? { language: args.language } : {}),
          ...(args.diarize !== undefined ? { diarize: args.diarize } : {}),
          ...(args.replace !== undefined ? { replace: args.replace } : {}),
          ...(args.wait !== undefined ? { wait: args.wait } : {}),
        }),
    },
    {
      name: 'adn_reprocess_track',
      description:
        'Run a track\'s outputs again with the SAME settings in one job (POST /v1/track/:id/reprocess). With no output_indexes it reruns outputs that failed or were never produced (for example a preset added after the upload); with output_indexes it reruns exactly those. A ready track stays ready and playable; each output replaces its previous file only if it succeeds. Transcription reruns only when its index is named (it spends AI Credits). Use it for "the preview failed, try again". To change settings (a longer preview, another bitrate) use adn_change_track_output instead. Set wait to get the results in the same call.',
      inputSchema: z.object({
        track_id: z.string().uuid(),
        output_indexes: z
          .array(z.string().min(1))
          .min(1)
          .optional()
          .describe('Outputs to run again (e.g. ["preview"]). Omit to rerun failed or missing outputs.'),
        wait: z
          .union([z.boolean(), z.number().int().min(0).max(120)])
          .optional()
          .describe('Hold until the outputs are ready or failed (true = 60 s, or seconds up to 120).'),
      }),
      annotations: { ...WRITE, title: 'Reprocess track' },
      handler: (args: any) =>
        client.reprocessTrack(args.track_id, {
          ...(args.output_indexes ? { output_indexes: args.output_indexes } : {}),
          ...(args.wait !== undefined ? { wait: args.wait } : {}),
        }),
    },
    {
      name: 'adn_change_track_output',
      description:
        'Change one output of ONE track and regenerate it — the plain-language way to say "make this track\'s preview 65 seconds", "start the preview at 1:10 and end at 2:15", "use the chorus as the preview", or "re-encode the hq file at 192 kbps" (POST /v1/track/:id/output with replace). Only the settings you pass change; the rest (codec, bitrate, start) are kept. Works on an org preset\'s output (this track gets its own override; other tracks keep the preset) or on an output added to this track earlier. The track stays ready and playable, and the old file keeps serving until the new one succeeds. Waits up to 50 s by default and reports ready / failed / pending. Find the track with adn_find_resource and the output indexes with adn_get_processing. To undo an override use adn_remove_track_output.',
      inputSchema: z.object({
        track_id: z.string().uuid(),
        index: z.string().min(2).max(64).default('preview').describe('Output to change (default "preview").'),
        preview_seconds: z.number().min(1).optional().describe('New preview length in seconds.'),
        preview_start: z
          .union([z.number().min(0), z.string()])
          .optional()
          .describe('Exact preview start: seconds or "m:ss" (e.g. "1:10").'),
        preview_end: z
          .union([z.number().min(0), z.string()])
          .optional()
          .describe('Exact preview end: seconds or "m:ss". Without it the preview runs for preview_seconds (or its current length).'),
        preview_start_percent: z.number().min(0).max(100).optional().describe('Start the preview this far into the track (percent), instead of an exact time.'),
        preview_percent: z.number().min(1).max(100).optional().describe('Preview length as a percent of the track.'),
        codec: z.enum(['aac', 'mp3', 'ogg', 'opus']).optional(),
        bitrate: z.number().int().min(12).max(320).optional(),
        is_stereo: z.boolean().optional(),
        language: z.string().optional().describe('Transcript outputs: the audio\'s language.'),
        diarize: z.boolean().optional().describe('Transcript outputs: label speakers.'),
        wait: z
          .union([z.boolean(), z.number().int().min(0).max(120)])
          .default(50)
          .describe('Seconds to wait for the result (default 50; false to return at once).'),
      }),
      annotations: { ...WRITE, title: 'Change a track output' },
      handler: async (args: any) => {
        const start = parseTimeSeconds(args.preview_start);
        const end = parseTimeSeconds(args.preview_end);
        if (Number.isNaN(start) || Number.isNaN(end)) {
          return needsInput('BAD_TIME', 'preview_start and preview_end take seconds (70) or m:ss ("1:10").', {
            resource_ids: { track_id: args.track_id },
          });
        }
        const changes: Record<string, unknown> = {};
        if (args.preview_seconds !== undefined) changes.preview_seconds = args.preview_seconds;
        if (start !== undefined) changes.preview_start_seconds = start;
        if (end !== undefined) {
          if (start === undefined) {
            return needsInput('START_REQUIRED', 'Give preview_start together with preview_end (the exact window).', {
              resource_ids: { track_id: args.track_id },
            });
          }
          changes.preview_end_seconds = end;
        }
        for (const k of ['preview_start_percent', 'preview_percent', 'codec', 'bitrate', 'is_stereo', 'language', 'diarize']) {
          if (args[k] !== undefined) changes[k] = args[k];
        }
        if (Object.keys(changes).length === 0) {
          return needsInput('NOTHING_TO_CHANGE', 'Say what to change, e.g. preview_seconds 65, or preview_start "1:10" and preview_end "2:15". To run it again unchanged use adn_reprocess_track.', {
            resource_ids: { track_id: args.track_id },
          });
        }
        const res = await client.createTrackVariant(args.track_id, {
          index: String(args.index).toLowerCase(),
          replace: true,
          wait: args.wait,
          ...changes,
        });
        return outputToolResult(res, `Output "${String(args.index).toLowerCase()}"`);
      },
    },
    {
      name: 'adn_remove_track_output',
      description:
        'Remove an output that was added to ONE track or overridden on it (DELETE /v1/track/:id/output/:index). If it overrode an org preset (e.g. a custom preview), the track goes back to the preset\'s version, which is regenerated — "put the preview back to the default". If it was added only to this track (e.g. an extra mp3), the output and its file are removed. Org presets themselves are removed with adn_delete_output_preset.',
      inputSchema: z.object({
        track_id: z.string().uuid(),
        index: z.string().min(2).max(64).describe('The output index to remove (e.g. "preview").'),
        wait: z
          .union([z.boolean(), z.number().int().min(0).max(120)])
          .optional()
          .describe('When reverting to a preset, wait for its version to be regenerated.'),
      }),
      annotations: { ...DESTRUCTIVE, title: 'Remove a track output' },
      handler: async (args: any) => {
        const res: any = await client.removeTrackOutput(args.track_id, String(args.index).toLowerCase(), args.wait);
        if (res?.restored_output_preset_id) {
          return res.output ? outputToolResult(res, `Output "${res.index}" back to the preset version`) : structuredResult({
            status: 'pending',
            code: 'OUTPUT_RESTORING',
            message: `Removed this track's "${res.index}" override; the preset version is being regenerated (the override keeps serving until then).`,
            resource_ids: { track_id: res.track_id, job_id: res.job_id, output_preset_id: res.restored_output_preset_id },
          });
        }
        return structuredResult({
          status: 'success',
          code: 'OUTPUT_REMOVED',
          message: `Removed the "${res?.index}" output from this track.`,
          resource_ids: { track_id: res?.track_id },
        });
      },
    },
    {
      name: 'adn_get_transcript',
      description:
        'Get a track\'s transcript text and language, plus the state of its transcribe output(s) (pending / ready / failed) and the captions file index. The WebVTT captions file is delivered like any output: include its index in a play session to get a signed URL.',
      inputSchema: z.object({ track_id: z.string().uuid() }),
      annotations: { ...READ_ONLY, title: 'Get transcript' },
      handler: async (args: any) => {
        const [trackRes, processing]: any[] = await Promise.all([
          client.getTrack(args.track_id),
          client.getTrackProcessing(args.track_id),
        ]);
        const track = trackRes?.track ?? trackRes;
        const outputs = (processing?.outputs ?? processing?.processing?.outputs ?? []).filter(
          (o: any) => o.output_type_id === 'transcribe',
        );
        const text = track?.transcription ?? null;
        if (!text && outputs.length === 0) {
          return needsInput('NO_TRANSCRIPT', 'This track has no transcript and no transcription queued. Use adn_transcribe_track.', {
            resource_ids: { track_id: args.track_id },
          });
        }
        const pending = outputs.some((o: any) => o.state === 'pending');
        return structuredResult({
          status: text ? 'success' : pending ? 'pending' : 'terminal_error',
          code: text ? 'TRANSCRIPT_READY' : pending ? 'TRANSCRIPT_PENDING' : 'TRANSCRIPT_FAILED',
          message: text
            ? 'Transcript ready'
            : pending
              ? 'Transcription is still running; call again shortly or use adn_wait_for_processing.'
              : 'Transcription finished without text; check status_text on the output.',
          resource_ids: { track_id: args.track_id },
          transcription: text,
          transcription_language: track?.transcription_language ?? null,
          captions_outputs: outputs.map((o: any) => ({ index: o.index, state: o.state, status_text: o.status_text, file: `${o.index}.vtt` })),
        });
      },
    },
    {
      name: 'adn_setup_gated_playback',
      description:
        'Set up "preview for everyone, full version after login/purchase" for a track or collection. Checks that a preview preset and a full-quality preset exist, mints a preview-only Client-Side Player key (so the public page can never play the full file), and returns: (1) public-page player HTML, (2) server code (node, python, or php) that mints a full-version play session after YOUR app confirms the purchase, and (3) the player HTML for the paid page. AudioDN does not know who bought what — your app makes that check. If the preview preset is missing it returns needs_input with the exact adn_create_output_preset call to make first.',
      inputSchema: z
        .object({
          track_id: z.string().uuid().optional(),
          collection_id: z.string().uuid().optional(),
          preview_index: z.string().min(2).default('preview'),
          full_indexes: z
            .array(z.string().min(2))
            .min(1)
            .optional()
            .describe('Output indexes for the paid page, best first (default: the organization\'s transcode presets).'),
          server_language: z.enum(['node', 'python', 'php']).default('node'),
          mint_public_key: z
            .boolean()
            .default(true)
            .describe('Mint the preview-only player key now (returned once). false = return HTML with a placeholder.'),
          theme: z.enum(['auto', 'dark', 'light']).optional(),
          locale: z.enum(['en', 'fr', 'es', 'de']).optional(),
          accent_color: z.string().regex(/^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/).optional(),
        }),
      annotations: { ...WRITE, title: 'Set up preview + full gated playback' },
      handler: async (args: any) => {
        if (Boolean(args.track_id) === Boolean(args.collection_id)) {
          throw new Error('adn_setup_gated_playback: provide exactly one of track_id or collection_id.');
        }
        const scope: 'track' | 'collection' = args.track_id ? 'track' : 'collection';
        const resourceId: string = args.track_id ?? args.collection_id;
        const previewIndex = String(args.preview_index).toLowerCase();

        const presets = presetRows(await client.listVariants({ limit: 100 }));
        const preview = presets.find((p) => p.index === previewIndex);
        if (!preview) {
          return needsInput(
            'PREVIEW_PRESET_MISSING',
            `No output preset named "${previewIndex}". Create it first (this also processes existing tracks), wait for processing, then call this tool again.`,
            {
              next_call: {
                tool: 'adn_create_output_preset',
                args: {
                  output_type_id: 'preview',
                  index: previewIndex,
                  preview_seconds: 30,
                  apply_to_existing: true,
                  ...(args.collection_id ? { collection_id: args.collection_id } : {}),
                },
              },
              existing_presets: presets,
            },
          );
        }
        const full: string[] = args.full_indexes
          ? args.full_indexes.map((i: string) => i.toLowerCase())
          : presets.filter((p) => p.type === 'transcode').map((p) => p.index);
        const missing = full.filter((i) => !presets.some((p) => p.index === i));
        if (full.length === 0 || missing.length) {
          return needsInput(
            'FULL_PRESET_MISSING',
            full.length === 0
              ? 'The organization has no transcode preset to use for the full version.'
              : `Unknown output preset(s): ${missing.join(', ')}.`,
            { existing_presets: presets },
          );
        }

        let collectionId: string | undefined = args.collection_id;
        if (scope === 'track') {
          const t: any = await client.getTrack(resourceId);
          collectionId = (t?.track ?? t)?.collection_id;
        }

        let publicKey = 'PREVIEW_PLAYER_KEY';
        let keyMinted = false;
        if (args.mint_public_key) {
          const created: any = await client.createApiKey({
            title: `Preview player · ${scope} ${resourceId.slice(0, 8)}`,
            api_key_type_id: 'player',
            ...(collectionId ? { collection_id: collectionId } : {}),
            ...(scope === 'track' ? { track_id: resourceId } : {}),
            output_indexes: [previewIndex],
          });
          publicKey = created?.api_key;
          keyMinted = Boolean(publicKey);
        }

        const style = { theme: args.theme, locale: args.locale, accent_color: args.accent_color };
        const publicEmbed = keyMinted
          ? buildPlayerEmbed({ scope, id: resourceId, api_key: publicKey, outputs: previewIndex, ...style } as any).html
          : `<script type="module" src="https://unpkg.com/@audiodn/components@latest/dist/player.js"></script>\n<audiodn-player\n  scope="${scope}"\n  id="${resourceId}"\n  api-key="PREVIEW_PLAYER_KEY"\n  outputs="${previewIndex}"\n></audiodn-player>`;
        const paidEmbed = `<script type="module" src="https://unpkg.com/@audiodn/components@latest/dist/player.js"></script>\n<!-- Render only for buyers; PLAY_SESSION_ID comes from the server function below, minted per page view. -->\n<audiodn-player\n  scope="${scope}"\n  id="${resourceId}"\n  play-session-id="{{PLAY_SESSION_ID}}"${args.theme ? `\n  theme="${args.theme}"` : ''}${args.locale ? `\n  locale="${args.locale}"` : ''}\n></audiodn-player>`;

        return structuredResult({
          status: 'success',
          code: 'GATED_PLAYBACK_READY',
          message: 'Preview page and paid page are ready to paste.',
          resource_ids: { [`${scope}_id`]: resourceId, collection_id: collectionId ?? null },
          preview_index: previewIndex,
          full_indexes: full,
          public_page: {
            html: publicEmbed,
            player_key: keyMinted ? publicKey : null,
            note: keyMinted
              ? 'This player key can only play the preview output, even if someone copies it. It is shown once; store it in your page config.'
              : 'Mint a player key with adn_create_client_key (api_key_type_id "player", output_indexes ["' + previewIndex + '"]) and replace PREVIEW_PLAYER_KEY.',
          },
          server: {
            language: args.server_language,
            code: gatedServerSnippet({ language: args.server_language, scope, resourceId, fullIndexes: full }),
            env: 'ADN_API_KEY = an API Access key (dashboard → Settings → API Keys). Server-side only.',
          },
          paid_page: { html: paidEmbed },
          notes: [
            'Your app decides who has paid; AudioDN only enforces which outputs each key or session can play.',
            'Mint the full-version session on every paid page view (expires_in 3600 is a good default); do not cache or share it.',
            'Never put the API Access key, or a player key that allows full outputs, on a public page.',
            'Add is_downloadable to the session request (and a downloadable player key) if buyers should be able to download.',
          ],
        });
      },
    },
  ];
}
