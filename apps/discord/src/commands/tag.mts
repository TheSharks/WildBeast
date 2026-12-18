import { ApplyOptions } from '@sapphire/decorators'
import type { Command } from '@sapphire/framework'
import { CommandOptionsRunTypeEnum } from '@sapphire/framework'
import {
  applyLocalizedBuilder,
  applyNameLocalizedBuilder,
  resolveKey,
} from '@sapphire/plugin-i18next'
import type { Subcommand } from '@sapphire/plugin-subcommands'
import {
  ApplicationCommandType,
  ApplicationIntegrationType,
  AttachmentBuilder,
  escapeCodeBlock,
  InteractionContextType,
  MessageFlags,
  PermissionFlagsBits,
  type SlashCommandStringOption,
} from 'discord.js'
import {
  subjectFromInteraction,
  tierForSubject,
} from '../premium/interaction.mjs'
import { upsellForLimit } from '../premium/upsell.mjs'
import { AppSubcommand } from '../structures/command.mjs'
import { MAX_TAG_CONTENT_LENGTH, type Tag } from '../tags/model.mjs'
import { replyWithRenderedTag } from '../tags/render.mjs'
import {
  buildSaveTagModal,
  createTagAndReply,
  tagActor,
} from '../tags/save.mjs'
import { recordRepair } from '../telemetry/tag-metrics.mjs'
import { text } from '../utils/replies.mjs'

type Interaction = Subcommand.ChatInputCommandInteraction<'cached'>
const MAX_COMMAND_DESCRIPTION_LENGTH = 100
// Leaves room in a 2,000-character message for the count and the "more" tail.
const LIST_NAMES_LENGTH = 1_900

// Tags are guild-namespaced and promote to guild commands, so the command
// only exists where the bot is installed to the guild.
@ApplyOptions<Subcommand.Options>({
  runIn: [CommandOptionsRunTypeEnum.GuildAny],
  cooldownDelay: 3_000,
  subcommands: [
    { name: 'show', chatInputRun: 'chatInputShow' },
    { name: 'create', chatInputRun: 'chatInputCreate' },
    { name: 'edit', chatInputRun: 'chatInputEdit' },
    { name: 'delete', chatInputRun: 'chatInputDelete' },
    { name: 'list', chatInputRun: 'chatInputList' },
    { name: 'info', chatInputRun: 'chatInputInfo' },
    { name: 'raw', chatInputRun: 'chatInputRaw' },
    { name: 'promote', chatInputRun: 'chatInputPromote' },
    { name: 'demote', chatInputRun: 'chatInputDemote' },
  ],
})
export class TagCommand extends AppSubcommand {
  public override registerApplicationCommands(registry: Subcommand.Registry) {
    const nameOption = (
      option: SlashCommandStringOption,
      autocomplete = true,
    ) =>
      applyLocalizedBuilder(
        option,
        'commands/names:tagOptionName',
        'commands/descriptions:tagOptionName',
      )
        .setRequired(true)
        .setMinLength(1)
        .setMaxLength(32)
        .setAutocomplete(autocomplete)
    const contentOption = (option: SlashCommandStringOption) =>
      applyLocalizedBuilder(
        option,
        'commands/names:tagOptionContent',
        'commands/descriptions:tagOptionContent',
      )
        .setRequired(true)
        .setMaxLength(MAX_TAG_CONTENT_LENGTH)
    const sub = (name: string) =>
      [`commands/names:${name}`, `commands/descriptions:${name}`] as const

    registry.registerContextMenuCommand((builder) => {
      applyNameLocalizedBuilder(builder, 'commands/names:tagSaveMessage')
        .setType(ApplicationCommandType.Message)
        .setContexts(InteractionContextType.Guild)
        .setIntegrationTypes(ApplicationIntegrationType.GuildInstall)
    })
    registry.registerChatInputCommand((builder) => {
      applyLocalizedBuilder(builder, ...sub('tag'))
        .setContexts(InteractionContextType.Guild)
        .setIntegrationTypes(ApplicationIntegrationType.GuildInstall)
        .addSubcommand((s) =>
          applyLocalizedBuilder(s, ...sub('tagShow'))
            .addStringOption((option) => nameOption(option))
            .addStringOption((option) =>
              applyLocalizedBuilder(
                option,
                'commands/names:tagOptionArgs',
                'commands/descriptions:tagOptionArgs',
              ),
            ),
        )
        .addSubcommand((s) =>
          applyLocalizedBuilder(s, ...sub('tagCreate'))
            .addStringOption((option) => nameOption(option, false))
            .addStringOption(contentOption),
        )
        .addSubcommand((s) =>
          applyLocalizedBuilder(s, ...sub('tagEdit'))
            .addStringOption((option) => nameOption(option))
            .addStringOption(contentOption),
        )
        .addSubcommand((s) =>
          applyLocalizedBuilder(s, ...sub('tagDelete')).addStringOption(
            (option) => nameOption(option),
          ),
        )
        .addSubcommand((s) =>
          applyLocalizedBuilder(s, ...sub('tagList')).addUserOption((option) =>
            applyLocalizedBuilder(
              option,
              'commands/names:tagOptionAuthor',
              'commands/descriptions:tagOptionAuthor',
            ),
          ),
        )
        .addSubcommand((s) =>
          applyLocalizedBuilder(s, ...sub('tagInfo')).addStringOption(
            (option) => nameOption(option),
          ),
        )
        .addSubcommand((s) =>
          applyLocalizedBuilder(s, ...sub('tagRaw')).addStringOption((option) =>
            nameOption(option),
          ),
        )
        .addSubcommand((s) =>
          applyLocalizedBuilder(s, ...sub('tagPromote'))
            .addStringOption((option) => nameOption(option))
            .addStringOption((option) =>
              applyLocalizedBuilder(
                option,
                'commands/names:tagOptionDescription',
                'commands/descriptions:tagOptionDescription',
              ).setMaxLength(MAX_COMMAND_DESCRIPTION_LENGTH),
            ),
        )
        .addSubcommand((s) =>
          applyLocalizedBuilder(s, ...sub('tagDemote')).addStringOption(
            (option) => nameOption(option),
          ),
        )
    })
  }

  protected override async autocomplete(
    interaction: Command.AutocompleteInteraction,
  ) {
    if (!interaction.guildId) return interaction.respond([])
    try {
      const names = await this.container.app.tags.search(
        BigInt(interaction.guildId),
        interaction.options.getFocused(),
        // Demote only applies to promoted tags.
        interaction.options.getSubcommand(false) === 'demote',
      )
      return interaction.respond(names.map((name) => ({ name, value: name })))
    } catch (error) {
      this.container.logger.warn('Could not autocomplete tag names', error)
      return interaction.respond([])
    }
  }

  public async chatInputShow(interaction: Interaction) {
    const tag = await this.findTag(interaction)
    if (!tag) return this.replyNotFound(interaction)
    return replyWithRenderedTag(interaction, tag.content)
  }

  public async chatInputCreate(interaction: Interaction) {
    return createTagAndReply(
      this.container.app,
      interaction,
      interaction.options.getString('name', true),
      interaction.options.getString('content', true),
    )
  }

  /** "Save as tag": the message's text becomes a tag, after a form to name it. */
  protected override async contextMenu(
    interaction: Command.ContextMenuCommandInteraction,
  ) {
    if (
      !interaction.isMessageContextMenuCommand() ||
      !interaction.inCachedGuild()
    )
      return
    const content = interaction.targetMessage.content
    if (content.trim().length === 0) {
      return interaction.reply({
        content: await text(interaction, 'commands/tag:saveNoText'),
        flags: MessageFlags.Ephemeral,
      })
    }
    return interaction.showModal(await buildSaveTagModal(interaction, content))
  }

  public async chatInputEdit(interaction: Interaction) {
    const outcome = await this.container.app.tags.edit(
      tagActor(interaction),
      interaction.options.getString('name', true),
      interaction.options.getString('content', true),
    )
    switch (outcome.kind) {
      case 'tooLong':
        return this.reply(interaction, 'commands/tag:contentTooLong', {
          limit: MAX_TAG_CONTENT_LENGTH,
        })
      case 'notFound':
        return this.replyNotFound(interaction)
      case 'forbidden':
        return this.reply(interaction, 'commands/tag:notOwner')
      case 'updated':
        return this.reply(interaction, 'commands/tag:updated', {
          name: outcome.tag.name,
        })
    }
  }

  public async chatInputDelete(interaction: Interaction) {
    const outcome = await this.container.app.tags.remove(
      tagActor(interaction),
      interaction.options.getString('name', true),
    )
    switch (outcome.kind) {
      case 'notFound':
        return this.replyNotFound(interaction)
      case 'forbidden':
        return this.reply(interaction, 'commands/tag:notOwner')
      case 'deleted':
        // The command must not outlive its tag; the repair is durable so a
        // failure here is retried by the scheduled reconciliation.
        if (outcome.tag.commandId !== null)
          void this.repair(interaction.guildId).catch(() => undefined)
        return this.reply(interaction, 'commands/tag:deleted', {
          name: outcome.tag.name,
        })
    }
  }

  public async chatInputList(interaction: Interaction) {
    const author = interaction.options.getUser('author')
    const rows = await this.container.app.tags.list(
      BigInt(interaction.guildId),
      author ? BigInt(author.id) : undefined,
    )
    if (rows.length === 0)
      return this.reply(interaction, 'commands/tag:listEmpty')
    // Promoted tags display as their slash command.
    const names = rows.map((row) =>
      row.commandId !== null
        ? `\`/${row.name.toLowerCase()}\``
        : `\`${row.name}\``,
    )
    // Whole names only: a name cut in half would read as a different tag.
    let shown = 0
    let length = 0
    for (const name of names) {
      length += name.length + 2
      if (length > LIST_NAMES_LENGTH) break
      shown += 1
    }
    const more = names.length - shown
    return this.reply(
      interaction,
      more > 0 ? 'commands/tag:listMore' : 'commands/tag:list',
      {
        count: rows.length,
        names: names.slice(0, shown).join(', '),
        more,
      },
    )
  }

  public async chatInputInfo(interaction: Interaction) {
    const tag = await this.findTag(interaction)
    if (!tag) return this.replyNotFound(interaction)
    const info = await this.text(interaction, 'commands/tag:info', {
      name: tag.name,
      authorId: tag.authorId.toString(),
      length: tag.content.length,
    })
    const promoted =
      tag.commandId !== null
        ? await this.text(interaction, 'commands/tag:infoPromoted', {
            name: tag.name.toLowerCase(),
            promotedBy: tag.promotedBy?.toString(),
          })
        : ''
    return interaction.reply({
      content: info + promoted,
      allowedMentions: { parse: [] },
    })
  }

  public async chatInputRaw(interaction: Interaction) {
    const tag = await this.findTag(interaction)
    if (!tag) return this.replyNotFound(interaction)
    const content = `\`\`\`\n${escapeCodeBlock(tag.content)}\n\`\`\``
    // The fences and escapes can push a tag past the message limit, and tags
    // saved before the content limit can be longer still.
    if (content.length > MAX_TAG_CONTENT_LENGTH) {
      return interaction.reply({
        files: [
          new AttachmentBuilder(Buffer.from(tag.content), { name: 'tag.txt' }),
        ],
        flags: MessageFlags.Ephemeral,
      })
    }
    return interaction.reply({ content, flags: MessageFlags.Ephemeral })
  }

  public async chatInputPromote(interaction: Interaction) {
    const actor = tagActor(interaction)
    if (!actor.canManageGuild)
      return this.reply(interaction, 'commands/tag:promoteMissingPermission')
    // Registering the command can outlast Discord's three-second reply window.
    await interaction.deferReply({ flags: MessageFlags.Ephemeral })
    const tag = await this.findTag(interaction)
    if (!tag) return this.replyNotFound(interaction)
    const description =
      interaction.options.getString('description') ??
      (await this.text(interaction, 'commands/tag:defaultCommandDescription', {
        name: tag.name,
      }))
    const argsDescription = await this.text(
      interaction,
      'commands/descriptions:tagOptionArgs',
    )
    const command = tag.name.toLowerCase()
    const outcome = await this.container.app.tags.promote(
      actor,
      tag.name,
      description,
      argsDescription,
    )
    switch (outcome.kind) {
      case 'forbidden':
        return this.reply(interaction, 'commands/tag:promoteMissingPermission')
      case 'notFound':
        return this.replyNotFound(interaction)
      case 'invalidName':
        return this.reply(interaction, 'commands/tag:promoteInvalidName', {
          name: tag.name,
        })
      case 'reserved':
        return this.reply(interaction, 'commands/tag:promoteNameCollision', {
          name: tag.name,
        })
      case 'alreadyPromoted':
        return this.reply(interaction, 'commands/tag:alreadyPromoted', {
          name: tag.name,
        })
      case 'cleanupPending':
        return this.reply(interaction, 'commands/tag:promoteCleanupPending', {
          name: command,
        })
      case 'limit':
        return interaction.editReply({
          content: await this.text(
            interaction,
            'commands/tag:promoteLimitReached',
            { limit: outcome.limit },
          ),
          components: this.upsell(interaction, 'tags.maxPromotedPerGuild'),
        })
      case 'requested': {
        // Intent is durable; tell the user what Discord actually did.
        const error = await this.repairIntent(interaction.guildId, tag)
        if (error !== undefined) {
          return this.reply(interaction, 'commands/tag:promoteFailed', {
            name: command,
            error: error instanceof Error ? error.message : String(error),
          })
        }
        return this.reply(interaction, 'commands/tag:promoted', {
          name: tag.name,
          command,
        })
      }
    }
  }

  public async chatInputDemote(interaction: Interaction) {
    const actor = tagActor(interaction)
    if (!actor.canManageGuild)
      return this.reply(interaction, 'commands/tag:promoteMissingPermission')
    await interaction.deferReply({ flags: MessageFlags.Ephemeral })
    const tag = await this.findTag(interaction)
    if (!tag) return this.replyNotFound(interaction)
    const outcome = await this.container.app.tags.demote(actor, tag.name)
    const command = tag.name.toLowerCase()
    switch (outcome.kind) {
      case 'forbidden':
        return this.reply(interaction, 'commands/tag:promoteMissingPermission')
      case 'notFound':
        return this.replyNotFound(interaction)
      case 'notPromoted':
        return this.reply(interaction, 'commands/tag:notPromoted', {
          name: tag.name,
        })
      case 'requested': {
        const error = await this.repairIntent(interaction.guildId, tag)
        if (error !== undefined) {
          return this.reply(interaction, 'commands/tag:demoteFailed', {
            name: command,
            error: error instanceof Error ? error.message : String(error),
          })
        }
        return this.reply(interaction, 'commands/tag:demoted', {
          name: tag.name,
          command,
        })
      }
    }
  }

  private findTag(interaction: Interaction) {
    return this.container.app.tags.find(
      BigInt(interaction.guildId),
      interaction.options.getString('name', true),
    )
  }

  private async repair(guildId: string) {
    const result = await this.container.app.tagReconciler.reconcileGuild(
      BigInt(guildId),
      this.container.app.work.signal,
    )
    recordRepair(result, 'command')
    return result
  }

  /** Run the repair now and surface the failure for this tag's intent, if any. */
  private async repairIntent(guildId: string, tag: Tag): Promise<unknown> {
    try {
      const result = await this.repair(guildId)
      const intents = await this.container.app.tags.intentsFor(BigInt(guildId))
      const own = intents.find(
        (intent) =>
          intent.tagId === tag.id || intent.name === tag.name.toLowerCase(),
      )
      const failure = result.failures.find(
        (candidate) => candidate.intentId === own?.id,
      )
      return failure?.error
    } catch (error) {
      this.container.logger.warn(
        `Could not repair tag commands for guild ${guildId}`,
        error,
      )
      return error
    }
  }

  private upsell(
    interaction: Interaction,
    key: 'tags.maxPerGuild' | 'tags.maxPromotedPerGuild',
  ) {
    const subject = subjectFromInteraction(interaction)
    return upsellForLimit(
      this.container.app.config.premiumCatalog,
      key,
      tierForSubject(this.container.app.premium, subject, 'guild'),
      subject.guildId,
    )
  }

  private async text(
    interaction: Interaction,
    key: string,
    values?: Record<string, unknown>,
  ): Promise<string> {
    return (await resolveKey(interaction, key, values)) as string
  }

  private async reply(
    interaction: Interaction,
    key: string,
    values?: Record<string, unknown>,
  ) {
    const reply = {
      content: await this.text(interaction, key, values),
      allowedMentions: { parse: [] },
    }
    // Promote and demote defer first, which already made the reply ephemeral.
    return interaction.deferred
      ? interaction.editReply(reply)
      : interaction.reply({ ...reply, flags: MessageFlags.Ephemeral })
  }

  private async replyNotFound(interaction: Interaction) {
    const name = interaction.options.getString('name', true)
    const app = this.container.app
    const variant = await app.experiments.variant(
      'experiments.tags.notFoundReply',
      app.gates.flagContext(subjectFromInteraction(interaction), {
        command: this.name,
        subcommand: interaction.options.getSubcommand(false) ?? undefined,
      }),
    )
    const suggestion =
      variant === 'suggestion'
        ? await app.tags.suggest(BigInt(interaction.guildId), name)
        : undefined
    return this.reply(
      interaction,
      suggestion ? 'commands/tag:notFoundSuggestion' : 'commands/tag:notFound',
      { name, suggestion },
    )
  }
}
