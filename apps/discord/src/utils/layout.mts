import type { IconName } from '../emojis/catalog.mjs'
import { icon } from '../emojis/icon.mjs'

/** One labelled row of a card: the label in bold, then the value. */
export function field(
  label: string,
  value: string | number,
  iconName?: IconName,
): string {
  const row = `**${label}:** ${value}`
  return iconName ? `${icon(iconName)} ${row}` : row
}

/** Small grey text for metadata and attribution, joined by middle dots. */
export function footnote(
  ...parts: (string | false | null | undefined)[]
): string {
  return `-# ${parts.filter(Boolean).join(' · ')}`
}
