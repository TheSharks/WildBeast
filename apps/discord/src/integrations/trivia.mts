import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ContainerBuilder,
  type Interaction,
  MessageFlags,
  TextDisplayBuilder,
} from 'discord.js'
import { fetchJson } from '../utils/http.mjs'
import { text } from '../utils/replies.mjs'

export const TRIVIA_CUSTOM_ID_PREFIX = 'trivia:'
export const TRIVIA_DIFFICULTIES = ['easy', 'medium', 'hard'] as const
export type TriviaDifficulty = (typeof TRIVIA_DIFFICULTIES)[number]

/** Open Trivia Database categories; the names are the source's own. */
export const TRIVIA_CATEGORIES: ReadonlyMap<number, string> = new Map([
  [9, 'General Knowledge'],
  [10, 'Books'],
  [11, 'Film'],
  [12, 'Music'],
  [13, 'Musicals & Theatres'],
  [14, 'Television'],
  [15, 'Video Games'],
  [16, 'Board Games'],
  [17, 'Science & Nature'],
  [18, 'Computers'],
  [19, 'Mathematics'],
  [20, 'Mythology'],
  [21, 'Sports'],
  [22, 'Geography'],
  [23, 'History'],
  [24, 'Politics'],
  [25, 'Art'],
  [26, 'Celebrities'],
  [27, 'Animals'],
  [28, 'Vehicles'],
  [29, 'Comics'],
  [30, 'Gadgets'],
  [31, 'Anime & Manga'],
  [32, 'Cartoons & Animations'],
])

export interface TriviaQuestion {
  category: string
  difficulty: string
  question: string
  correct: string
  incorrect: string[]
}

interface TriviaResponse {
  response_code: number
  results: {
    category: string
    difficulty: string
    question: string
    correct_answer: string
    incorrect_answers: string[]
  }[]
}

/**
 * The source allows one request per address every five seconds, so each
 * request fetches a batch and later questions come from memory.
 */
const BATCH_SIZE = 20
const pools = new Map<string, TriviaQuestion[]>()
const refills = new Map<string, Promise<void>>()

async function refill(
  key: string,
  category: number | null,
  difficulty: TriviaDifficulty | null,
): Promise<void> {
  const url = new URL('https://opentdb.com/api.php')
  url.searchParams.set('amount', String(BATCH_SIZE))
  url.searchParams.set('type', 'multiple')
  url.searchParams.set('encode', 'url3986')
  if (category !== null) url.searchParams.set('category', String(category))
  if (difficulty !== null) url.searchParams.set('difficulty', difficulty)
  const { results } = await fetchJson<TriviaResponse>(url.href)
  const decode = decodeURIComponent
  pools.set(
    key,
    results.map((result) => ({
      category: decode(result.category),
      difficulty: decode(result.difficulty),
      question: decode(result.question),
      correct: decode(result.correct_answer),
      incorrect: result.incorrect_answers.map(decode),
    })),
  )
}

/** One question, or undefined when the source has none or is rate limiting. */
export async function takeQuestion(
  category: number | null,
  difficulty: TriviaDifficulty | null,
): Promise<TriviaQuestion | undefined> {
  const key = `${category ?? ''}:${difficulty ?? ''}`
  if ((pools.get(key)?.length ?? 0) === 0) {
    // Concurrent callers share one request instead of tripping the limit.
    let pending = refills.get(key)
    if (!pending) {
      pending = refill(key, category, difficulty).finally(() =>
        refills.delete(key),
      )
      refills.set(key, pending)
    }
    await pending.catch(() => undefined)
  }
  return pools.get(key)?.pop()
}

function shuffled<T>(items: T[]): T[] {
  const result = [...items]
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[result[i], result[j]] = [result[j], result[i]]
  }
  return result
}

/**
 * The question with one button per answer. A button's custom id says
 * whether it is the right one, so any worker can judge a click.
 */
export async function buildTriviaMessage(
  interaction: Interaction,
  question: TriviaQuestion,
) {
  const answers = shuffled([question.correct, ...question.incorrect])
  const container = new ContainerBuilder()
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent(`### ${question.question}`),
      new TextDisplayBuilder().setContent(
        `-# ${question.category} · ${question.difficulty} · ${await text(
          interaction,
          'commands/fun:poweredBy',
          { service: 'opentdb.com' },
        )}`,
      ),
    )
    .addActionRowComponents(
      new ActionRowBuilder<ButtonBuilder>().addComponents(
        answers.map((answer, index) =>
          new ButtonBuilder()
            .setCustomId(
              `${TRIVIA_CUSTOM_ID_PREFIX}${index}:${answer === question.correct ? 1 : 0}`,
            )
            .setStyle(ButtonStyle.Secondary)
            // A button label holds at most 80 characters.
            .setLabel(answer.length > 80 ? `${answer.slice(0, 79)}…` : answer),
        ),
      ),
    )
  return {
    components: [container],
    flags: MessageFlags.IsComponentsV2 as const,
    allowedMentions: { parse: [] },
  }
}
