import { InteractionContextType } from 'discord.js'
import { expect, it } from 'vitest'
import { channelAllowsNsfw } from '../src/integrations/booru.mjs'

const channel = (nsfw: boolean) => ({
  isDMBased: () => false,
  isThread: () => false,
  nsfw,
})

it.each([
  ['a DM with the bot', InteractionContextType.BotDM, null, true],
  ['a group DM', InteractionContextType.PrivateChannel, null, false],
  ['a server the bot is not in', InteractionContextType.Guild, null, false],
  [
    'an age-restricted channel',
    InteractionContextType.Guild,
    channel(true),
    true,
  ],
  ['any other channel', InteractionContextType.Guild, channel(false), false],
])('NSFW content is allowed in %s: %s', (_place, context, cached, allowed) => {
  expect(channelAllowsNsfw({ context, channel: cached } as never)).toBe(allowed)
})
