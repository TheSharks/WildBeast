import {
  ContainerBuilder,
  type Interaction,
  MessageFlags,
  SectionBuilder,
  TextDisplayBuilder,
  ThumbnailBuilder,
} from 'discord.js'
import { fetchJsonIfFound } from '../utils/http.mjs'
import { field, footnote } from '../utils/layout.mjs'
import { text } from '../utils/replies.mjs'

interface Named {
  name: string
}

export interface Pokemon {
  id: number
  name: string
  /** Decimeters. */
  height: number
  /** Hectograms. */
  weight: number
  types: { type: Named }[]
  abilities: { is_hidden: boolean; ability: Named }[]
  stats: { base_stat: number; stat: Named }[]
  sprites: {
    front_default: string | null
    other?: { 'official-artwork'?: { front_default: string | null } }
  }
  species: Named
}

export interface PokemonSpecies {
  names: { name: string; language: Named }[]
  genera: { genus: string; language: Named }[]
  flavor_text_entries: { flavor_text: string; language: Named }[]
}

const API = 'https://pokeapi.co/api/v2'

/** PokéAPI names are lowercase with hyphens: `mr-mime`, `tapu-koko`. */
function slug(query: string): string {
  return query
    .trim()
    .toLowerCase()
    .replace(/[.'’:]/g, '')
    .replace(/\s+/g, '-')
}

/** A Pokémon by name or National Pokédex number. */
export async function findPokemon(query: string): Promise<Pokemon | undefined> {
  const name = slug(query)
  if (name.length === 0) return undefined
  return fetchJsonIfFound<Pokemon>(`${API}/pokemon/${encodeURIComponent(name)}`)
}

export async function fetchSpecies(
  pokemon: Pokemon,
): Promise<PokemonSpecies | undefined> {
  return fetchJsonIfFound<PokemonSpecies>(
    `${API}/pokemon-species/${encodeURIComponent(pokemon.species.name)}`,
  )
}

/** `lightning-rod` reads as `Lightning Rod`. */
function titled(name: string): string {
  return name
    .split('-')
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ')
}

const english = <T extends { language: Named }>(items: T[]) =>
  items.find((item) => item.language.name === 'en')

export async function buildPokemonMessage(
  interaction: Interaction,
  pokemon: Pokemon,
  species: PokemonSpecies | undefined,
) {
  const label = (key: string) => text(interaction, `commands/pokemon:${key}`)
  const stat = (name: string) =>
    pokemon.stats.find((entry) => entry.stat.name === name)?.base_stat ?? 0
  const name = (species && english(species.names)?.name) ?? titled(pokemon.name)
  const genus = species && english(species.genera)?.genus
  const flavor = species && english(species.flavor_text_entries)?.flavor_text
  const abilities = pokemon.abilities.map(({ ability, is_hidden }) =>
    is_hidden ? `*${titled(ability.name)}*` : titled(ability.name),
  )

  const body = [
    new TextDisplayBuilder().setContent(
      [
        `## #${String(pokemon.id).padStart(4, '0')} ${name}`,
        ...(genus ? [`-# ${genus}`] : []),
      ].join('\n'),
    ),
    new TextDisplayBuilder().setContent(
      [
        field(
          await label('types'),
          pokemon.types.map(({ type }) => titled(type.name)).join(', '),
        ),
        field(await label('abilities'), abilities.join(', ')),
        field(await label('height'), `${(pokemon.height / 10).toFixed(1)} m`),
        field(await label('weight'), `${(pokemon.weight / 10).toFixed(1)} kg`),
        field(
          await label('stats'),
          await text(interaction, 'commands/pokemon:statsValue', {
            hp: stat('hp'),
            attack: stat('attack'),
            defense: stat('defense'),
            specialAttack: stat('special-attack'),
            specialDefense: stat('special-defense'),
            speed: stat('speed'),
          }),
        ),
      ].join('\n'),
    ),
  ]
  const artwork =
    pokemon.sprites.other?.['official-artwork']?.front_default ??
    pokemon.sprites.front_default
  const container = new ContainerBuilder()
  if (artwork) {
    container.addSectionComponents(
      new SectionBuilder()
        .addTextDisplayComponents(...body)
        .setThumbnailAccessory(new ThumbnailBuilder().setURL(artwork)),
    )
  } else container.addTextDisplayComponents(...body)
  if (flavor) {
    container.addTextDisplayComponents(
      // Game text is hard-wrapped with newlines and form feeds.
      new TextDisplayBuilder().setContent(flavor.replace(/\s+/g, ' ')),
    )
  }
  container.addTextDisplayComponents(
    new TextDisplayBuilder().setContent(
      footnote(
        await text(interaction, 'commands/fun:poweredBy', {
          service: 'PokéAPI',
        }),
      ),
    ),
  )
  return {
    components: [container],
    flags: MessageFlags.IsComponentsV2 as const,
    allowedMentions: { parse: [] },
  }
}
