import { context, trace } from '@opentelemetry/api'
import { afterAll, describe, expect, it } from 'vitest'
import { initOpenTelemetry } from '../src/telemetry.js'

// One init per file: the first tracer provider registered in a process wins.
const telemetry = initOpenTelemetry({
  enableExport: false,
  instrumentations: {
    pg: false,
    undici: false,
    ioredis: false,
    fs: false,
    runtimeNode: false,
  },
  tracesSampleRate: 0,
  tracesSampler: ({ name }) => {
    if (name.startsWith('keep.')) return 1
    if (name.startsWith('drop.')) return 0
    return undefined
  },
})

afterAll(() => telemetry.shutdown())

const tracer = trace.getTracer('sampling-test')

describe('trace sampling', () => {
  it('samples a root span at the rate the sampler returns for its name', () => {
    const kept = tracer.startSpan('keep.command')
    const dropped = tracer.startSpan('drop.task')

    expect(kept.isRecording()).toBe(true)
    expect(dropped.isRecording()).toBe(false)
    kept.end()
    dropped.end()
  })

  it('falls back to tracesSampleRate when the sampler returns nothing', () => {
    const span = tracer.startSpan('other.work')

    expect(span.isRecording()).toBe(false)
    span.end()
  })

  it('makes a child span follow its parent instead of its own rate', () => {
    const parent = tracer.startSpan('drop.task')
    const child = tracer.startSpan(
      'keep.command',
      undefined,
      trace.setSpan(context.active(), parent),
    )

    expect(child.isRecording()).toBe(false)
    child.end()
    parent.end()
  })

  it('keeps the active span across an await', async () => {
    await tracer.startActiveSpan('keep.outer', async (outer) => {
      await Promise.resolve()

      expect(trace.getActiveSpan()).toBe(outer)
      outer.end()
    })
  })
})
