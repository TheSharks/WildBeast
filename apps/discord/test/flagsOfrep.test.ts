import { once } from 'node:events'
import { createServer, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { ErrorCode } from '@openfeature/server-sdk'
import { silentLogger } from '@thesharks/test-utils'
import { afterEach, describe, expect, it } from 'vitest'
import { FeatureFlags, ofrepProvider } from '../src/features/flags.mjs'

const context = { targetingKey: 'guild:1' }
const closers: (() => Promise<unknown>)[] = []

afterEach(async () => {
  for (const close of closers.splice(0).reverse()) await close()
})

/** A flag service that only knows keys without dots, like Flipt. */
async function openFlags(
  respond: (key: string, response: ServerResponse) => void,
) {
  const requested: string[] = []
  const server = createServer((request, response) => {
    const key = decodeURIComponent(request.url?.split('/').at(-1) ?? '')
    requested.push(key)
    request.resume()
    respond(key, response)
  })
  await once(server.listen(0, '127.0.0.1'), 'listening')
  closers.push(() => {
    server.closeAllConnections()
    return once(server.close(), 'close')
  })
  const { port } = server.address() as AddressInfo
  const flags = new FeatureFlags({
    provider: ofrepProvider({
      url: `http://127.0.0.1:${port}`,
      keySeparator: '-',
    }),
    logger: silentLogger,
  })
  await flags.open()
  closers.push(() => flags.close())
  return { flags, requested }
}

function json(response: ServerResponse, status: number, body: object) {
  response.writeHead(status, { 'content-type': 'application/json' })
  response.end(JSON.stringify(body))
}

describe('OFREP key separator', () => {
  it('reads a false gate under the translated key and reports the registry key', async () => {
    const { flags, requested } = await openFlags((key, response) =>
      json(response, 200, { key, value: false, reason: 'DEFAULT' }),
    )
    const details = await flags.gate('features.commands.booru', context)
    expect(details.value).toBe(false)
    expect(details.flagKey).toBe('features.commands.booru')
    // The cache is keyed by the registry key too: no second request.
    await expect(
      flags.enabled('features.commands.booru', context),
    ).resolves.toBe(false)
    expect(requested).toEqual(['features-commands-booru'])
  })

  it('serves the default for a flag the service does not have', async () => {
    const { flags, requested } = await openFlags((key, response) =>
      json(response, 404, { key, errorCode: 'FLAG_NOT_FOUND' }),
    )
    const details = await flags.limitDetails(
      'limits.tags.maxPerGuild',
      7,
      context,
    )
    expect(details.value).toBe(7)
    expect(details.errorCode).toBe(ErrorCode.FLAG_NOT_FOUND)
    expect(details.flagKey).toBe('limits.tags.maxPerGuild')
    expect(requested).toEqual(['limits-tags-maxPerGuild'])
  })

  it('serves the default and reports an outage when the service times out', async () => {
    const { flags, requested } = await openFlags(() => {
      // Never answers; the provider gives up after two seconds.
    })
    const details = await flags.gate('features.commands.booru', context)
    expect(details.value).toBe(true)
    expect(details.errorCode).toBe(ErrorCode.GENERAL)
    expect(details.flagKey).toBe('features.commands.booru')
    expect(requested).toEqual(['features-commands-booru'])
  }, 10_000)
})
