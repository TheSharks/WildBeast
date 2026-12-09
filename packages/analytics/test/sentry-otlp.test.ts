import { createServer, type IncomingHttpHeaders } from 'node:http'
import type { AddressInfo } from 'node:net'
import { trace } from '@opentelemetry/api'
import { expect, it } from 'vitest'
import { initOpenTelemetry } from '../src/telemetry.js'

it('exports spans to the OTLP endpoint of the Sentry DSN', async () => {
  const requests: { url?: string; headers: IncomingHttpHeaders }[] = []
  const server = createServer((request, response) => {
    requests.push({ url: request.url, headers: request.headers })
    request.resume()
    request.on('end', () => response.end('{}'))
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address() as AddressInfo

  const telemetry = initOpenTelemetry({
    enableExport: false,
    instrumentations: {
      pg: false,
      undici: false,
      ioredis: false,
      fs: false,
      runtimeNode: false,
    },
    tracesSampleRate: 1,
    sentry: {
      dsn: `http://examplekey@127.0.0.1:${port}/42`,
      includeLocalVariables: false,
      eventLoopBlockThreshold: false,
    },
  })
  trace.getTracer('sentry-otlp-test').startSpan('test.operation').end()
  await telemetry.shutdown()
  server.closeAllConnections()
  server.close()

  const traces = requests.find((request) =>
    request.url?.startsWith('/api/42/integration/otlp/v1/traces'),
  )
  expect(traces?.headers['x-sentry-auth']).toContain('sentry_key=examplekey')
})
