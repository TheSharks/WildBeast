import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import type { FleetHealth } from './manager.mjs'

/**
 * Serves `/livez` and `/readyz` for container supervisors. `/livez` answers
 * 200 whenever the process can respond. `/readyz` answers 200 or 503 from
 * `health`, with the health as JSON.
 *
 * Listens on every interface, because Kubernetes probes the pod address, and
 * has no authentication. Rejects when the port cannot be bound. The server
 * does not keep the process running.
 */
export async function startHealthServer(
  port: number,
  health: () => FleetHealth,
): Promise<{ port: number; close(): Promise<void> }> {
  const server = createServer((request, response) => {
    // Split by hand: `new URL` throws on a malformed request target.
    const path = (request.url ?? '').split('?')[0]
    const probe = request.method === 'GET' || request.method === 'HEAD'
    if (probe && path === '/livez') {
      response.writeHead(200, { 'content-type': 'text/plain' }).end('ok\n')
    } else if (probe && path === '/readyz') {
      const current = health()
      response
        .writeHead(current.ready ? 200 : 503, {
          'content-type': 'application/json',
        })
        .end(`${JSON.stringify(current)}\n`)
    } else {
      response.writeHead(404).end()
    }
  })
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(port, () => {
      server.off('error', reject)
      resolve()
    })
  })
  server.unref()
  return {
    port: (server.address() as AddressInfo).port,
    close: () =>
      new Promise<void>((resolve) => {
        server.close(() => resolve())
        server.closeAllConnections()
      }),
  }
}
