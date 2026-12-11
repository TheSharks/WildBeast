import type { Client } from 'discord.js'
import type { AppEmoji, EmojiStore } from '../emojis/service.mjs'

/** Application emojis through discord.js. */
export class DiscordAppEmojis implements EmojiStore {
  public constructor(private readonly client: () => Client<true>) {}

  public async list(): Promise<AppEmoji[]> {
    const emojis = await this.client().application.emojis.fetch()
    return emojis.map((emoji) => ({ id: emoji.id, name: emoji.name }))
  }

  public async create(name: string, image: Buffer): Promise<AppEmoji> {
    const emoji = await this.client().application.emojis.create({
      name,
      attachment: image,
    })
    return { id: emoji.id, name: emoji.name }
  }
}
