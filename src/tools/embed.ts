import { z } from 'zod';
import { organizationIdFromApiKey } from '../api-key.js';
import { LOCAL_READ_ONLY, type ToolDef } from './types.js';

/**
 * Offline embed composers for @audiodn/components (0.7.0+). No network, no
 * API key needed: agents mint credentials with live tools, then call these to
 * assemble paste-ready HTML. Attribute names mirror the components' Lit
 * @property declarations; keep them in sync with components/src/*.ts.
 */

const DEFAULT_SIZE = 'regular' as const;
const DEFAULT_PIN = 'latest';

export const COMPONENT_LOCALES = ['en', 'fr', 'es', 'de'] as const;

/**
 * The theming variables agents reach for most. Every `--adn-*` custom property
 * the components read is accepted in css_vars; these are documented in the
 * web-components guide with what they change.
 */
export const COMMON_CSS_VARS = [
  '--adn-color-accent',
  '--adn-color-accent-rgb',
  '--adn-color-accent-alt',
  '--adn-bg',
  '--adn-bg-light',
  '--adn-color-font',
  '--adn-color-font-muted',
  '--adn-color-highlight',
  '--adn-border-color',
  '--adn-main-border',
  '--adn-radius',
  '--adn-padding',
  '--adn-gap',
  '--adn-box-shadow',
  '--adn-font-family',
  '--adn-playbutton-color',
  '--adn-playbutton-progress-color',
  '--adn-waveform-color-playhead',
] as const;

const themeSchema = z.enum(['auto', 'dark', 'light']);
const cdnSchema = z.enum(['unpkg', 'jsdelivr']);
const hexColor = z
  .string()
  .regex(/^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/, 'Use a hex color such as #e94560');

const sharedOptions = {
  theme: themeSchema
    .optional()
    .describe('Color scheme: auto (follows the visitor\'s system, default), dark, or light.'),
  locale: z
    .enum(COMPONENT_LOCALES)
    .optional()
    .describe('UI language: en (default), fr, es, or de. Match the page language when it is one of these.'),
  accent_color: hexColor
    .optional()
    .describe('Brand/accent color as hex (e.g. "#e94560"). Player: sets --adn-color-accent and --adn-color-accent-rgb. Uploader/recorder: the accent-color attribute.'),
  css_vars: z
    .record(z.string().regex(/^--adn-[a-z0-9-]+$/, 'Only --adn-* custom properties'), z.string().min(1).max(200))
    .optional()
    .describe(`Extra --adn-* CSS custom properties, emitted as an inline style (e.g. {"--adn-radius": "12px", "--adn-bg": "#111"}). Common: ${COMMON_CSS_VARS.join(', ')}. See adn_get_guide topic "web-components" for what each one changes.`),
  element_id: z
    .string()
    .regex(/^[A-Za-z][\w-]*$/)
    .optional()
    .describe('Optional id attribute, useful for listening to events or styling from page CSS.'),
  cdn: cdnSchema.optional().describe('CDN for the component script (default unpkg).'),
  pin: z
    .string()
    .min(1)
    .optional()
    .describe('Package version pin (default "latest"; 0.7.0 or later is required for the outputs attribute). Prefer a concrete version such as "0.7.0" in production.'),
};

/** The player's id attribute holds the track/collection id, so it takes no element_id. */
function playerShared() {
  const { element_id: _omit, ...rest } = sharedOptions;
  return rest;
}

const outputsSchema = z
  .union([z.string().min(1), z.array(z.string().min(1)).min(1)])
  .describe('Output preset indexes in priority order (e.g. "hq,lq" or ["preview"]). The first is played by default; listeners can switch to the others in the settings menu. Only outputs the key/session allows are playable.');

const playerInputSchema = z.object({
  scope: z.enum(['collection', 'track']),
  id: z.string().min(1).describe('Track or collection UUID matching scope.'),
  api_key: z
    .string()
    .min(1)
    .optional()
    .describe('Scoped Client-Side Player key (from adn_create_client_key). Never a server API Access key. Provide exactly one of api_key or play_session_id.'),
  play_session_id: z
    .string()
    .uuid()
    .optional()
    .describe('Server-minted play session ID (adn_create_play_session or your backend). Provide exactly one of api_key or play_session_id.'),
  outputs: outputsSchema.optional(),
  variants: z
    .union([z.string().min(1), z.array(z.string().min(1)).min(1)])
    .optional()
    .describe('Deprecated alias for outputs.'),
  size: z
    .enum(['x-small', 'small', 'regular'])
    .optional()
    .describe('Size of the default layout: regular (default, full layout), small, or x-small.'),
  layout: z
    .enum(['default', 'inline'])
    .optional()
    .describe('default = full player; inline = compact play/pause button with a progress ring and no track info. Emitted as the component\'s variant attribute.'),
  height: z
    .union([z.string().min(1), z.number()])
    .optional()
    .describe('Inline layout only: button height in px (minimum 24, default 56).'),
  autoplay: z.boolean().optional(),
  volume: z.number().min(0).max(1).optional(),
  downloadable: z
    .boolean()
    .optional()
    .describe('Show download UI. Works only when the key/session allows downloads (adn_create_client_key with is_downloadable).'),
  ...playerShared(),
});

const uploadAuth = {
  api_key: z
    .string()
    .min(1)
    .optional()
    .describe('Scoped Client-Side Uploader key (adn_create_client_key api_key_type_id "uploader"). Never a server API Access key. Provide exactly one of api_key or upload_session_id.'),
  upload_session_id: z
    .string()
    .uuid()
    .optional()
    .describe('Server-minted upload session ID (adn_create_upload_session). Provide exactly one of api_key or upload_session_id.'),
  collection_id: z
    .string()
    .uuid()
    .optional()
    .describe('Collection new uploads go into (api_key mode). Omit to use the key\'s collection or the organization default.'),
  disabled: z.boolean().optional(),
};

const uploaderInputSchema = z.object({
  ...uploadAuth,
  limit: z.number().int().min(1).optional().describe('Maximum number of files per session.'),
  ...sharedOptions,
});

const recorderInputSchema = z.object({
  ...uploadAuth,
  layout: z
    .enum(['panel', 'regular', 'inline'])
    .optional()
    .describe('panel (default), regular, or inline (compact button with a live voice-level ring). Emitted as the component\'s variant attribute.'),
  height: z.number().int().min(24).optional().describe('Inline layout only: button height in px.'),
  max_duration: z.number().int().min(1).optional().describe('Maximum recording length in seconds.'),
  countdown: z.number().int().min(0).optional().describe('Seconds of countdown before recording starts.'),
  auto_hide: z.boolean().optional().describe('Hide the recorder after a successful upload.'),
  codec: z.enum(['opus', 'aac']).optional().describe('Recording codec (default opus where the browser supports it).'),
  bitrate: z.number().int().min(12).max(320).optional().describe('Recording bitrate in kbps.'),
  stereo: z.boolean().optional(),
  ...sharedOptions,
});

type PlayerInput = z.infer<typeof playerInputSchema>;
type UploaderInput = z.infer<typeof uploaderInputSchema>;
type RecorderInput = z.infer<typeof recorderInputSchema>;
type SharedInput = Pick<UploaderInput, 'theme' | 'locale' | 'accent_color' | 'css_vars' | 'element_id' | 'cdn' | 'pin'>;

export function normalizeOutputs(value: string | string[] | undefined): string | undefined {
  if (value == null) return undefined;
  const list = Array.isArray(value) ? value : value.split(',');
  const joined = list.map((v) => v.trim()).filter(Boolean).join(',');
  return joined || undefined;
}

function scriptSrc(component: string, cdn: 'unpkg' | 'jsdelivr', pin: string): string {
  const version = pin.startsWith('@') ? pin.slice(1) : pin;
  if (cdn === 'jsdelivr') {
    return `https://cdn.jsdelivr.net/npm/@audiodn/components@${version}/dist/${component}.js`;
  }
  return `https://unpkg.com/@audiodn/components@${version}/dist/${component}.js`;
}

function escapeAttr(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

export function hexToRgbTriplet(hex: string): string {
  let h = hex.replace('#', '');
  if (h.length === 3) h = h.split('').map((c) => c + c).join('');
  const n = parseInt(h, 16);
  return `${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}`;
}

function checkKey(tool: string, apiKey: string | undefined) {
  if (!apiKey) return;
  try {
    organizationIdFromApiKey(apiKey);
  } catch (err) {
    throw new Error(`${tool}: invalid api_key — ${err instanceof Error ? err.message : String(err)}`);
  }
}

function styleFrom(vars: Record<string, string>): string | undefined {
  const entries = Object.entries(vars);
  if (entries.length === 0) return undefined;
  for (const [, value] of entries) {
    if (/[;{}<>]/.test(value)) throw new Error(`css_vars values cannot contain ; { } < or > (got "${value}")`);
  }
  return entries.map(([k, v]) => `${k}: ${v}`).join('; ');
}

function render(tag: string, component: string, attributes: Record<string, string>, shared: SharedInput) {
  const cdn = shared.cdn ?? 'unpkg';
  const pin = shared.pin ?? DEFAULT_PIN;
  const attrLines = Object.entries(attributes).map(([name, value]) =>
    value === '' ? `  ${name}` : `  ${name}="${escapeAttr(value)}"`,
  );
  const script = `<script type="module" src="${scriptSrc(component, cdn, pin)}"></script>`;
  const element = `<${tag}\n${attrLines.join('\n')}\n></${tag}>`;
  return { html: `${script}\n${element}`, element, script, attributes, package: '@audiodn/components', cdn, pin };
}

function applyShared(attributes: Record<string, string>, shared: SharedInput, extraVars: Record<string, string> = {}) {
  if (shared.element_id) attributes.id = shared.element_id;
  if (shared.theme) attributes.theme = shared.theme;
  if (shared.locale) attributes.locale = shared.locale;
  const style = styleFrom({ ...extraVars, ...(shared.css_vars ?? {}) });
  if (style) attributes.style = style;
}

export function buildPlayerEmbed(args: PlayerInput) {
  const tool = 'adn_build_player_embed';
  if (Boolean(args.api_key) === Boolean(args.play_session_id)) {
    throw new Error(`${tool} requires exactly one of api_key (Client-Side Player key) or play_session_id.`);
  }
  checkKey(tool, args.api_key);

  const layout = args.layout ?? 'default';
  const size = args.size ?? DEFAULT_SIZE;
  const outputs = normalizeOutputs(args.outputs) ?? normalizeOutputs(args.variants);
  const height = args.height == null ? undefined : String(args.height);
  if (layout !== 'inline' && height != null) {
    throw new Error(`${tool}: height applies only when layout is "inline".`);
  }
  if (args.api_key && !outputs) {
    throw new Error(`${tool}: api_key embeds need outputs (e.g. "hq" or "preview"); list the organization's presets with adn_list_output_presets.`);
  }

  const attributes: Record<string, string> = { scope: args.scope, id: args.id };
  if (args.api_key) attributes['api-key'] = args.api_key;
  else if (args.play_session_id) attributes['play-session-id'] = args.play_session_id;
  if (outputs) attributes.outputs = outputs;
  if (layout === 'inline') {
    attributes.variant = 'inline';
    if (height) attributes.height = height;
  } else if (size !== DEFAULT_SIZE) {
    attributes.size = size;
  }
  if (args.autoplay === true) attributes.autoplay = '';
  if (args.volume != null) attributes.volume = String(args.volume);
  if (args.downloadable === true) attributes.downloadable = '';

  const accentVars: Record<string, string> = args.accent_color
    ? { '--adn-color-accent': args.accent_color, '--adn-color-accent-rgb': hexToRgbTriplet(args.accent_color) }
    : {};
  applyShared(attributes, args, accentVars);

  const notes = [
    'Browser embeds use a scoped Client-Side Player key (adn_create_client_key, api_key_type_id "player"), never a server API Access key.',
    'Set exactly one credential: api-key or play-session-id — never both, and never a signed delivery URL.',
    'Audio plays once processing is ready — check with adn_get_processing / adn_wait_for_processing.',
    'outputs needs @audiodn/components 0.7.0 or later. Remove any old variants attribute: when both are set, variants wins.',
    'Without accent_color the player uses the track/collection player color (adn_update_track or adn_update_organization player_color).',
  ];
  if (layout === 'inline') notes.push('The inline layout shows no title or cover — show them yourself next to the button.');
  if (args.play_session_id) notes.push('A play-session-id embed does not refresh itself: your server should mint a fresh session per page view (sessions expire, max 24h).');

  return { status: 'success' as const, component: 'player', ...render('audiodn-player', 'player', attributes, args), notes };
}

function buildUploadEmbed(kind: 'uploader' | 'recorder', args: UploaderInput | RecorderInput) {
  const tool = `adn_build_${kind}_embed`;
  if (Boolean(args.api_key) === Boolean(args.upload_session_id)) {
    throw new Error(`${tool} requires exactly one of api_key (Client-Side Uploader key) or upload_session_id.`);
  }
  checkKey(tool, args.api_key);
  const attributes: Record<string, string> = {};
  if (args.api_key) attributes['api-key'] = args.api_key;
  else if (args.upload_session_id) attributes['upload-session-id'] = args.upload_session_id;
  if (args.collection_id) attributes['collection-id'] = args.collection_id;
  if (args.accent_color) attributes['accent-color'] = args.accent_color;
  if (args.disabled === true) attributes.disabled = '';

  if (kind === 'uploader') {
    const a = args as UploaderInput;
    if (a.limit != null) attributes.limit = String(a.limit);
  } else {
    const a = args as RecorderInput;
    if (a.layout && a.layout !== 'panel') attributes.variant = a.layout;
    if (a.height != null) {
      if (a.layout !== 'inline') throw new Error(`${tool}: height applies only when layout is "inline".`);
      attributes.height = String(a.height);
    }
    if (a.max_duration != null) attributes['max-duration'] = String(a.max_duration);
    if (a.countdown != null) attributes.countdown = String(a.countdown);
    if (a.auto_hide === true) attributes['auto-hide'] = '';
    if (a.codec) attributes.codec = a.codec;
    if (a.bitrate != null) attributes.bitrate = String(a.bitrate);
    if (a.stereo === true) attributes.stereo = '';
  }
  applyShared(attributes, args);

  const tag = kind === 'uploader' ? 'audiodn-uploader' : 'audiodn-recorder';
  const events =
    kind === 'uploader'
      ? 'files-selected, file-uploaded ({ file, trackId }), session-error'
      : 'recording-started, recording-stopped, recording-discarded, upload-progress, file-uploaded ({ trackId }), session-error';
  const notes = [
    'Browser embeds use a scoped Client-Side Uploader key (adn_create_client_key, api_key_type_id "uploader") or a server-minted upload_session_id, never a server API Access key.',
    `Listen for events on the element: ${events}. Save the trackId from file-uploaded in your app.`,
    'New tracks are processed with the organization\'s output presets; wait for readiness (adn_wait_for_processing) before playing them.',
  ];
  if (args.upload_session_id) notes.push('Upload sessions expire; mint one per visitor/page view on your server.');
  return { status: 'success' as const, component: kind, ...render(tag, kind, attributes, args), notes };
}

export function createEmbedTools(): ToolDef[] {
  return [
    {
      name: 'adn_build_player_embed',
      description:
        'Compose paste-ready <audiodn-player> HTML for a track or collection, with colors, theme, language, layout, and --adn-* CSS overrides. Offline — mints nothing. Flow: find the resource (adn_find_resource), mint a scoped Client-Side Player key (adn_create_client_key, api_key_type_id "player", output_indexes limited to what this page may play), then call this. Or pass a server-minted play_session_id (e.g. for full versions behind a login or purchase — see adn_get_guide topic "gated-playback"). Never pass a server API Access key.',
      inputSchema: playerInputSchema,
      annotations: { ...LOCAL_READ_ONLY, title: 'Build player embed' },
      handler: (args: any) => buildPlayerEmbed(args as PlayerInput),
    },
    {
      name: 'adn_build_uploader_embed',
      description:
        'Compose paste-ready <audiodn-uploader> HTML so site visitors can upload audio files into your AudioDN library (drag-and-drop, progress, per-file results). Offline — mints nothing. Use a scoped Client-Side Uploader key (adn_create_client_key, api_key_type_id "uploader", optionally limited to one collection) or a server-minted upload_session_id. Supports theme, language, accent color, and --adn-* CSS overrides.',
      inputSchema: uploaderInputSchema,
      annotations: { ...LOCAL_READ_ONLY, title: 'Build uploader embed' },
      handler: (args: any) => buildUploadEmbed('uploader', args as UploaderInput),
    },
    {
      name: 'adn_build_recorder_embed',
      description:
        'Compose paste-ready <audiodn-recorder> HTML so site visitors can record their voice in the browser and upload it to AudioDN (voice notes, auditions, voicemail). Offline — mints nothing. Use a scoped Client-Side Uploader key or a server-minted upload_session_id. Supports panel/regular/inline layouts, max duration, countdown, codec, theme, language, accent color, and --adn-* CSS overrides.',
      inputSchema: recorderInputSchema,
      annotations: { ...LOCAL_READ_ONLY, title: 'Build recorder embed' },
      handler: (args: any) => buildUploadEmbed('recorder', args as RecorderInput),
    },
  ];
}
