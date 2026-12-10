import { afterEach, describe, expect, it } from 'vitest'
import { startHealthServer } from '../src/fleet/health.mjs'
import type { FleetHealth } from '../src/fleet/manager.mjs'

describe('health server', () => {
  const servers: Awaited<ReturnType<typeof startHealthServer>>[] = []
  const start = async (health: () => FleetHealth) => {
    const server = await startHealthServer(0, health)
    servers.push(server)
    return server
  }

  afterEach(async () => {
    await Promise.all(servers.splice(0).map((server) => server.close()))
  })

  it('answers liveness always and readiness from the fleet health', async () => {
    let health: FleetHealth = {
      ready: false,
      phase: 'starting',
      shards: { expected: null, ready: 0 },
    }
    const { port } = await start(() => health)
    const request = (path: string, method = 'GET') =>
      fetch(`http://127.0.0.1:${port}${path}`, { method })

    expect((await request('/livez')).status).toBe(200)
    const waiting = await request('/readyz')
    expect(waiting.status).toBe(503)
    expect(await waiting.json()).toEqual(health)

    health = {
      ready: true,
      phase: 'serving',
      shards: { expected: 2, ready: 2 },
    }
    const serving = await request('/readyz?verbose')
    expect(serving.status).toBe(200)
    expect(await serving.json()).toEqual(health)
    expect((await request('/readyz', 'HEAD')).status).toBe(200)

    expect((await request('/')).status).toBe(404)
    expect((await request('/livez', 'POST')).status).toBe(404)
  })

  it('rejects when the port is already taken', async () => {
    const health = (): FleetHealth => ({
      ready: true,
      phase: 'serving',
      shards: { expected: 0, ready: 0 },
    })
    const { port } = await start(health)
    await expect(startHealthServer(port, health)).rejects.toMatchObject({
      code: 'EADDRINUSE',
    })
  })
})
