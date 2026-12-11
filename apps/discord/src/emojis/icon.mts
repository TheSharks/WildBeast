import { container } from '@sapphire/framework'
import type { IconName } from './catalog.mjs'
import type { ButtonIcon } from './service.mjs'

/** An icon as message text: a custom emoji, or its Unicode fallback. */
export function icon(name: IconName): string {
  return container.app.emojis.text(name)
}

/** An icon for `ButtonBuilder.setEmoji`. */
export function buttonIcon(name: IconName): ButtonIcon {
  return container.app.emojis.button(name)
}
