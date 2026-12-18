import { readFile } from 'node:fs/promises'
import { IntlMessageFormat } from 'intl-messageformat'
import { describe, expect, it } from 'vitest'
import { inlineCodeText } from '../src/utils/markdown.mjs'

const messages: Record<string, string> = JSON.parse(
  await readFile(
    new URL('../src/languages/en-US/commands/common.json', import.meta.url),
    'utf8',
  ),
)
const noResultsFor = new IntlMessageFormat(messages.noResultsFor, 'en-US')

describe('queries displayed in inline code', () => {
  it.each([
    'a`**bold**',
    'a\\`[click](https://example.com)',
    '`',
    '```code```',
    '``first`second``',
  ])('keeps %j inside the translated code span', (query) => {
    const message = noResultsFor.format({ query: inlineCodeText(query) })

    // Only the translation can supply code delimiters; user input cannot
    // close the span and activate the Markdown that follows it.
    expect(message).toMatch(/^[^`]*`[^`]*`$/)
  })

  it('preserves backslashes and other punctuation as literal code content', () => {
    const query = "C:\\cats\\dogs **bold** {name} O'Brien"

    expect(noResultsFor.format({ query: inlineCodeText(query) })).toBe(
      `No results found for \`${query}\``,
    )
  })
})
