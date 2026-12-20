# Web components

Package: `@audiodn/components` (0.8.0+; `outputs` needs 0.7.0+) on unpkg / jsDelivr:
`https://unpkg.com/@audiodn/components@latest/dist/{player,uploader,recorder,waveform}.js`
(pin a version such as `@0.7.0` in production). Canonical docs:
https://audiodelivery.net/docs/components/player

Build paste-ready HTML with the offline tools **`adn_build_player_embed`**,
**`adn_build_uploader_embed`**, and **`adn_build_recorder_embed`**. They take
`theme`, `locale`, `accent_color`, and `css_vars` and emit only real attributes.

Every component takes **exactly one** credential, and never an API Access key:

- **`api-key`**: a scoped Client-Side key (Player for the player, Uploader for
  uploader/recorder) from `adn_create_client_key`. The component creates its own
  sessions. Limit a player key with `output_indexes` (e.g. `["preview"]`) so a
  public page can never play more than you intend.
- **`play-session-id` / `upload-session-id`**: minted on your server with the
  API Access key. Short-lived; the browser holds no key. Use this for
  per-user access (e.g. full versions after purchase; topic `gated-playback`).

## `<audiodn-player>`

| Attribute | Values | Notes |
| --- | --- | --- |
| `api-key` / `play-session-id` | — | exactly one |
| `scope` | `track` \| `collection` | |
| `id` | uuid | track or collection id matching scope |
| `outputs` | `hq,lq` | output preset indexes, first = default; listeners can switch in the settings menu. `variants` / `output-indexes` are deprecated aliases (if `variants` is set it wins, so remove it). |
| `variant` | `default` \| `inline` | layout. inline = play/pause button with a progress ring, no title or cover |
| `size` | `regular` (default) \| `small` \| `x-small` | default layout only |
| `height` | px (min 24, default 56) | inline layout only |
| `theme` | `auto` (default) \| `dark` \| `light` | |
| `locale` | `en` \| `fr` \| `es` \| `de` | UI language |
| `volume` | 0–1 | |
| `autoplay`, `downloadable` | boolean | downloads also need a downloadable key or session |
| `session-ttl` | seconds | api-key mode session length; refreshed automatically |
| `waveform-variant` | `vertical` \| `reflection` \| `wavy` | |
| `waveform-height`, `waveform-line-width`, `waveform-gap`, `waveform-scale-strength` | numbers | |
| `waveform-line-color` | color | |

Events on the element (bubble, cross shadow DOM; 0.8.0+): `adn-play`,
`adn-pause`, `adn-ended`, `adn-timeupdate` (≤ every 250 ms),
`adn-track-change` (adds `title`), `adn-output-selected`. Each `detail` is
`{ trackId, output, isPreview, currentTime, duration }` (duration is the clip
length for previews). Also `adn-session-refreshed`, `adn-session-expired`.

```js
player.addEventListener('adn-ended', (e) => {
  if (e.detail.isPreview) showBuyButton(e.detail.trackId) // preview → purchase prompt
})
```

Without overrides, the accent color comes from the track/collection/organization
`player_color` (set it with `adn_update_track` / `adn_update_collection` /
`adn_update_organization`), with light and dark variants derived automatically.

## `<audiodn-uploader>`

`api-key` or `upload-session-id`, `collection-id`, `accent-color` (hex),
`theme`, `locale`, `disabled`, `limit` (max files).
Events: `files-selected`, `upload-progress` (`{ file, trackId, progress,
loaded, total }`, 0.8.0+), `file-uploaded` (`detail: { file, trackId }`; bytes
are stored, processing has not finished), `session-error`,
`adn-session-refreshed`, `adn-session-expired`.

## `<audiodn-recorder>`

`api-key` or `upload-session-id`, `collection-id`, `accent-color`, `theme`,
`locale`, `disabled`, `variant` (`panel` default \| `regular` \| `inline` with a
live voice-level ring), `height` (inline), `max-duration` (s), `countdown` (s),
`auto-hide`, `codec` (`opus` \| `aac`), `bitrate` (kbps), `stereo`.
Events: `recording-started`, `recording-stopped`, `recording-discarded`,
`upload-progress`, `file-uploaded`, `session-error`, `adn-session-*`.

## `<audiodn-waveform>`

Standalone waveform. Set the JS property `levels` (the track's `levels` array
from a play session). Attributes: `height`, `line-color`, `line-width`, `gap`,
`variant` (`vertical` \| `reflection` \| `wavy`), `scale-strength`,
`reflection-angle`, `reflection-size`, `reflection-opacity`, `highlight-from`,
`highlight-width`, `min`, `max`, `duration`, `progress`, `locale`.

## Theming

Set `--adn-*` custom properties on the element (inline `style`, which the embed
tools emit from `css_vars`, or page CSS such as `audiodn-player { … }`). They
cross the shadow DOM. Core variables:

| Variable | Changes |
| --- | --- |
| `--adn-color-accent` | buttons, progress, highlights (set `--adn-color-accent-rgb` to the same color as `r, g, b` for translucent tints; `accent_color` does both) |
| `--adn-color-accent-alt` | icon/text color drawn on top of the accent |
| `--adn-bg`, `--adn-bg-light` | panel background, raised surfaces |
| `--adn-color-font`, `--adn-color-font-muted` | main and secondary text |
| `--adn-color-highlight` | hover / active rows |
| `--adn-border-color`, `--adn-main-border` | border color; full border shorthand (e.g. `none`) |
| `--adn-radius`, `--adn-padding`, `--adn-gap` | corner radius, inner spacing, spacing between parts |
| `--adn-box-shadow` | outer shadow |
| `--adn-font-family` | font (defaults to the page font) |
| `--adn-text-small`, `--adn-text-regular`, `--adn-text-large` | type scale |
| `--adn-icon-size`, `--adn-loader-size`, `--adn-animation-speed` | icons, spinner, motion |
| `--adn-color-error` | error states |

Per-part variables (all prefixed `--adn-`; full generated list:
https://unpkg.com/@audiodn/components@latest/REFERENCE.md):

- **coverart-**: bg, bg-placeholder, border, box-shadow, color-font, color-placeholder, filter, height, padding, radius, size, transform, transition, width
- **playbutton-**: bg, bg-error, border, box-shadow, color, color-error, height, padding, radius, size, touch, transform, transition, width, width-icon; inline ring: progress-color, progress-track, progress-width, progress-width-hover, progress-gap, progress-hover-grow, progress-boundary, progress-unavailable, progress-dot-border
- **playtime-**: bg, border, box-shadow, color-font, color-font-elapsed, color-font-separator, font-size, gap, height, padding, radius, width
- **progress-**: bg, border, border-slider, border-thumb, box-shadow, color-highlight, color-slider, color-thumb, height, padding, padding-input, radius, radius-slider, radius-thumb, size-thumb, size-thumb-hover, transition-thumb, width
- **settingsmenu-**: bg, bg-popover, bg-toggle, border, border-popover, box-shadow, box-shadow-popover, color-check, color-highlight, color-icon, color-item, font-size, min-touch, min-width-popover, padding, padding-item, padding-popover, radius, radius-item, radius-popover, size-width
- **tracklist-** (collections): bg, border, box-shadow, color-font, color-highlight, color-highlight-indicator, color-number, color-number-active, color-slider, color-thumb, gap, gap-number, max-height, padding, padding-item, radius, radius-thumb, size-highlight, transition, width-number, width-scrollbar
- **tracktitle-**: bg, border, box-shadow, color-fg, color-fg-subtitle, font-size, font-size-subtitle, gap, padding, radius, width
- **volumecontrol-**: bg, border, border-slider, border-thumb, box-shadow, color-highlight, color-icon, color-slider-bg, color-thumb, gap, height-slider, padding, padding-slider, radius, radius-slider, radius-thumb, size-icon, size-thumb, size-thumb-hover, transition-thumb, width
- **waveform-**: bg, border, color-playhead, padding, playhead-width, radius (line color is the `waveform-line-color` attribute)
- **notification-**: bg-error, bg-info, bg-success, bg-warning, box-shadow, font-size, gap, padding, radius
- **layout**: row-controls, row-info, row-progress, inline-padding, volume-max-width; fine-tuning: color-accent-light, color-accent-dark (tints derived from the accent), color-error-light, animation-speed-short, loader-thickness, height-slider, width-slider, width-highlight, thumb-size, thumb-size-hover

### Recipes

Brand color on a light site:

```html
<audiodn-player … theme="light" style="--adn-color-accent: #e94560; --adn-color-accent-rgb: 233, 69, 96"></audiodn-player>
```

Dark, flat, rounded card:

```css
audiodn-player {
  --adn-bg: #111; --adn-bg-light: #1c1c1c;
  --adn-color-font: #eee; --adn-color-font-muted: #999;
  --adn-main-border: none; --adn-radius: 16px; --adn-box-shadow: 0 8px 30px #0006;
}
```

Match the site's font and spacing: `--adn-font-family: inherit; --adn-padding: 1rem; --adn-gap: 0.75rem`.

Square cover, no shadow: `--adn-coverart-radius: 0; --adn-coverart-box-shadow: none`.
