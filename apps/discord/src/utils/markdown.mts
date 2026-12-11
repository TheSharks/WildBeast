/** Shorten text to `limit` characters, ending in an ellipsis when cut. */
export function clip(text: string, limit: number): string {
  return text.length > limit ? `${text.slice(0, limit - 1)}…` : text
}

/** The language part of a Discord locale: `pt` for `pt-BR`. */
export function languageOf(locale: string): string {
  return locale.split('-')[0].toLowerCase()
}
