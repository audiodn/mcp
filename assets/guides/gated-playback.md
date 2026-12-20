# Gated playback: preview for everyone, full version for buyers

Use this when someone says "put the preview on this page, and once people log in
and buy the track, put the full version on that page" (or: members-only audio,
paid podcast episodes, course lessons, beat stores, sample packs).

**AudioDN does not know who bought what.** Your app checks that. AudioDN enforces
which outputs each key or session can play, so the public page can never reach
the full file, even if someone copies its key.

Fastest path: **`adn_setup_gated_playback`** (track_id or collection_id). It
checks the presets, mints a preview-only key, and returns the public page HTML,
server code (node, python, or php), and the paid page HTML. The steps it
automates:

## 1. A preview output preset

`adn_list_output_presets`. If there is no `preview` preset:

```
adn_create_output_preset {
  "output_type_id": "preview", "index": "preview",
  "preview_seconds": 30, "preview_start_percent": 25,
  "apply_to_existing": true
}
```

Shortcut: `adn_apply_output_preset_category { "category_id": "ecommerce", "apply_to_existing": true }`
adds playback outputs plus a 30-second `preview` preset in one call and
processes the existing library with them.

`apply_to_existing` also processes tracks already uploaded (confirm with the
user on large libraries; pass `collection_id` to limit it). New uploads get the
preview automatically. Wait with `adn_wait_for_processing` (target
`track_output`, output_index `preview`).

Preview options: `preview_type` `seconds` (default) or `percent`;
`preview_seconds` (default 60); `preview_start_percent` (where the clip starts,
default 25); codec/bitrate like any transcode.

## 2. Public page: preview-only key

```
adn_create_client_key {
  "title": "Store preview", "api_key_type_id": "player",
  "collection_id": "…", "output_indexes": ["preview"]
}
```

Then `adn_build_player_embed` with that key and `outputs: "preview"`. Play
sessions made with this key can only contain the preview output.

## 3. Paid page: server-minted session

After your own login/purchase check, the server calls (with the API Access key,
never in the browser):

```
POST https://api.audiodelivery.net/v1/play_session/track
Authorization: Bearer $ADN_API_KEY
{ "track_id": "…", "output_indexes": ["hq"], "expires_in": 3600 }
```

and renders `<audiodn-player scope="track" id="…" play-session-id="…">`. Mint a
new session on each page view. For a collection, use
`/v1/play_session/collection` with `collection_id`. Add `"is_downloadable": true`
(and use a key that allows downloads) if buyers may download.

## Variations

- **Logged-in members, no purchase**: same server step, the check is "is signed in".
- **Preview and full on the same page**: render the preview player for everyone
  and swap in the session player for buyers.
- **Mobile apps**: the app asks your server for the session id after purchase.
- **Never** ship an API Access key, or a player key without `output_indexes`, to
  a public page: it can play every output.
