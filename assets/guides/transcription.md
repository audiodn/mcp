# Transcription and captions

A `transcribe` output turns speech into text. It produces:

- a **WebVTT captions file** (`{index}.vtt`, default index `transcript`), delivered
  like any output (include the index in a play session to get a signed URL);
- the plain-text **`track.transcription`** (speaker-labeled paragraphs when
  `diarize` is on) and **`track.transcription_language`**.

It spends **AI Credits** (`adn_get_ai_credits`, `adn_get_ai_credit_rates`); a
402 means the balance is too low (`adn_create_ai_credits_topup` returns a
payment URL).

## One track

`adn_transcribe_track { track_id, language?, diarize? }` →
`adn_wait_for_processing { target: "track_output", track_id, output_index: "transcript" }` →
`adn_get_transcript { track_id }`.

`language` pins the spoken language (`en`, `en-US`, `es`, `es-419`, `fr`,
`fr-CA`, `de`, `it`, `pt`, `pt-BR`, `nl`, `ja`, `ko`, `zh`, `hi`, `ar`, `ru`, `pl`,
`sv`, `da`, `no`, `fi`, `tr`, `uk`, `id`, `th`, `vi`, `ms`, `he`, `cs`, `el`, `hu`,
`ro`, `sk`, `bg`, `hr`, `ca`, …). Leave it empty (or `auto`) to auto-detect. The
language of the user's request does not matter, only the audio's.

## Every upload

`adn_apply_output_preset_category` with category `podcasting` or `audiobooks`
seeds a `transcript` preset with the other recommended outputs (other
categories, including `voice_messages`, do not include transcription). Organization-wide
transcription is gated by AI Credits; if it does not appear, enable it in the
dashboard (Output presets). With `apply_to_existing`, the category's other
presets are applied to existing tracks, but the transcript preset is not (that
would spend AI Credits on the whole library); transcribe older tracks one at a
time with `adn_transcribe_track`.

## Uses

Captions for players (`<track kind="captions">` with the signed VTT URL in a
custom player), searchable episode pages, show notes, accessibility.
