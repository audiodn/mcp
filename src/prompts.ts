/**
 * MCP prompts: ready-made starting points for the most common requests.
 * Hosts show them as slash commands / quick actions. Each renders one user
 * message that names the tools to use, so the agent takes the same path as
 * the intent map in SERVER_INSTRUCTIONS.
 */

export interface PromptArg {
  name: string;
  description: string;
  required?: boolean;
}

export interface PromptDef {
  name: string;
  title: string;
  description: string;
  args: PromptArg[];
  render: (args: Record<string, string | undefined>) => string;
}

const LANGUAGE_ARG: PromptArg = {
  name: 'language',
  description: 'Language for replies and the embedded UI: en, fr, es, or de (default: the language of the conversation).',
};

function languageLine(lang?: string): string {
  return lang ? `\nReply in "${lang}" and pass locale "${lang}" to the embed builders if it is en, fr, es, or de.` : '';
}

function target(a: Record<string, string | undefined>): string {
  return a.resource ? `"${a.resource}"` : 'the track or collection I name (ask me if unclear)';
}

export const PROMPTS: PromptDef[] = [
  {
    name: 'preview-then-full',
    title: 'Preview publicly, full version after purchase',
    description:
      'Public page plays a short preview; logged-in buyers get the full version. Sets up the preset, keys, embeds, and server code.',
    args: [
      { name: 'resource', description: 'Track or collection name or id.' },
      { name: 'server_language', description: 'node, python, or php (default node).' },
      LANGUAGE_ARG,
    ],
    render: (a) =>
      `I sell audio on my site. Put a preview of ${target(a)} on the public page, and once people log in and buy it, play the full version on the paid page.

1. Resolve it with adn_find_resource.
2. Call adn_setup_gated_playback (server_language ${a.server_language || 'node'}). If it returns PREVIEW_PRESET_MISSING, make the suggested adn_create_output_preset call (confirm apply_to_existing with me if the library is large), wait with adn_wait_for_processing, and call it again.
3. Give me the public HTML, the server code with where to put my purchase check, and the paid-page HTML, and explain in two sentences why the preview key cannot play the full file.${languageLine(a.language)}`,
  },
  {
    name: 'add-player',
    title: 'Add a player to my site',
    description: 'Paste-ready player for a track or collection, matched to the site\'s colors.',
    args: [
      { name: 'resource', description: 'Track or collection name or id.' },
      { name: 'accent_color', description: 'Brand color as hex, e.g. #e94560.' },
      { name: 'theme', description: 'auto, dark, or light.' },
      LANGUAGE_ARG,
    ],
    render: (a) =>
      `Add an AudioDN player for ${target(a)} to my website.

Use adn_find_resource, then adn_create_client_key (api_key_type_id "player", scoped to it, output_indexes from adn_list_output_presets), then adn_build_player_embed${a.accent_color ? ` with accent_color ${a.accent_color}` : ''}${a.theme ? ` and theme ${a.theme}` : ''}. Read adn_get_guide "web-components" and suggest two or three --adn-* variables that would help it match my site.${languageLine(a.language)}`,
  },
  {
    name: 'collect-uploads',
    title: 'Let visitors upload or record audio',
    description: 'Uploader or in-browser recorder that drops files into a collection.',
    args: [
      { name: 'collection', description: 'Collection name or id to receive files.' },
      { name: 'mode', description: 'upload, record, or both (default upload).' },
      LANGUAGE_ARG,
    ],
    render: (a) =>
      `Let visitors to my site ${a.mode === 'record' ? 'record' : a.mode === 'both' ? 'upload or record' : 'upload'} audio into ${a.collection ? `the collection "${a.collection}"` : 'a collection (create one if I do not name it)'}.

Resolve or create the collection, mint a scoped uploader key with adn_create_client_key (api_key_type_id "uploader"), then use adn_build_uploader_embed and/or adn_build_recorder_embed. Tell me which event fires when a file is stored and that processing finishes later (webhooks guide).${languageLine(a.language)}`,
  },
  {
    name: 'output-presets',
    title: 'Set up formats and previews',
    description: 'Review the organization\'s output presets and add formats, previews, or transcription.',
    args: [
      { name: 'goal', description: 'What you need, e.g. "a 30-second preview" or "mp3 for downloads".' },
      LANGUAGE_ARG,
    ],
    render: (a) =>
      `${a.goal ? `I need ${a.goal}.` : 'Help me set up the right output formats.'}

Show me the current presets (adn_list_output_presets) in a short table, propose changes, and after I agree create them with adn_create_output_preset. Ask whether existing tracks should be processed too (apply_to_existing) and tell me how many tracks that affects.${languageLine(a.language)}`,
  },
  {
    name: 'transcribe',
    title: 'Transcribe audio',
    description: 'Transcript text plus WebVTT captions for a track.',
    args: [
      { name: 'resource', description: 'Track name or id.' },
      { name: 'spoken_language', description: 'Language spoken in the audio (optional; auto-detected).' },
      LANGUAGE_ARG,
    ],
    render: (a) =>
      `Transcribe ${target(a)}${a.spoken_language ? ` (spoken language: ${a.spoken_language})` : ''}.

Check adn_get_ai_credits first, then adn_transcribe_track, adn_wait_for_processing (track_output, output_index "transcript"), and adn_get_transcript. Show the first paragraph and tell me how to show captions in the player.${languageLine(a.language)}`,
  },
  {
    name: 'usage-report',
    title: 'Usage and listening report',
    description: 'Plays, delivery, storage, and costs for a period.',
    args: [
      { name: 'period', description: 'e.g. "last 30 days" or "this month" (default last 30 days).' },
      LANGUAGE_ARG,
    ],
    render: (a) =>
      `Give me a usage report for ${a.period || 'the last 30 days'}.

Use adn_get_plays (play sessions), adn_get_delivery (requests and bandwidth by output), adn_get_usage (storage, processing, cost), and adn_get_subscription (plan and trial). Lead with three numbers, then a short table of the top collections, and say which metric each figure comes from.${languageLine(a.language)}`,
  },
];

export function getPrompt(name: string, args: Record<string, string | undefined> = {}) {
  const p = PROMPTS.find((x) => x.name === name);
  if (!p) return null;
  return {
    description: p.description,
    messages: [{ role: 'user' as const, content: { type: 'text' as const, text: p.render(args) } }],
  };
}
