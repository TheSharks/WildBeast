/** Shorten text to `limit` characters, ending in an ellipsis when cut. */
export function clip(text: string, limit: number): string {
  return text.length > limit ? `${text.slice(0, limit - 1)}…` : text
}

/**
 * Display text between a translation's single backticks. Backslashes are
 * literal inside code spans, so replace backticks with a lookalike grave accent.
 */
export function inlineCodeText(text: string): string {
  return text.replaceAll('`', 'ˋ')
}

/** The language part of a Discord locale: `pt` for `pt-BR`. */
export function languageOf(locale: string): string {
  return locale.split('-')[0].toLowerCase()
}
