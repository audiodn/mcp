# Output types

An **output preset** (previously called a variant) is a reusable configuration
that defines what AudioDN generates from an upload. An **output** is the result
of applying a preset to a track (a stored file and/or related data).

AudioDN supports seven output types:

1. **Transcoded Version** (`transcode`) — codec / bitrate / channel / metadata
   settings. Delivery `index` values like `hq` and `lq` are transcode outputs.
2. **Preview Clip** (`preview`) — a clipped preview with its own transcode options.
3. **Audio Analysis** (`levels`) — waveform sample metrics. A default 320-sample
   waveform is generated for free.
4. **Waveform Video** (`waveform_video`) — an animated MP4 with optional embedded
   audio.
5. **Waveform Image** (`waveform_image`) — a static PNG waveform.
6. **Original Upload** (`original`) — the preserved source file.
7. **Cover Image** (`cover`) — embedded cover extraction plus color palette /
   `player_color` theming.

Two related concepts:

- **`output_type_id`** (legacy: `variant_type_id`) — the recipe type (one of the
  seven above).
- **delivery / output `index`** — the per-organization name used in play sessions
  and signed URLs (e.g. `hq`, `lq`, `preview`, `waveform`). This is org-configured,
  not a global enum. Use `adn_list_output_presets` (GET `/v1/output_preset`) to
  see presets on your organization.

API surface note: `transcode`, `preview`, and `transcribe` can be added to one
track through the REST API (`POST /v1/track/{track_id}/output`; legacy alias
`POST /v1/track/{track_id}/variant`). The other types are produced automatically
during processing or configured in the dashboard.

## Adding or changing outputs on one track

After a track is uploaded you can add an output to just that track, or change
one it already has:

- **Add**: `POST /v1/track/{track_id}/output` with `output_type_id` and an
  index the track does not have yet (e.g. a `transcribe` output, or an extra
  `mp3_320` transcode).
- **Change**: send an index the track already has with `"replace": true`, e.g.
  `{"index": "preview", "replace": true, "preview_seconds": 65}`. Only the
  fields you send change; the codec, bitrate, and start are kept. Changing an
  org preset's output gives this track its own override; other tracks keep the
  preset. MCP: `adn_change_track_output`.
- **Exact preview window** (one track only): `preview_start_seconds` and
  `preview_end_seconds` (or `preview_start_seconds` + `preview_seconds`), e.g.
  the section an artist picked in an editor.
- **Undo**: `DELETE /v1/track/{track_id}/output/{index}` removes the override and
  regenerates the preset's version (MCP: `adn_remove_track_output`).
- **Wait for the result**: `"wait": true` (60 s) or a number of seconds (max 120)
  holds the request until `output.state` is `ready` or `failed`.

These run as separate output jobs: the track stays `ready` and playable, the old
file keeps serving until the new one succeeds (same delivery path; the CDN copy
is refreshed), and a failure leaves the old file in place. Results arrive on the
Track File webhook, not the Track Processing webhook.
