import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ContainerBuilder,
  type Interaction,
  MessageFlags,
  TextDisplayBuilder,
} from 'discord.js'
import { fetchJsonIfFound } from '../utils/http.mjs'
import { footnote } from '../utils/layout.mjs'
import { clip } from '../utils/markdown.mjs'
import { text } from '../utils/replies.mjs'

const MAX_MEANINGS = 3
const MAX_DEFINITIONS = 3
const MAX_DEFINITION_LENGTH = 300

export interface DictionaryEntry {
  word: string
  phonetic?: string
  phonetics?: { text?: string }[]
  meanings: {
    partOfSpeech: string
    definitions: { definition: string; example?: string }[]
  }[]
  sourceUrls?: string[]
}

/** Entries for an English word; an empty list when the dictionary has none. */
export async function fetchEntries(word: string): Promise<DictionaryEntry[]> {
  return (
    (await fetchJsonIfFound<DictionaryEntry[]>(
      `https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(word)}`,
    )) ?? []
  )
}

export async function buildDictionaryMessage(
  interaction: Interaction,
  entry: DictionaryEntry,
) {
  const phonetic =
    entry.phonetic ?? entry.phonetics?.find((item) => item.text)?.text
  const container = new ContainerBuilder().addTextDisplayComponents(
    new TextDisplayBuilder().setContent(
      [`## ${entry.word}`, ...(phonetic ? [`-# ${phonetic}`] : [])].join('\n'),
    ),
    ...entry.meanings
      .slice(0, MAX_MEANINGS)
      .map((meaning) =>
        new TextDisplayBuilder().setContent(
          [
            `**${meaning.partOfSpeech}**`,
            ...meaning.definitions
              .slice(0, MAX_DEFINITIONS)
              .flatMap((definition, index) => [
                `${index + 1}. ${clip(definition.definition, MAX_DEFINITION_LENGTH)}`,
                ...(definition.example
                  ? [`  *${clip(definition.example, MAX_DEFINITION_LENGTH)}*`]
                  : []),
              ]),
          ].join('\n'),
        ),
      ),
    new TextDisplayBuilder().setContent(
      footnote(
        await text(interaction, 'commands/fun:poweredBy', {
          service: 'dictionaryapi.dev',
        }),
      ),
    ),
  )
  const source = entry.sourceUrls?.[0]
  if (source) {
    container.addActionRowComponents(
      new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder()
          .setStyle(ButtonStyle.Link)
          .setLabel(await text(interaction, 'commands/fun:open'))
          .setURL(source),
      ),
    )
  }
  return {
    components: [container],
    flags: MessageFlags.IsComponentsV2 as const,
    allowedMentions: { parse: [] },
  }
}
