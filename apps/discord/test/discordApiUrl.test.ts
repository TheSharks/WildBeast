import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { Routes } from 'discord.js'
import type { Redis } from 'ioredis'
import { afterEach, describe, expect, it } from 'vitest'
import { validateEnv } from '../src/env.mjs'
import { createSapphireClient } from '../src/runtime/client.mjs'
import { configFromEnv } from '../src/runtime/config.mjs'

const required = {
  DISCORD_TOKEN: 'token',
  DATABASE_URL: 'postgresql://localhost/wildbeast',
}

describe('WILDBEAST_DISCORD_API_URL', () => {
  let server: Server | undefined

  afterEach(() => {
    server?.close()
    server?.closeAllConnections()
    server = undefined
  })

  /** A stand-in for a rate limit proxy that records the paths it is asked for. */
  async function startProxy(): Promise<{ url: string; paths: string[] }> {
    const paths: string[] = []
    const listening = createServer((request, response) => {
      paths.push(request.url ?? '')
      response.writeHead(200, { 'content-type': 'application/json' })
      response.end('{}')
    })
    server = listening
    await new Promise<void>((resolve) =>
      listening.listen(0, '127.0.0.1', resolve),
    )
    const { port } = listening.address() as AddressInfo
    return { url: `http://127.0.0.1:${port}`, paths }
  }

  it('sends the client REST requests to that URL', async () => {
    const proxy = await startProxy()
    const config = configFromEnv(
      validateEnv({
        ...required,
        // The trailing slash must not end up in the request path.
        WILDBEAST_DISCORD_API_URL: `${proxy.url}/api/`,
      }),
    )
    const client = createSapphireClient(config, {} as Redis)

    await client.rest.get(Routes.gateway(), { auth: false })

    expect(proxy.paths).toEqual(['/api/v10/gateway'])
  })

  it('accepts http and https URLs only', () => {
    expect(() =>
      validateEnv({
        ...required,
        WILDBEAST_DISCORD_API_URL: 'redis://proxy:8080/api',
      }),
    ).toThrow(/WILDBEAST_DISCORD_API_URL/)
    expect(() =>
      validateEnv({ ...required, WILDBEAST_DISCORD_API_URL: 'proxy:8080' }),
    ).toThrow(/WILDBEAST_DISCORD_API_URL/)
    expect(
      validateEnv({
        ...required,
        WILDBEAST_DISCORD_API_URL: 'https://proxy.internal/api',
      }),
    ).toMatchObject({ WILDBEAST_DISCORD_API_URL: 'https://proxy.internal/api' })
  })
})
