/**
 * The icons the bot uses as custom emojis. Each is a Tabler outline icon
 * (MIT, see `icons/LICENSE`) drawn in one grey, and is uploaded to the
 * application as `wb_<tabler name>`. `fallback` is the Unicode emoji shown
 * until the upload exists.
 *
 * This file has no imports, so `scripts/generate-emojis.mjs` can load it.
 * After changing an icon here, run `pnpm --filter @thesharks/discord emojis`.
 */
export const ICONS = {
  // Buttons
  previous: { tabler: 'chevron-left', fallback: '◀️' },
  next: { tabler: 'chevron-right', fallback: '▶️' },
  random: { tabler: 'arrows-shuffle', fallback: '🔀' },
  close: { tabler: 'x', fallback: '✖️' },
  refresh: { tabler: 'refresh', fallback: '🔄' },
  // Verdicts and counts
  correct: { tabler: 'circle-check', fallback: '✅' },
  incorrect: { tabler: 'circle-x', fallback: '❌' },
  upvote: { tabler: 'thumb-up', fallback: '👍' },
  downvote: { tabler: 'thumb-down', fallback: '👎' },
  favorite: { tabler: 'star', fallback: '⭐' },
  // Fun
  coin: { tabler: 'coin', fallback: '🪙' },
  rock: { tabler: 'hand-grab', fallback: '🪨' },
  paper: { tabler: 'hand-stop', fallback: '📄' },
  scissors: { tabler: 'hand-two-fingers', fallback: '✂️' },
  reminder: { tabler: 'alarm', fallback: '⏰' },
  // Weather
  clear: { tabler: 'sun', fallback: '☀️' },
  mainlyClear: { tabler: 'sun-low', fallback: '🌤️' },
  partlyCloudy: { tabler: 'haze', fallback: '⛅' },
  overcast: { tabler: 'cloud', fallback: '☁️' },
  fog: { tabler: 'cloud-fog', fallback: '🌫️' },
  rain: { tabler: 'cloud-rain', fallback: '🌧️' },
  snow: { tabler: 'cloud-snow', fallback: '🌨️' },
  heavySnow: { tabler: 'snowflake', fallback: '❄️' },
  thunderstorm: { tabler: 'cloud-storm', fallback: '⛈️' },
  temperature: { tabler: 'temperature', fallback: '🌡️' },
  // Info cards
  created: { tabler: 'calendar', fallback: '📅' },
  joined: { tabler: 'door-enter', fallback: '🚪' },
  nickname: { tabler: 'tag', fallback: '🏷️' },
  roles: { tabler: 'shield', fallback: '🛡️' },
  bot: { tabler: 'robot', fallback: '🤖' },
  owner: { tabler: 'crown', fallback: '👑' },
  members: { tabler: 'users', fallback: '👥' },
  channels: { tabler: 'hash', fallback: '#️⃣' },
  emojis: { tabler: 'mood-smile', fallback: '🙂' },
  boosts: { tabler: 'rocket', fallback: '🚀' },
  color: { tabler: 'palette', fallback: '🎨' },
  position: { tabler: 'arrows-sort', fallback: '↕️' },
  hoisted: { tabler: 'layout-list', fallback: '📋' },
  mentionable: { tabler: 'at', fallback: '📣' },
  managed: { tabler: 'plug', fallback: '🔌' },
} as const satisfies Record<string, { tabler: string; fallback: string }>

export type IconName = keyof typeof ICONS

/**
 * One grey for every theme: at least 3:1 against Discord's light, dark and
 * black backgrounds, the contrast WCAG asks of graphical objects.
 */
export const ICON_COLOR = '#80848e'
/** Discord shows emojis at up to 48 pixels; this leaves room for high-density screens. */
export const ICON_SIZE = 128
/** Sets the bot's emojis apart from others the application owns. */
export const EMOJI_PREFIX = 'wb_'

/** The application emoji name for a Tabler icon: `wb_chevron_left`. */
export function emojiName(tabler: string): string {
  return `${EMOJI_PREFIX}${tabler.replaceAll('-', '_')}`
}
