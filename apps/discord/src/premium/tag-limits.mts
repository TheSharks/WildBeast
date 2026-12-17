import { ErrorCode } from '@openfeature/server-sdk'
import type { BackgroundTagLimit } from '../tags/reconciler.mjs'
import type { TagActor, TagLimits } from '../tags/service.mjs'
import { clampLimitOverride, getLimit, type LimitKey } from './limits.mjs'
import type { Tier } from './model.mjs'
import type { PremiumService } from './service.mjs'

export interface TagLimitFlags {
  /** `value` is `fallback` when there is no override or it could not be read. */
  evaluate(
    key: LimitKey,
    fallback: number,
    context: { guildId: bigint; userId?: bigint; tier: Tier },
  ): Promise<{ value: unknown; errorCode?: ErrorCode }>
}

/** The registry is shared data; flag I/O and entitlement policy are injected. */
export class PremiumTagLimits implements TagLimits {
  public constructor(
    private readonly premium: PremiumService,
    private readonly flags?: TagLimitFlags,
    private readonly onInvalidOverride?: (
      key: LimitKey,
      raw: unknown,
      fallback: number,
    ) => void,
  ) {}

  public async forActor(actor: TagActor, kind: 'tags' | 'promotions') {
    const tier = this.premium.forInteraction(
      actor.grants,
      'guild',
      actor.guildId,
    )
    const key =
      kind === 'tags' ? 'tags.maxPerGuild' : 'tags.maxPromotedPerGuild'
    const fallback = getLimit(key, tier)
    const override = await this.flags?.evaluate(key, fallback, {
      guildId: actor.guildId,
      userId: actor.userId,
      tier,
    })
    return this.clamp(key, override?.value, fallback)
  }

  public async forBackground(guildId: bigint): Promise<BackgroundTagLimit> {
    const decision = await this.premium.forBackground('guild', guildId)
    const fallback = getLimit('tags.maxPromotedPerGuild', decision.tier)
    const override = await this.flags?.evaluate(
      'tags.maxPromotedPerGuild',
      fallback,
      { guildId, tier: decision.tier },
    )
    // A missing flag means no override. Any other error leaves the cap
    // unknown: the fallback may sit below an override the service holds.
    const evaluated =
      override?.errorCode === undefined ||
      override.errorCode === ErrorCode.FLAG_NOT_FOUND
    return {
      cap: this.clamp('tags.maxPromotedPerGuild', override?.value, fallback),
      mayRevoke: decision.mayRevoke && evaluated,
      validUntil: decision.validUntil,
    }
  }

  private clamp(key: LimitKey, raw: unknown, fallback: number): number {
    if (raw === undefined) return fallback
    const clamped = clampLimitOverride(raw, fallback)
    if (clamped !== raw) this.onInvalidOverride?.(key, raw, fallback)
    return clamped
  }
}
